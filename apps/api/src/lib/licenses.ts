/**
 * Who can edit (docs/public/features/billing.md → Licenses).
 *
 * Anyone can be a member of any organization and read what they have access to. Editing needs a license, except
 * where the person is the organization's owner or created the workspace: that is theirs to edit for free. A license
 * is the person's own (they pay, or an organization pays for it) and counts in every organization; an Enterprise
 * subscription counts for the members of the organization that bought it, and only there. Hosted domains (the names
 * on the public edge) are for licensed people only, owners included.
 *
 * Someone without a license is capped at viewer by `workspaceAccess` (`readOnly`), and a write answers
 * `402 plan_required`, like an org over its seats used to. Monitors keep running whatever billing says.
 */
import { type OrgRole, type PlanLimits, RequestError, takesSeat } from "@yard/shared";
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { license } from "../db/schema/index.ts";
import { billingEnabled } from "./billing.ts";
import { limitsOf, plansOf } from "./plans.ts";
import type { OrgRow } from "./scope.ts";

export type LicenseRow = typeof license.$inferSelect;

/** How a person is licensed where they are: their own, paid for by an organization, or the organization's Enterprise. */
export type Via = "own" | "org" | "enterprise";

/** A license holds while it is active or in Stripe's retries, and before its `expiresAt` when it has one. */
export const holds = (l: Pick<LicenseRow, "status" | "expiresAt">, now = Date.now()): boolean => l.status !== "ended" && (!l.expiresAt || l.expiresAt.getTime() > now);

/** The licenses a person holds now. */
export async function licensesOf(db: Db, userId: string): Promise<LicenseRow[]> {
	const rows = await db.select().from(license).where(and(eq(license.userId, userId), ne(license.status, "ended")));
	return rows.filter((l) => holds(l));
}

/** Enterprise is active on this org: its plan covers the org and the subscription is paid (or in retries). */
export async function enterpriseActive(db: Db, row: OrgRow): Promise<boolean> {
	if (row.billingStatus !== "active" && row.billingStatus !== "past_due") return false;
	const limits: PlanLimits = row.limits ?? limitsOf(await plansOf(db), row);
	return limits.coversOrg;
}

/** Whether a person is licensed in this org, and how: their own license first, then one an org pays for, then Enterprise. */
export async function licenseVia(db: Db, row: OrgRow, userId: string, held?: LicenseRow[]): Promise<Via | null> {
	const mine = held ?? (await licensesOf(db, userId));
	if (mine.some((l) => !l.paidByOrgId)) return "own";
	if (mine.length) return "org";
	return (await enterpriseActive(db, row)) ? "enterprise" : null;
}

/** An org owner, or whoever created the workspace: edits there without a license. */
export const editsFree = (orgRole: OrgRole, userId: string, ws?: { createdBy: string | null } | null): boolean => orgRole === "owner" || (!!ws && ws.createdBy === userId);

/**
 * True when this person is read-only for lack of a license: billing is on, their role could edit, they neither own
 * the org nor created the workspace, and they hold no license that counts here. What `workspaceAccess` passes as
 * `readOnly`.
 */
export async function seatLimited(db: Db, row: OrgRow, userId: string, orgRole: OrgRole, ws?: { createdBy: string | null } | null): Promise<boolean> {
	if (!billingEnabled(db) || !takesSeat(orgRole) || editsFree(orgRole, userId, ws)) return false;
	return (await licenseVia(db, row, userId)) === null;
}

/** `402 plan_required`: a license is what is missing. `plan` names the plan to buy. */
export const licenseRequired = (message: string): RequestError => new RequestError(402, "plan_required", message, { plan: "license" });

/** The refusal for a write by someone without a license. */
export const noLicenseRefusal = (orgName: string): RequestError =>
	licenseRequired(`You can view ${orgName} but not change it: editing needs a license, which is yours in every organization. Get one in Settings → Billing, or ask an owner of ${orgName} to pay for yours.`);

/** Hosted domains (names on the public edge): licensed people only, whoever owns the org. */
export async function assertHostedDomains(db: Db, row: OrgRow, userId: string): Promise<void> {
	if (!billingEnabled(db)) return;
	if ((await licenseVia(db, row, userId)) !== null) return;
	throw licenseRequired(`Apps on a hosted domain are for people with a license. Get one in Settings → Billing, or ask an owner of ${row.name} to pay for yours.`);
}

/**
 * Admin → People: an instance admin gives someone a license for free, or changes until when it holds. Someone who
 * already has a lasting license (paid by them or an organization) needs none; one that only lasts a while (from an old
 * seat plan) does not stop it. Returns the free license as it is now.
 */
export async function grantFreeLicense(db: Db, userId: string, actorId: string, expiresAt: Date | null): Promise<LicenseRow> {
	if (expiresAt && expiresAt.getTime() <= Date.now()) throw new RequestError(400, "invalid_expiry", "Pick a date in the future, or no end date.");
	const held = await licensesOf(db, userId);
	if (held.some((l) => !l.free && !l.expiresAt)) throw new RequestError(409, "already_licensed", `This person has a license already, paid for by ${held.some((l) => !l.free && l.paidByOrgId) ? "an organization" : "them"}.`);
	const given = held.find((l) => l.free);
	if (given) {
		const [row] = await db.update(license).set({ expiresAt, updatedAt: new Date() }).where(eq(license.id, given.id)).returning();
		return row!;
	}
	const [row] = await db.insert(license).values({ userId, free: true, expiresAt, createdBy: actorId }).returning();
	return row!;
}

/** Takes back the free licenses an admin gave someone; a paid license stays. False: there was none to take back. */
export async function endFreeLicenses(db: Db, userId: string): Promise<boolean> {
	const rows = await db
		.update(license)
		.set({ status: "ended", updatedAt: new Date() })
		.where(and(eq(license.userId, userId), eq(license.free, true), ne(license.status, "ended")))
		.returning({ id: license.id });
	return rows.length > 0;
}

/**
 * The login vault (plan D, DM39). An entry is what the API knows of a sign-in: its domain, label, state and expiry.
 * The session itself is sealed to the org's vault as `login:<lgn_id>` (scope org), written only by a client or runner
 * that sealed it; the API never sees it. Existing sealed rows are never rewritten: an entry's own sealed row is
 * written when a session is given and removed with the entry.
 *
 * A flow names logins by `lgn_` id only; which automations use one is `login_vault_use`, kept from each indexed flow.
 */
import { flowUses, type LoginVaultEntry } from "@yard/shared/contract";
import { LOGIN_RETAIN_DAYS, loginSealedName } from "@yard/shared/contract";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { automation, loginVaultEntry, loginVaultUse, orgMember } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify } from "./notify.ts";

export type LoginRow = typeof loginVaultEntry.$inferSelect;

export function loginDto(row: LoginRow, usedBy: string[], hasSession: boolean): LoginVaultEntry {
	return {
		id: row.id,
		projectId: row.projectId,
		domain: row.domain,
		label: row.label,
		state: row.state,
		hasSession,
		expiresAt: row.expiresAt?.toISOString() ?? null,
		lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
		retainDays: row.retainDays,
		usedBy,
		createdAt: row.createdAt.toISOString(),
	};
}

/** An org's logins (a project's own and the org-wide ones, with `projectId`), with who uses each. */
export async function listLogins(deps: Pick<AppDeps, "db" | "sealed">, orgId: string, projectId?: string): Promise<LoginVaultEntry[]> {
	const where = [eq(loginVaultEntry.orgId, orgId)];
	if (projectId) where.push(or(isNull(loginVaultEntry.projectId), eq(loginVaultEntry.projectId, projectId))!);
	const rows = await deps.db
		.select()
		.from(loginVaultEntry)
		.where(and(...where))
		.orderBy(loginVaultEntry.domain, loginVaultEntry.label);
	if (!rows.length) return [];
	const uses = await deps.db.select().from(loginVaultUse).where(inArray(loginVaultUse.entryId, rows.map((r) => r.id)));
	const byEntry = new Map<string, string[]>();
	for (const u of uses) byEntry.set(u.entryId, [...(byEntry.get(u.entryId) ?? []), u.objectId]);
	const out: LoginVaultEntry[] = [];
	for (const r of rows) out.push(loginDto(r, byEntry.get(r.id) ?? [], await deps.sealed.has("org", orgId, r.sealedName)));
	return out;
}

/** Keeps `login_vault_use` in step with the logins an automation's flow names (only the org's own logins count). */
export async function syncLoginUses(db: Db, automationObjectId: string): Promise<void> {
	const [row] = await db.select({ orgId: automation.orgId, spec: automation.spec }).from(automation).where(eq(automation.objectId, automationObjectId));
	await db.delete(loginVaultUse).where(eq(loginVaultUse.objectId, automationObjectId));
	if (!row) return;
	const ids = flowUses(row.spec).logins;
	if (!ids.length) return;
	const known = await db.select({ id: loginVaultEntry.id }).from(loginVaultEntry).where(and(eq(loginVaultEntry.orgId, row.orgId), inArray(loginVaultEntry.id, ids)));
	if (known.length) await db.insert(loginVaultUse).values(known.map((k) => ({ entryId: k.id, objectId: automationObjectId }))).onConflictDoNothing();
}

/**
 * The runner saw a sign-in fail (a 401, or a redirect to the login page): the login is expired until someone signs
 * in again, and the org's admins are told once (an already expired login stays quiet).
 */
export async function markLoginExpired(deps: AppDeps, id: string): Promise<boolean> {
	const [row] = await deps.db
		.update(loginVaultEntry)
		.set({ state: "expired", updatedAt: sql`now()` })
		.where(and(eq(loginVaultEntry.id, id), sql`${loginVaultEntry.state} <> 'expired'`))
		.returning();
	if (!row) return false;
	const admins = await deps.db
		.select({ userId: orgMember.userId })
		.from(orgMember)
		.where(and(eq(orgMember.orgId, row.orgId), inArray(orgMember.role, ["owner", "admin"])));
	for (const a of admins) {
		await notify(deps, {
			userId: a.userId,
			workspaceId: row.projectId,
			kind: "error",
			title: `The sign-in to ${row.domain} has expired`,
			body: `Automations that use “${row.label}” will fail until someone signs in again.`,
			href: "/settings/secrets/logins",
		});
	}
	return true;
}

/** A session was stored: the login is usable. */
export async function markLoggedIn(db: Db, id: string, expiresAt: Date | null): Promise<void> {
	await db.update(loginVaultEntry).set({ state: "ok", lastLoginAt: new Date(), expiresAt, updatedAt: sql`now()` }).where(eq(loginVaultEntry.id, id));
}

/**
 * Drops sessions kept past their retention (no sign-in for `retain_days`): the sealed session goes, the entry stays
 * and asks for a sign-in again. The entry is a person's, so it is never deleted here.
 */
export async function dropStaleSessions(deps: Pick<AppDeps, "db" | "sealed">, now = new Date()): Promise<number> {
	const stale = await deps.db
		.select()
		.from(loginVaultEntry)
		.where(and(sql`${loginVaultEntry.state} <> 'needs_login'`, lt(loginVaultEntry.lastLoginAt, sql`${now.toISOString()}::timestamptz - make_interval(days => ${loginVaultEntry.retainDays})`)));
	for (const r of stale) {
		await deps.sealed.delete("org", r.orgId, r.sealedName);
		await deps.db.update(loginVaultEntry).set({ state: "needs_login", updatedAt: sql`now()` }).where(eq(loginVaultEntry.id, r.id));
	}
	return stale.length;
}

/** Once a day (leader only): sessions past their retention are dropped. */
export function startLoginSweeper(deps: Pick<AppDeps, "db" | "sealed" | "scheduler">): () => void {
	return deps.scheduler.every("login-retention", 24 * 60 * 60_000, async () => void (await dropStaleSessions(deps)), { firstMs: 15 * 60_000 });
}

export { LOGIN_RETAIN_DAYS, loginSealedName };

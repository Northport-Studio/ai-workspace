/**
 * Licenses, Enterprise and Stripe (docs/public/features/billing.md).
 *
 * Anyone can join any organization and read what they have access to. Editing needs a license (`lib/licenses.ts`),
 * except for an organization's owners and whoever created the workspace. A license is a person's own: they pay for
 * it (Settings → Account → License), or an organization pays for it (Settings → Billing), and either way it counts in
 * every organization they are in. Each license is a Stripe subscription of its own, so cancelling one never touches
 * another. Enterprise is bought by an organization: one subscription, a price per seat with a minimum number of
 * seats, and it licenses every member of that organization there and nowhere else. The seats billed follow its
 * members who can edit (`syncSeats`, hourly and after a change of members).
 *
 * The organization seat plans from before licenses (Team 2/5/10, Business) are archived: an org on one keeps it, and
 * the licenses it was carried over as, until it renews; it then ends (`endLegacy`) and the org buys licenses or
 * Enterprise.
 *
 * Stripe is called over plain `fetch` (no SDK): Checkout for every purchase, the customer portal for payment and
 * invoices. The webhook is the only thing that makes a license or sets `org.plan` from Stripe. With `BILLING=0` (a
 * self-hosted instance that wants no limits) nothing is limited. Monitors keep running whatever billing says.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { type OrgRole, type PlanInterval, isFree, money, planLabel, priceCents, RequestError, takesSeat, orgSettingsHref } from "@yard/shared";
import type { Billing as BillingDto, License as LicenseDto, MyLicense } from "@yard/shared/contract";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { Db } from "../db/client.ts";
import { license, org, orgInvite, orgMember, user } from "../db/schema/index.ts";
import { accessChanged } from "./access-changed.ts";
import type { AppDeps } from "../deps.ts";
import { type LicenseRow, editsFree, holds, noLicenseRefusal, seatLimited } from "./licenses.ts";
import { type Catalog, type CatalogPlan, type VersionRow, choosable, defaultTerms, invalidatePlans, limitsOf, planDto, plansOf, stripePrice, termsDto, versionForPrice, versionOf } from "./plans.ts";
import { type OrgRow, type OrgScope, requireOrgMember } from "./scope.ts";

const SEAT_ROLES = ["owner", "admin", "member"] as const;

/** Whether the app on this database bills. Keyed by the database so test apps with and without BILLING coexist. */
const billingOn = new WeakMap<Db, boolean>();
// Codegen builds the deps with a stand-in database that is not an object: nothing bills there.
export const setBillingFor = (db: Db, on: boolean): void => void (typeof db === "object" && db !== null && billingOn.set(db, on));
export const billingEnabled = (db: Db): boolean => (typeof db === "object" && db !== null && billingOn.get(db)) || false;

/** The plan people buy as their own license: the first public paid plan that does not cover an organization. */
export const licensePlan = (cat: Catalog): CatalogPlan | null => choosable(cat).find((p) => !isFree(p.current) && !p.limits.coversOrg) ?? null;

/** The plan an organization buys for all its members: the first public plan that covers one. */
export const enterprisePlan = (cat: Catalog): CatalogPlan | null => choosable(cat).find((p) => p.limits.coversOrg) ?? null;

/**
 * The caller may change things at the org level (create a workspace, connect a repository): a member who can edit.
 * A viewer gets 403; someone without a license (and not an owner) gets 402.
 */
export async function requireOrgEditor(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (scope.role === "viewer") throw new RequestError(403, "forbidden", "Viewers can look at everything but not change it.");
	if (await seatLimited(c.get("deps").db, scope.org, scope.auth.user.id, scope.role)) throw noLicenseRefusal(scope.org.name);
	return scope;
}

/** People who can edit in an org, oldest member first. */
async function editorsOf(db: Db, orgId: string) {
	return db
		.select({ userId: orgMember.userId, role: orgMember.role })
		.from(orgMember)
		.where(and(eq(orgMember.orgId, orgId), inArray(orgMember.role, [...SEAT_ROLES])))
		.orderBy(asc(orgMember.createdAt), asc(orgMember.userId));
}

/* -------------------------------------------------------------------------------------------------------------
 * Stripe
 * ----------------------------------------------------------------------------------------------------------- */

type StripeParams = Record<string, unknown>;

/** Stripe's form encoding: `a[b][0][c]=…`. */
function formEncode(params: StripeParams, prefix = "", out = new URLSearchParams()): URLSearchParams {
	for (const [key, value] of Object.entries(params)) {
		if (value === undefined || value === null) continue;
		const name = prefix ? `${prefix}[${key}]` : key;
		if (Array.isArray(value)) value.forEach((v, i) => (typeof v === "object" ? formEncode(v as StripeParams, `${name}[${i}]`, out) : out.append(`${name}[${i}]`, String(v))));
		else if (typeof value === "object") formEncode(value as StripeParams, name, out);
		else out.append(name, String(value));
	}
	return out;
}

interface StripeSubscription {
	id: string;
	customer: string;
	status: string;
	current_period_end?: number;
	cancel_at_period_end?: boolean;
	schedule?: string | null;
	metadata?: Record<string, string>;
	items: { data: { id: string; price: { id: string }; quantity?: number; current_period_end?: number }[] };
}

/** What Stripe says about a price, as far as the check of a pasted id reads it. */
interface StripePrice {
	id: string;
	active: boolean;
	currency: string;
	unit_amount: number | null;
	recurring: { interval: string; interval_count?: number } | null;
}

/** `409 payments_not_configured`: billing is on, but this instance cannot take payments (no Stripe key, or no price for the plan). */
export const paymentsNotConfigured = (message = "Payments are not set up on this instance yet."): RequestError => new RequestError(409, "payments_not_configured", message);

/** How long a webhook signature stays good (Stripe's own default). */
const SIGNATURE_TOLERANCE_S = 300;

const LIVE = ["active", "trialing", "past_due"];
const ENDED = ["canceled", "incomplete_expired", "unpaid"];

const subscribed = (row: Pick<OrgRow, "stripeSubscriptionId" | "billingStatus">): boolean => !!row.stripeSubscriptionId && (row.billingStatus === "active" || row.billingStatus === "past_due");

/** The columns that put an org on a version, exactly as it is sold: no grandfathering, nothing pending. */
const onVersion = (v: VersionRow, interval: PlanInterval | null) => ({
	plan: v.planId,
	planVersionId: v.id,
	limits: v.limits,
	grandfathered: false,
	planInterval: isFree(v) ? null : interval,
	...NO_PENDING,
});
const NO_PENDING = { pendingPlanVersionId: null, pendingPlanInterval: null, pendingAt: null, stripeScheduleId: null } as const;

const periodEndOf = (sub: StripeSubscription): Date | null => {
	const at = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
	return at ? new Date(at * 1000) : null;
};

/** On an Enterprise subscription: the version covers the whole org and it is paid (or in Stripe's retries). */
const onEnterprise = (cat: Catalog, row: OrgRow): boolean => subscribed(row) && versionOf(cat, row).limits.coversOrg;

/** Still on a seat plan from before licenses: a paid plan that does not cover the org. */
const onLegacy = (cat: Catalog, row: OrgRow): boolean => {
	const v = versionOf(cat, row);
	return subscribed(row) && !isFree(v) && !v.limits.coversOrg;
};

/** Who pays for a license that is being bought. */
export type LicensePayer = { kind: "self"; user: { id: string; email: string; name: string } } | { kind: "org"; org: OrgRow; holderId: string; by: { id: string; email: string } };

export class Billing {
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly deps: AppDeps) {
		setBillingFor(deps.db, deps.env.BILLING);
		// Another API process saved a plan: drop the cached ones here too.
		deps.cluster?.on?.("plans.changed", () => invalidatePlans(deps.db));
	}

	get enabled(): boolean {
		return this.deps.env.BILLING;
	}

	/** Stripe is set up: there is a key to call it with. Without one, limits still apply and licenses cannot be bought. */
	get paymentsReady(): boolean {
		return !!this.deps.env.STRIPE_SECRET_KEY;
	}

	/** Plans changed (Admin → Plans): every API process reads them again. */
	async plansChanged(): Promise<void> {
		invalidatePlans(this.deps.db);
		await this.deps.cluster?.publish?.("plans.changed", {}).catch(() => undefined);
	}

	async #stripe<T>(method: "GET" | "POST" | "DELETE", path: string, params?: StripeParams): Promise<T> {
		const key = this.deps.env.STRIPE_SECRET_KEY;
		if (!key) throw paymentsNotConfigured();
		const body = params ? formEncode(params).toString() : undefined;
		const url = `${this.deps.env.STRIPE_API_URL.replace(/\/+$/, "")}${path}${method === "GET" && body ? `?${body}` : ""}`;
		const res = await fetch(url, {
			method,
			headers: { authorization: `Bearer ${key}`, ...(method !== "GET" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
			body: method !== "GET" ? body : undefined,
		}).catch(() => null);
		if (!res) throw new RequestError(502, "stripe_unreachable", "Stripe could not be reached. Try again in a moment.");
		const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
		if (!res.ok) {
			console.error(JSON.stringify({ tag: "stripe_error", path, status: res.status, error: json.error?.message ?? null }));
			throw new RequestError(res.status === 404 ? 404 : 502, res.status === 404 ? "stripe_not_found" : "stripe_error", json.error?.message ?? "Stripe refused the request.");
		}
		return json;
	}

	#requireOn(): void {
		if (!this.enabled) throw new RequestError(409, "billing_off", "This instance does not bill: everyone can edit and nothing is limited.");
	}

	/** The org's Stripe customer, created the first time an owner pays. */
	async #orgCustomer(row: OrgRow, email: string): Promise<string> {
		if (row.stripeCustomerId) return row.stripeCustomerId;
		const created = await this.#stripe<{ id: string }>("POST", "/v1/customers", { name: row.name, email, metadata: { orgId: row.id } });
		await this.deps.db.update(org).set({ stripeCustomerId: created.id }).where(eq(org.id, row.id));
		return created.id;
	}

	/** A person's own Stripe customer: the one their earlier licenses used, else a new one. */
	async #userCustomer(u: { id: string; email: string; name: string }): Promise<string> {
		const known = await this.#ownCustomerOf(u.id);
		if (known) return known;
		const created = await this.#stripe<{ id: string }>("POST", "/v1/customers", { name: u.name, email: u.email, metadata: { userId: u.id } });
		return created.id;
	}

	async #ownCustomerOf(userId: string): Promise<string | null> {
		const [row] = await this.deps.db
			.select({ customer: license.stripeCustomerId })
			.from(license)
			.where(and(eq(license.userId, userId), isNull(license.paidByOrgId), isNotNull(license.stripeCustomerId)))
			.limit(1);
		return row?.customer ?? null;
	}

	#web(path: string): string {
		return `${this.deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${path}`;
	}

	#orgReturn(row: Pick<OrgRow, "slug">, query = ""): string {
		return this.#web(`${orgSettingsHref(row.slug, "billing")}${query}`);
	}

	/** The Stripe price for a version and interval, or `409 payments_not_configured` saying what is missing. */
	#priceOf(version: VersionRow, name: string, interval: PlanInterval): string {
		if (!this.paymentsReady) throw paymentsNotConfigured();
		const price = stripePrice(version, interval);
		if (!price) throw paymentsNotConfigured(`${planLabel({ name, ...version }, interval)} cannot be bought on this instance yet: payments for it are not set up.`);
		return price;
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Licenses
	 * ------------------------------------------------------------------------------------------------------- */

	/**
	 * A Checkout page for one license: the holder's own, or one an organization pays for a member. The license itself
	 * is made by the webhook once Stripe has the subscription. Refused while the holder already has one that does not
	 * run out (a license carried over from an old seat plan does).
	 */
	async checkoutLicense(payer: LicensePayer, interval: PlanInterval): Promise<string> {
		this.#requireOn();
		const db = this.deps.db;
		const cat = await plansOf(db);
		const target = licensePlan(cat);
		if (!target) throw new RequestError(404, "plan_not_found", "There is no license to buy on this instance.");
		const holderId = payer.kind === "self" ? payer.user.id : payer.holderId;
		if (payer.kind === "org") {
			const [member] = await db
				.select({ role: orgMember.role })
				.from(orgMember)
				.where(and(eq(orgMember.orgId, payer.org.id), eq(orgMember.userId, holderId)));
			if (!member) throw new RequestError(404, "not_found", "That person is not a member of this organization.");
		}
		const held = (await db.select().from(license).where(and(eq(license.userId, holderId), ne(license.status, "ended")))).filter((l) => holds(l) && !l.expiresAt);
		if (held.length) {
			const who = payer.kind === "self" ? "You already have" : "They already have";
			throw new RequestError(409, "already_licensed", `${who} a license${held.some((l) => l.paidByOrgId) ? ", paid for by an organization" : ""}. It counts in every organization.`);
		}
		const price = this.#priceOf(target.current, target.name, interval);
		const customer = payer.kind === "self" ? await this.#userCustomer(payer.user) : await this.#orgCustomer(payer.org, payer.by.email);
		const metadata = {
			kind: "license",
			userId: holderId,
			paidByOrgId: payer.kind === "org" ? payer.org.id : "",
			planVersionId: target.current.id,
			createdBy: payer.kind === "self" ? payer.user.id : payer.by.id,
		};
		const back = payer.kind === "self" ? this.#web("/account/license") : this.#orgReturn(payer.org);
		const session = await this.#stripe<{ url: string }>("POST", "/v1/checkout/sessions", {
			mode: "subscription",
			customer,
			client_reference_id: payer.kind === "self" ? holderId : payer.org.id,
			line_items: [{ price, quantity: 1 }],
			automatic_tax: { enabled: true },
			customer_update: { address: "auto", name: "auto" },
			tax_id_collection: { enabled: true },
			subscription_data: { metadata },
			metadata,
			success_url: `${back}?checkout=done`,
			cancel_url: back,
		});
		return session.url;
	}

	/** A license that `who` may manage: their own (self-paid), or one this org pays for. */
	async #licenseFor(id: string, who: { userId: string } | { orgId: string }): Promise<LicenseRow> {
		const [row] = await this.deps.db.select().from(license).where(eq(license.id, id));
		const mine = row && ("userId" in who ? row.userId === who.userId && !row.paidByOrgId : row.paidByOrgId === who.orgId);
		if (!row || !mine) throw new RequestError(404, "not_found", "There is no such license.");
		return row;
	}

	/**
	 * Ends a license at the end of what was paid for (`resume` undoes it). A license carried over from an old seat
	 * plan has no subscription of its own: it ends at once.
	 */
	async cancelLicense(id: string, who: { userId: string } | { orgId: string }, resume = false): Promise<void> {
		this.#requireOn();
		const row = await this.#licenseFor(id, who);
		if (row.status === "ended") throw new RequestError(409, "license_ended", "This license has already ended.");
		if (row.free) throw new RequestError(409, "license_free", "An admin gave you this license: nothing is billed, so there is nothing to cancel.");
		if (!row.stripeSubscriptionId) {
			if (resume) throw new RequestError(409, "license_expires", "This license was carried over from an earlier plan and ends on its own; buy a license to keep editing.");
			await this.deps.db.update(license).set({ status: "ended", updatedAt: new Date() }).where(eq(license.id, row.id));
			// Edits stop where nothing else licenses them: open shells are checked again.
			if (row.userId) accessChanged(this.deps.broker, { userId: row.userId });
			return;
		}
		const sub = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { cancel_at_period_end: !resume });
		await this.#applyLicense(sub);
	}

	/** Stripe's customer portal for a person's own licenses: payment method, invoices. */
	async licensePortal(userId: string): Promise<string> {
		this.#requireOn();
		const customer = await this.#ownCustomerOf(userId);
		if (!customer) throw new RequestError(409, "no_customer", "There is nothing to manage yet: get a license first.");
		const session = await this.#stripe<{ url: string }>("POST", "/v1/billing_portal/sessions", { customer, return_url: this.#web("/account/license") });
		return session.url;
	}

	/** Makes or updates the license a subscription pays for, as Stripe sees it. */
	async #applyLicense(sub: StripeSubscription): Promise<void> {
		const db = this.deps.db;
		const [existing] = await db.select().from(license).where(eq(license.stripeSubscriptionId, sub.id));
		const status: LicenseRow["status"] | null = sub.status === "past_due" ? "past_due" : LIVE.includes(sub.status) ? "active" : ENDED.includes(sub.status) ? "ended" : null;
		// `incomplete`: the first payment is not through yet; nothing is made until it is.
		if (!status) return;
		const item = sub.items?.data?.[0];
		const cat = await plansOf(db);
		const known = item ? versionForPrice(cat, item.price.id) : null;
		const values = {
			status,
			stripeCustomerId: sub.customer,
			renewsAt: status === "ended" ? null : periodEndOf(sub),
			cancelAtPeriodEnd: !!sub.cancel_at_period_end,
			...(known ? { planVersionId: known.version.id, interval: known.interval } : {}),
			updatedAt: new Date(),
		};
		if (existing) {
			await db.update(license).set(values).where(eq(license.id, existing.id));
			if (status === "ended" && existing.status !== "ended" && existing.userId) accessChanged(this.deps.broker, { userId: existing.userId });
			return;
		}
		const meta = sub.metadata ?? {};
		if (status === "ended" || !meta.userId) {
			if (!meta.userId) console.warn(JSON.stringify({ tag: "stripe_license_unmatched", subscription: sub.id }));
			return;
		}
		const [holder] = await db.select({ id: user.id }).from(user).where(eq(user.id, meta.userId));
		if (!holder) return;
		const paidBy = meta.paidByOrgId ? ((await db.select({ id: org.id }).from(org).where(eq(org.id, meta.paidByOrgId)))[0]?.id ?? null) : null;
		await db
			.insert(license)
			.values({ ...values, userId: holder.id, paidByOrgId: paidBy, planVersionId: known?.version.id ?? (meta.planVersionId && cat.versions.has(meta.planVersionId) ? meta.planVersionId : null), stripeSubscriptionId: sub.id, createdBy: meta.createdBy || null })
			.onConflictDoNothing();
	}

	/** The caller's own licenses, for Settings → Account → License. */
	async myLicense(userId: string): Promise<MyLicense> {
		const db = this.deps.db;
		const cat = await plansOf(db);
		const target = licensePlan(cat);
		const rows = await this.#licenseRows(eq(license.userId, userId));
		return {
			enabled: this.enabled,
			paymentsReady: this.enabled && this.paymentsReady,
			plan: target ? planDto(cat, target) : null,
			licenses: rows.map((r) => this.#licenseDto(cat, r)),
			licensed: rows.some((r) => holds(r.license)),
			hasCustomer: !!(await this.#ownCustomerOf(userId)),
		};
	}

	/** Licenses with their holder's name and payer's name, the live ones first, ended ones only from the last 90 days. */
	async #licenseRows(where: ReturnType<typeof eq>) {
		const since = new Date(Date.now() - 90 * 86400_000);
		const rows = await this.deps.db
			.select({ license, name: user.name, orgName: org.name })
			.from(license)
			.innerJoin(user, eq(user.id, license.userId))
			.leftJoin(org, eq(org.id, license.paidByOrgId))
			.where(and(where, or(ne(license.status, "ended"), gt(license.updatedAt, since))))
			.orderBy(asc(license.createdAt));
		return rows.sort((a, b) => Number(holds(b.license)) - Number(holds(a.license)));
	}

	#licenseDto(cat: Catalog, r: { license: LicenseRow; name: string; orgName: string | null }): LicenseDto {
		const l = r.license;
		const v = l.planVersionId ? cat.versions.get(l.planVersionId) : undefined;
		const expired = l.status !== "ended" && !holds(l);
		return {
			id: l.id,
			userId: l.userId,
			name: r.name,
			paidBy: l.paidByOrgId ? "org" : "self",
			orgName: r.orgName,
			plan: v?.planId ?? "license",
			interval: l.interval ?? null,
			status: expired ? "ended" : l.status,
			renewsAt: l.renewsAt?.toISOString() ?? null,
			cancelAtPeriodEnd: l.cancelAtPeriodEnd,
			expiresAt: l.expiresAt?.toISOString() ?? null,
			free: l.free,
		};
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Enterprise
	 * ------------------------------------------------------------------------------------------------------- */

	/** Seats an Enterprise subscription bills: its members who can edit, and at least the plan's minimum. */
	async #seatsFor(row: OrgRow, minSeats: number): Promise<number> {
		return Math.max(minSeats, (await editorsOf(this.deps.db, row.id)).length);
	}

	/**
	 * A Checkout page for Enterprise. An org still on an old seat plan may move to it: that subscription is cancelled
	 * (prorated) once the new one is through.
	 */
	async checkoutEnterprise(row: OrgRow, interval: PlanInterval, owner: { email: string }): Promise<string> {
		this.#requireOn();
		const cat = await plansOf(this.deps.db);
		const target = enterprisePlan(cat);
		if (!target) throw new RequestError(404, "plan_not_found", "There is no Enterprise plan on this instance.");
		if (onEnterprise(cat, row)) throw new RequestError(409, "already_subscribed", "This organization already has Enterprise.");
		if (subscribed(row) && !onLegacy(cat, row)) throw new RequestError(409, "already_subscribed", "This organization already has a subscription.");
		const price = this.#priceOf(target.current, target.name, interval);
		const quantity = await this.#seatsFor(row, target.limits.minSeats);
		const customer = await this.#orgCustomer(row, owner.email);
		const metadata = { kind: "enterprise", orgId: row.id, planVersionId: target.current.id, replaces: subscribed(row) ? (row.stripeSubscriptionId ?? "") : "" };
		const session = await this.#stripe<{ url: string }>("POST", "/v1/checkout/sessions", {
			mode: "subscription",
			customer,
			client_reference_id: row.id,
			line_items: [{ price, quantity }],
			automatic_tax: { enabled: true },
			customer_update: { address: "auto", name: "auto" },
			tax_id_collection: { enabled: true },
			subscription_data: { metadata },
			metadata,
			success_url: this.#orgReturn(row, "?checkout=done"),
			cancel_url: this.#orgReturn(row),
		});
		return session.url;
	}

	/** Stripe's customer portal for the org: payment method, invoices, billing address. */
	async portal(row: OrgRow): Promise<string> {
		this.#requireOn();
		if (!row.stripeCustomerId) throw new RequestError(409, "no_customer", "There is nothing to manage yet: buy a license or Enterprise first.");
		const session = await this.#stripe<{ url: string }>("POST", "/v1/billing_portal/sessions", { customer: row.stripeCustomerId, return_url: this.#orgReturn(row) });
		return session.url;
	}

	/** Ends Enterprise at the end of the paid period: the org falls back to the default plan then. */
	async cancelEnterprise(row: OrgRow): Promise<void> {
		this.#requireOn();
		const cat = await plansOf(this.deps.db);
		if (!subscribed(row)) throw new RequestError(409, "not_subscribed", "This organization has no subscription to end.");
		await this.#releaseSchedule(row);
		const sub = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { cancel_at_period_end: true });
		await this.deps.db
			.update(org)
			.set({ pendingPlanVersionId: cat.defaultPlan.current.id, pendingPlanInterval: null, pendingAt: periodEndOf(sub) ?? row.planRenewsAt ?? new Date(), stripeScheduleId: null })
			.where(eq(org.id, row.id));
	}

	/** Lets go of a schedule that carried a pending change (from before licenses): the subscription goes on as it is. */
	async #releaseSchedule(row: Pick<OrgRow, "stripeScheduleId">): Promise<void> {
		if (!row.stripeScheduleId) return;
		await this.#stripe("POST", `/v1/subscription_schedules/${row.stripeScheduleId}/release`, {}).catch((err) => {
			// Already released or finished: nothing is left to undo.
			if (!(err instanceof RequestError && err.status === 404)) throw err;
		});
	}

	/** Keeps a subscription that was set to end ("Keep Enterprise"): it renews as before. */
	async cancelPending(row: OrgRow): Promise<void> {
		this.#requireOn();
		if (!row.pendingPlanVersionId) throw new RequestError(409, "nothing_pending", "There is no change waiting to happen.");
		const cat = await plansOf(this.deps.db);
		if (onLegacy(cat, row)) throw new RequestError(409, "legacy_plan", "Plans from before licenses end when they renew. Buy licenses or Enterprise instead.");
		if (row.stripeScheduleId) await this.#releaseSchedule(row);
		else if (subscribed(row)) await this.#stripe("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { cancel_at_period_end: false });
		await this.deps.db.update(org).set(NO_PENDING).where(eq(org.id, row.id));
	}

	/**
	 * A grandfathered Enterprise org takes its plan's current terms (Settings → Billing, "Switch to current terms"):
	 * at once, prorated, whichever way the price goes (the coverage is the same).
	 */
	async currentTerms(row: OrgRow): Promise<void> {
		this.#requireOn();
		const cat = await plansOf(this.deps.db);
		const p = cat.byId.get(row.plan);
		if (!p || !onEnterprise(cat, row) || p.current.id === row.planVersionId) throw new RequestError(409, "already_current", "This organization is already on the current terms of its plan.");
		const interval = row.planInterval ?? "month";
		const price = this.#priceOf(p.current, p.name, interval);
		const current = await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${row.stripeSubscriptionId}`);
		const item = current.items.data[0];
		if (!item) throw new RequestError(502, "stripe_error", "The subscription has no item to change.");
		const quantity = await this.#seatsFor(row, p.current.limits.minSeats);
		const updated = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, {
			items: [{ id: item.id, price, quantity }],
			proration_behavior: "always_invoice",
			metadata: { kind: "enterprise", orgId: row.id, planVersionId: p.current.id },
		});
		await this.deps.db.update(org).set({ ...onVersion(p.current, interval), licenseSeats: quantity }).where(eq(org.id, row.id));
		await this.applySubscription(updated);
	}

	/**
	 * Bills an Enterprise org for the members who can edit now (at least the plan's minimum), prorated. Called after a
	 * change of members and hourly; does nothing when the count did not change.
	 */
	async syncSeats(orgId: string): Promise<void> {
		if (!this.enabled || !this.paymentsReady) return;
		const db = this.deps.db;
		const [row] = await db.select().from(org).where(eq(org.id, orgId));
		if (!row) return;
		const cat = await plansOf(db);
		if (!onEnterprise(cat, row)) return;
		const quantity = await this.#seatsFor(row, limitsOf(cat, row).minSeats);
		if (quantity === row.licenseSeats) return;
		const sub = await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${row.stripeSubscriptionId}`);
		const item = sub.items.data[0];
		if (!item) return;
		if (item.quantity !== quantity) await this.#stripe("POST", `/v1/subscriptions/${sub.id}`, { items: [{ id: item.id, quantity }], proration_behavior: "create_prorations" });
		await db.update(org).set({ licenseSeats: quantity }).where(eq(org.id, row.id));
	}

	/** `syncSeats` without waiting or failing: a change of members never fails on Stripe. */
	seatsChanged(orgId: string): void {
		void this.syncSeats(orgId).catch((err) => console.error(JSON.stringify({ tag: "billing_seats_sync_failed", orgId, error: String(err) })));
	}

	/**
	 * Orgs still on a seat plan from before licenses: their subscription is set to end when it renews (once), and the
	 * org falls back to the default plan then. Returns how many were set.
	 */
	async endLegacy(): Promise<number> {
		if (!this.enabled || !this.paymentsReady) return 0;
		const db = this.deps.db;
		const cat = await plansOf(db);
		const rows = await db.select().from(org).where(and(isNotNull(org.stripeSubscriptionId), inArray(org.billingStatus, ["active", "past_due"]), isNull(org.pendingAt)));
		let ended = 0;
		for (const row of rows) {
			if (!onLegacy(cat, row)) continue;
			try {
				await this.cancelEnterprise(row);
				ended++;
			} catch (err) {
				console.error(JSON.stringify({ tag: "billing_legacy_end_failed", orgId: row.id, error: String(err) }));
			}
		}
		return ended;
	}

	/**
	 * Applies every scheduled change whose time has come and that Stripe's webhook has not brought in yet (the
	 * hourly fallback). Returns how many.
	 */
	async applyDuePending(now = new Date()): Promise<number> {
		const db = this.deps.db;
		const cat = await plansOf(db);
		const due = await db.select().from(org).where(and(isNotNull(org.pendingPlanVersionId), isNotNull(org.pendingAt), lte(org.pendingAt, now)));
		let applied = 0;
		for (const row of due) {
			const to = row.pendingPlanVersionId ? cat.versions.get(row.pendingPlanVersionId) : undefined;
			if (!to) {
				await db.update(org).set(NO_PENDING).where(eq(org.id, row.id));
				continue;
			}
			const ending = isFree(to) ? { billingStatus: "ended" as const, stripeSubscriptionId: null, planRenewsAt: null, licenseSeats: null } : {};
			await db
				.update(org)
				.set({ ...onVersion(to, (row.pendingPlanInterval as PlanInterval | null) ?? row.planInterval), ...ending })
				.where(and(eq(org.id, row.id), eq(org.pendingPlanVersionId, to.id)));
			applied++;
		}
		return applied;
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Prices pasted in Admin → Plans
	 * ------------------------------------------------------------------------------------------------------- */

	/**
	 * Checks a pasted Stripe price against what the version sells: it exists, is active, in the version's currency,
	 * recurring each month or year as the field says, at the version's amount (per seat). Null when it matches; else
	 * what does not. Yard never creates or changes a price.
	 */
	async checkPrice(priceId: string, interval: PlanInterval, cents: number, currency = "usd"): Promise<string | null> {
		let price: StripePrice;
		try {
			price = await this.#stripe<StripePrice>("GET", `/v1/prices/${encodeURIComponent(priceId)}`);
		} catch (err) {
			if (err instanceof RequestError && err.status === 404) return `${priceId} does not exist in this Stripe account.`;
			throw err;
		}
		const problems: string[] = [];
		if (!price.active) problems.push("it is archived (inactive)");
		if (price.currency?.toLowerCase() !== currency.toLowerCase()) problems.push(`its currency is ${price.currency?.toUpperCase()}, not ${currency.toUpperCase()}`);
		if (!price.recurring) problems.push("it is a one-time price, not a recurring one");
		else if (price.recurring.interval !== interval || (price.recurring.interval_count ?? 1) !== 1) problems.push(`it bills every ${price.recurring.interval_count && price.recurring.interval_count > 1 ? `${price.recurring.interval_count} ` : ""}${price.recurring.interval}, not every ${interval}`);
		if (price.unit_amount !== cents) problems.push(`its amount is ${price.unit_amount === null ? "not fixed" : money(price.unit_amount, price.currency)}, not ${money(cents, currency)}`);
		return problems.length ? `${priceId}: ${problems.join("; ")}.` : null;
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Webhook
	 * ------------------------------------------------------------------------------------------------------- */

	/** `Stripe-Signature: t=…,v1=…`: HMAC-SHA256 of `${t}.${body}` with the endpoint's secret, at most 5 minutes old. */
	verifySignature(raw: string, header: string | undefined, now = Date.now()): boolean {
		const secret = this.deps.env.STRIPE_WEBHOOK_SECRET;
		if (!secret || !header) return false;
		let t: string | null = null;
		const signatures: string[] = [];
		for (const part of header.split(",")) {
			const [k, v] = part.split("=", 2).map((s) => s.trim());
			if (k === "t" && v) t = v;
			else if (k === "v1" && v) signatures.push(v);
		}
		if (!t || !/^\d+$/.test(t) || !signatures.length) return false;
		if (Math.abs(now / 1000 - Number(t)) > SIGNATURE_TOLERANCE_S) return false;
		const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
		return signatures.some((s) => {
			const given = Buffer.from(s);
			return given.length === expected.length && timingSafeEqual(given, expected);
		});
	}

	/** The org a Stripe object belongs to: its customer first, the org id we put in its metadata next. */
	async #orgFor(customer: string | null | undefined, orgId: string | null | undefined): Promise<OrgRow | null> {
		const where = customer && orgId ? or(eq(org.stripeCustomerId, customer), and(eq(org.id, orgId), isNull(org.stripeCustomerId))) : customer ? eq(org.stripeCustomerId, customer) : orgId ? and(eq(org.id, orgId), isNull(org.stripeCustomerId)) : null;
		if (!where) return null;
		const rows = await this.deps.db.select().from(org).where(where);
		return rows.find((r) => r.stripeCustomerId === customer) ?? rows[0] ?? null;
	}

	/** A subscription that pays for a license (by its metadata, or because a license already has it). */
	async #isLicense(sub: Pick<StripeSubscription, "id" | "metadata">): Promise<boolean> {
		if (sub.metadata?.kind === "license") return true;
		const [row] = await this.deps.db.select({ id: license.id }).from(license).where(eq(license.stripeSubscriptionId, sub.id));
		return !!row;
	}

	/**
	 * Applies a subscription as Stripe sees it: a license's, or an org's (Enterprise, or a plan from before licenses).
	 * For an org, a price it already has (its own version, also a grandfathered one) changes nothing about its terms;
	 * another price puts it on exactly that version's terms.
	 */
	async applySubscription(sub: StripeSubscription): Promise<void> {
		if (await this.#isLicense(sub)) return this.#applyLicense(sub);
		const row = await this.#orgFor(sub.customer, sub.metadata?.orgId);
		if (!row) {
			console.warn(JSON.stringify({ tag: "stripe_subscription_unmatched", subscription: sub.id }));
			return;
		}
		// Another subscription than the one we track (an old one ending): only the current one decides.
		if (row.stripeSubscriptionId && row.stripeSubscriptionId !== sub.id && !LIVE.includes(sub.status)) return;
		const item = sub.items?.data?.[0];
		const cat = await plansOf(this.deps.db);
		const own = versionOf(cat, row);
		const ownInterval = item && own.stripePriceMonth === item.price.id ? "month" : item && own.stripePriceYear === item.price.id ? "year" : null;
		const known = ownInterval ? { version: own, interval: ownInterval as PlanInterval } : item ? versionForPrice(cat, item.price.id) : null;
		const base = { stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id };
		if (LIVE.includes(sub.status)) {
			if (!known) console.warn(JSON.stringify({ tag: "stripe_unknown_price", price: item?.price.id ?? null }));
			const terms = !known ? {} : ownInterval && row.planVersionId ? { planInterval: known.interval } : onVersion(known.version, known.interval);
			// The subscription no longer ends: nothing waits any more.
			const pendingDone = row.pendingPlanVersionId && !sub.cancel_at_period_end && !row.stripeScheduleId && !sub.schedule ? NO_PENDING : {};
			await this.deps.db
				.update(org)
				.set({
					...base,
					...pendingDone,
					...terms,
					billingStatus: sub.status === "past_due" ? "past_due" : "active",
					planRenewsAt: periodEndOf(sub),
					licenseSeats: known?.version.limits.coversOrg ? (item?.quantity ?? null) : null,
				})
				.where(eq(org.id, row.id));
			// Enterprise replaced a plan from before licenses: that subscription ends now, prorated.
			const replaces = sub.metadata?.replaces;
			if (replaces && replaces !== sub.id && row.stripeSubscriptionId === replaces) {
				await this.#stripe("DELETE", `/v1/subscriptions/${replaces}`, { prorate: true }).catch((err) => {
					if (!(err instanceof RequestError && err.status === 404)) throw err;
				});
			}
			return;
		}
		if (ENDED.includes(sub.status)) {
			await this.#ended(row.id, sub.customer);
			return;
		}
		// `incomplete`: the first payment is not through yet; nothing changes until it is.
		await this.deps.db.update(org).set({ stripeCustomerId: sub.customer }).where(eq(org.id, row.id));
	}

	/** The subscription is over: the default plan's current terms, nothing pending. */
	async #ended(orgId: string, customer: string): Promise<void> {
		const cat = await plansOf(this.deps.db);
		await this.deps.db
			.update(org)
			.set({ stripeCustomerId: customer, ...defaultTerms(cat), ...NO_PENDING, planInterval: null, billingStatus: "ended", stripeSubscriptionId: null, planRenewsAt: null, licenseSeats: null })
			.where(eq(org.id, orgId));
	}

	async handleEvent(event: { type: string; data: { object: Record<string, unknown> } }): Promise<void> {
		const object = event.data?.object ?? {};
		switch (event.type) {
			case "checkout.session.completed": {
				const customer = object.customer as string | undefined;
				const metadata = object.metadata as Record<string, string> | undefined;
				const subId = object.subscription as string | undefined;
				if (metadata?.kind === "license") {
					if (subId) await this.applySubscription(await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${subId}`));
					return;
				}
				const orgId = (object.client_reference_id as string | undefined) ?? metadata?.orgId;
				const row = await this.#orgFor(customer, orgId);
				if (!row || !customer) return;
				await this.deps.db.update(org).set({ stripeCustomerId: customer }).where(eq(org.id, row.id));
				if (subId) await this.applySubscription(await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${subId}`));
				return;
			}
			case "customer.subscription.created":
			case "customer.subscription.updated":
				await this.applySubscription(object as unknown as StripeSubscription);
				return;
			case "customer.subscription.deleted": {
				const sub = object as unknown as StripeSubscription;
				if (await this.#isLicense(sub)) {
					await this.#applyLicense({ ...sub, status: "canceled" });
					return;
				}
				const row = await this.#orgFor(sub.customer, sub.metadata?.orgId);
				if (row && (!row.stripeSubscriptionId || row.stripeSubscriptionId === sub.id)) await this.#ended(row.id, sub.customer);
				return;
			}
			case "subscription_schedule.released":
			case "subscription_schedule.canceled": {
				// Released by hand in Stripe's dashboard: the change it carried will not happen.
				const id = object.id as string | undefined;
				if (id) await this.deps.db.update(org).set(NO_PENDING).where(and(eq(org.stripeScheduleId, id), isNotNull(org.pendingAt), gt(org.pendingAt, new Date())));
				return;
			}
			case "invoice.payment_failed": {
				// Full access while Stripe retries; only an ended subscription takes anything away.
				const subId = object.subscription as string | undefined;
				if (subId) {
					const [held] = await this.deps.db.select().from(license).where(eq(license.stripeSubscriptionId, subId));
					if (held) {
						if (held.status === "active") await this.deps.db.update(license).set({ status: "past_due", updatedAt: new Date() }).where(eq(license.id, held.id));
						return;
					}
				}
				const row = await this.#orgFor(object.customer as string | undefined, null);
				if (row && row.billingStatus === "active" && (!subId || row.stripeSubscriptionId === subId)) await this.deps.db.update(org).set({ billingStatus: "past_due" }).where(eq(org.id, row.id));
				return;
			}
		}
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * What Settings → Billing and the banner show
	 * ------------------------------------------------------------------------------------------------------- */

	async summary(row: OrgRow, caller: { userId: string; role: OrgRole }): Promise<BillingDto> {
		const db = this.deps.db;
		const cat = await plansOf(db);
		const on = this.enabled;
		const members = await db
			.select({ userId: orgMember.userId, name: user.name, role: orgMember.role })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, row.id))
			.orderBy(asc(orgMember.createdAt), asc(orgMember.userId));
		const ids = members.map((m) => m.userId);
		const held = ids.length ? (await db.select().from(license).where(and(inArray(license.userId, ids), ne(license.status, "ended")))).filter((l) => holds(l)) : [];
		const byUser = new Map<string, LicenseRow[]>();
		for (const l of held) byUser.set(l.userId, [...(byUser.get(l.userId) ?? []), l]);
		const enterprise = onEnterprise(cat, row);
		const viaOf = (userId: string) => {
			const mine = byUser.get(userId) ?? [];
			return mine.some((l) => !l.paidByOrgId) ? ("own" as const) : mine.length ? ("org" as const) : enterprise ? ("enterprise" as const) : null;
		};
		const people = members
			.filter((m) => takesSeat(m.role))
			.map((m) => {
				const via = viaOf(m.userId);
				return { userId: m.userId, name: m.name, role: m.role, licensed: !on || m.role === "owner" || via !== null, via, free: via === "own" && (byUser.get(m.userId) ?? []).some((l) => !l.paidByOrgId && l.free) };
			});
		const [invites] = await db
			.select({ n: count() })
			.from(orgInvite)
			.where(and(eq(orgInvite.orgId, row.id), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date())));
		const version = versionOf(cat, row);
		const current = cat.byId.get(version.planId)?.current;
		const interval = row.planInterval ?? "month";
		// The org's own limits: a grandfathered org keeps a lower minimum.
		const minSeats = limitsOf(cat, row).minSeats;
		const seats = row.licenseSeats ?? (await this.#seatsFor(row, minSeats));
		const callerVia = viaOf(caller.userId);
		const callerFree = editsFree(caller.role, caller.userId);
		return {
			enabled: on,
			paymentsReady: on && this.paymentsReady,
			plans: choosable(cat)
				.filter((p) => !isFree(p.current))
				.map((p) => planDto(cat, p)),
			enterprise: enterprise
				? {
						plan: version.planId,
						terms: termsDto(cat, version),
						interval: row.planInterval ?? null,
						status: row.billingStatus === "past_due" ? "past_due" : "active",
						seats,
						minSeats,
						renewsAt: row.planRenewsAt?.toISOString() ?? null,
						nextChargeCents: row.pendingPlanVersionId ? null : priceCents(version, interval) * seats,
						grandfathered: !!current && current.id !== version.id,
						currentTerms: current && current.id !== version.id ? termsDto(cat, current) : null,
						endsAt: row.pendingPlanVersionId && row.pendingAt ? row.pendingAt.toISOString() : null,
					}
				: null,
			people,
			licenses: (await this.#licenseRows(eq(license.paidByOrgId, row.id))).map((r) => this.#licenseDto(cat, r)),
			legacy: onLegacy(cat, row) ? { plan: cat.byId.get(row.plan)?.name ?? row.plan, renewsAt: (row.pendingAt ?? row.planRenewsAt)?.toISOString() ?? null } : null,
			caller: { licensed: !on || callerVia !== null, via: callerVia, free: callerFree, readOnly: on && takesSeat(caller.role) && !callerFree && callerVia === null },
			pendingInvites: invites?.n ?? 0,
			canManage: caller.role === "owner",
			hasCustomer: !!row.stripeCustomerId,
		};
	}

	/** Ends legacy plans when they renew, applies scheduled changes that are due, bills Enterprise seats: now and hourly, on one API process (`cluster.leader`). Only with BILLING on. */
	start(): void {
		if (!this.enabled || this.#timer) return;
		const run = () =>
			void this.deps.cluster
				.leader("billing-hourly", async () => {
					await this.endLegacy();
					await this.applyDuePending();
					const cat = await plansOf(this.deps.db);
					for (const row of await this.deps.db.select().from(org).where(isNotNull(org.stripeSubscriptionId))) if (onEnterprise(cat, row)) await this.syncSeats(row.id).catch(() => undefined);
				})
				.catch((err) => console.error(JSON.stringify({ tag: "billing_hourly_failed", error: String(err) })));
		this.#timer = setInterval(run, 3600_000);
		this.#timer.unref?.();
		setTimeout(run, 10_000).unref?.();
	}

	stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}
}

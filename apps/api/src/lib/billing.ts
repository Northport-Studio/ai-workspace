/**
 * Plans, seats and Stripe (docs/public/features/billing.md).
 *
 * A seat is an `org_member` row with role owner, admin or member; pending invites never count, and viewers are free
 * on every team plan. Solo is one person: it has no viewers, so they are refused there (invite, accept, making someone
 * a viewer) and any it has put it over its plan. An org with more seats in use than its plan includes, or with viewers
 * on Solo, is *over seats*: its oldest owner (the keeper) keeps full access and
 * every other seat holder is read-only (`workspaceAccess` caps them, writes answer `402 plan_required`). Monitors
 * keep running and alerting whatever billing says: nothing under `lib/monitors` looks at it.
 *
 * Stripe is called over plain `fetch` (no SDK): Checkout for a first subscription, the customer portal for payment
 * and invoices, and a subscription update with proration for a change of plan. The webhook is the only thing that
 * sets `org.plan` from Stripe. With `BILLING=0` (a self-hosted instance that wants no limits) nothing is limited.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { type OrgRole, type PlanInterval, type PlanLimits, euros, isFree, isUpgrade, limitsFit, planLabel, priceCents, RequestError, takesSeat } from "@yard/shared";
import type { Billing as BillingDto } from "@yard/shared/contract";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { Db } from "../db/client.ts";
import { org, orgInvite, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { renderEmail } from "./email-layout.ts";
import { type Catalog, type CatalogPlan, type VersionRow, choosable, defaultTerms, invalidatePlans, limitsOf, planDto, plansOf, smallestPlanFor, stripePrice, termsDto, versionForPrice, versionOf } from "./plans.ts";
import { type OrgRow, type OrgScope, requireOrgMember } from "./scope.ts";

const SEAT_ROLES = ["owner", "admin", "member"] as const;

/* -------------------------------------------------------------------------------------------------------------
 * Seats
 * ----------------------------------------------------------------------------------------------------------- */

/** Whether the app on this database bills. Keyed by the database so test apps with and without BILLING coexist. */
const billingOn = new WeakMap<Db, boolean>();
// Codegen builds the deps with a stand-in database that is not an object: nothing bills there.
export const setBillingFor = (db: Db, on: boolean): void => void (typeof db === "object" && db !== null && billingOn.set(db, on));
export const billingEnabled = (db: Db): boolean => (typeof db === "object" && db !== null && billingOn.get(db)) || false;

/** What the org's plan is called, for messages: its plan's name, or the id of a plan that is gone. */
const planName = (cat: Catalog, row: Pick<OrgRow, "plan">): string => cat.byId.get(row.plan)?.name ?? row.plan;

export interface SeatState {
	/** What is enforced: the org's own limits (never the plan's definition). */
	limits: PlanLimits;
	/** The org's plan, by name. */
	planName: string;
	/** People who can edit, oldest member first. */
	editors: { userId: string; role: OrgRole; createdAt: Date }[];
	used: number;
	/** People who only read. They count only where the limits allow no viewers. */
	viewers: number;
	overSeats: boolean;
	/** The oldest owner: keeps full access while the org is over seats. */
	keeperId: string | null;
	catalog: Catalog;
}

async function editorsOf(db: Db, orgId: string) {
	return db
		.select({ userId: orgMember.userId, role: orgMember.role, createdAt: orgMember.createdAt })
		.from(orgMember)
		.where(and(eq(orgMember.orgId, orgId), inArray(orgMember.role, [...SEAT_ROLES])))
		.orderBy(asc(orgMember.createdAt), asc(orgMember.userId));
}

async function viewerCount(db: Db, orgId: string): Promise<number> {
	const [row] = await db.select({ n: count() }).from(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.role, "viewer")));
	return row?.n ?? 0;
}

const keeperOf = (editors: { userId: string; role: OrgRole }[]): string | null => editors.find((e) => e.role === "owner")?.userId ?? null;

export async function seatState(db: Db, row: OrgRow): Promise<SeatState> {
	const catalog = await plansOf(db);
	const limits = limitsOf(catalog, row);
	const editors = await editorsOf(db, row.id);
	const viewers = await viewerCount(db, row.id);
	return { limits, planName: planName(catalog, row), editors, used: editors.length, viewers, overSeats: billingEnabled(db) && !limitsFit(limits, editors.length, viewers), keeperId: keeperOf(editors), catalog };
}

/**
 * True when this person is read-only because their org is over its seats: billing is on, they hold a seat, the org
 * has more editors than its limits allow, and they are not its keeper. What `workspaceAccess` passes as `readOnly`.
 */
export async function seatLimited(db: Db, row: OrgRow, userId: string, orgRole: OrgRole): Promise<boolean> {
	if (!billingEnabled(db) || !takesSeat(orgRole)) return false;
	const limits = row.limits ?? limitsOf(await plansOf(db), row);
	if (limits.editorSeats === null) return false;
	const editors = await editorsOf(db, row.id);
	if (limitsFit(limits, editors.length)) return false;
	return keeperOf(editors) !== userId;
}

/** "Team 5 (€19.99/month)", or a plain "a bigger plan" when no public plan fits. */
const labelOf = (p: CatalogPlan | null): string => (p ? planLabel(p) : "a bigger plan");

/** `402 plan_required`, naming the plan that fits in the body (`plan`, when one does) and the message. */
export const planRequired = (plan: CatalogPlan | null, message: string): RequestError => new RequestError(402, "plan_required", message, plan ? { plan: plan.id } : undefined);

/** The refusal for a write by someone who is read-only because of seats. */
export function overSeatsRefusal(row: Pick<OrgRow, "name">, fits: CatalogPlan | null): RequestError {
	return planRequired(fits, `${row.name} has more people who can edit than its plan includes, so you can view but not change anything or run agents until a plan fits. ${fits ? `${labelOf(fits)} fits. ` : ""}Monitors keep running.`);
}

/** `overSeatsRefusal` with the plan that fits the org's editors now. */
export async function overSeatsRefusalFor(db: Db, row: OrgRow): Promise<RequestError> {
	return overSeatsRefusal(row, smallestPlanFor(await plansOf(db), (await editorsOf(db, row.id)).length));
}

const seatsWord = (n: number | null) => (n === 1 ? "seat" : "seats");

/**
 * Refuses one more editor (an invite, accepting one, or making a viewer an editor) when the limits have no room for
 * them, or the org is already over seats. Viewers never reach this: see `assertViewersAllowed`.
 */
export async function assertRoomForEditor(db: Db, row: OrgRow, what: "invite" | "accept" | "promote"): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (limitsFit(state.limits, state.used + 1)) return;
	const next = smallestPlanFor(state.catalog, state.used + 1, state.limits.viewers ? 0 : state.viewers);
	const head = state.overSeats ? `${row.name} has more people who can edit than ${state.planName} includes.` : `${row.name} uses all ${state.limits.editorSeats} ${seatsWord(state.limits.editorSeats)} of ${state.planName}.`;
	// Without viewers there is nothing free to offer instead.
	const tail = what === "accept" ? (state.limits.viewers ? "Ask an owner to upgrade, or to invite you as a viewer (free)." : "Ask an owner to upgrade.") : state.limits.viewers ? "Viewers are free and always welcome." : "Viewers are free on every team plan.";
	throw planRequired(next, `${head} Upgrade to ${labelOf(next)} to ${what === "promote" ? "make more people editors" : "invite more people"}. ${tail}`);
}

/**
 * Refuses one more viewer (an invite, accepting one, or making an editor a viewer) where the limits allow none (Solo
 * is one person, and only team plans have people who only read).
 */
export async function assertViewersAllowed(db: Db, row: OrgRow, what: "invite" | "accept" | "demote"): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (state.limits.viewers) return;
	// Someone who stops editing frees a seat and becomes a viewer; anyone else is one more viewer.
	const next = what === "demote" ? smallestPlanFor(state.catalog, state.used - 1, state.viewers + 1) : smallestPlanFor(state.catalog, state.used, state.viewers + 1);
	const head = `${state.planName} has no viewers.`;
	const tail = what === "accept" ? "Ask an owner to upgrade." : what === "demote" ? `Upgrade to ${labelOf(next)} to make people viewers, or remove them.` : `Upgrade to ${labelOf(next)} to invite people who only read.`;
	throw planRequired(next, `${head} ${tail}`);
}

/** An org over its seats takes no invites at all until a plan fits. */
export async function assertNotOverSeats(db: Db, row: OrgRow): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (!state.overSeats) return;
	const fits = smallestPlanFor(state.catalog, state.used, state.viewers);
	if (!state.limits.viewers) throw planRequired(fits, `${state.planName} has no viewers and room for ${state.limits.editorSeats === 1 ? "one person" : `${state.limits.editorSeats} people`}, and ${row.name} has more, so it takes no invites until a plan fits. Upgrade to ${labelOf(fits)}, or remove people.`);
	throw planRequired(fits, `${row.name} has more people who can edit than ${state.planName} includes, so it takes no invites until a plan fits. Upgrade to ${labelOf(fits)}, or make people viewers.`);
}

/**
 * The caller may change things at the org level (create a workspace, connect a repository): a member who can edit.
 * A viewer gets 403; someone read-only because of seats gets 402.
 */
export async function requireOrgEditor(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (scope.role === "viewer") throw new RequestError(403, "forbidden", "Viewers can look at everything but not change it.");
	const db = c.get("deps").db;
	if (await seatLimited(db, scope.org, scope.auth.user.id, scope.role)) throw await overSeatsRefusalFor(db, scope.org);
	return scope;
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
	items: { data: { id: string; price: { id: string }; current_period_end?: number }[] };
}

interface StripeSchedule {
	id: string;
	phases: { start_date: number; end_date: number | null; items: { price: string | { id: string } }[] }[];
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

const priceIdOf = (p: string | { id: string }): string => (typeof p === "string" ? p : p.id);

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

	/** Stripe is set up: there is a key to call it with. Without one, limits still apply and paid plans cannot be bought. */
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
		if (!this.enabled) throw new RequestError(409, "billing_off", "This instance does not bill: every organization has every feature and no limit.");
	}

	/** The org's Stripe customer, created the first time an owner pays. */
	async #customer(row: OrgRow, email: string): Promise<string> {
		if (row.stripeCustomerId) return row.stripeCustomerId;
		const created = await this.#stripe<{ id: string }>("POST", "/v1/customers", { name: row.name, email, metadata: { orgId: row.id } });
		await this.deps.db.update(org).set({ stripeCustomerId: created.id }).where(eq(org.id, row.id));
		return created.id;
	}

	#return(row: OrgRow, query = ""): string {
		return `${this.deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}/${row.slug}/settings/billing${query}`;
	}

	/** A plan people can move to: one that exists and is not archived (the org's own plan stays open to it). */
	#target(cat: Catalog, row: Pick<OrgRow, "plan">, planId: string): CatalogPlan {
		const p = cat.byId.get(planId);
		if (!p || (p.row.archivedAt && p.id !== row.plan)) throw new RequestError(404, "plan_not_found", "There is no such plan to choose.");
		return p;
	}

	/** The Stripe price for a version and interval, or `409 payments_not_configured` saying what is missing. */
	#priceOf(version: VersionRow, name: string, interval: PlanInterval): string {
		if (!this.paymentsReady) throw paymentsNotConfigured();
		const price = stripePrice(version, interval);
		if (!price) throw paymentsNotConfigured(`${planLabel({ name, ...version }, interval)} cannot be bought on this instance yet: payments for it are not set up.`);
		return price;
	}

	/** A Checkout page for a first subscription (or one after the last ended). Stripe Tax adds VAT. */
	async checkout(row: OrgRow, planId: string, interval: PlanInterval, owner: { email: string }): Promise<string> {
		this.#requireOn();
		if (subscribed(row)) throw new RequestError(409, "already_subscribed", "This organization already has a subscription: change its plan instead.");
		const cat = await plansOf(this.deps.db);
		const target = this.#target(cat, row, planId);
		if (isFree(target.current)) throw new RequestError(409, "free_plan", `${target.name} is free: there is nothing to pay for.`);
		const state = await seatState(this.deps.db, row);
		this.#assertFits(row, target, state);
		const price = this.#priceOf(target.current, target.name, interval);
		const customer = await this.#customer(row, owner.email);
		const session = await this.#stripe<{ url: string }>("POST", "/v1/checkout/sessions", {
			mode: "subscription",
			customer,
			client_reference_id: row.id,
			line_items: [{ price, quantity: 1 }],
			automatic_tax: { enabled: true },
			customer_update: { address: "auto", name: "auto" },
			tax_id_collection: { enabled: true },
			subscription_data: { metadata: { orgId: row.id, planVersionId: target.current.id } },
			metadata: { orgId: row.id, planVersionId: target.current.id },
			success_url: this.#return(row, "?checkout=done"),
			cancel_url: this.#return(row),
		});
		return session.url;
	}

	/** Stripe's customer portal: payment method, invoices, billing address. */
	async portal(row: OrgRow): Promise<string> {
		this.#requireOn();
		if (!row.stripeCustomerId) throw new RequestError(409, "no_customer", "There is nothing to manage yet: choose a plan first.");
		const session = await this.#stripe<{ url: string }>("POST", "/v1/billing_portal/sessions", { customer: row.stripeCustomerId, return_url: this.#return(row) });
		return session.url;
	}

	#assertFits(row: Pick<OrgRow, "name">, plan: Pick<CatalogPlan, "name" | "limits">, state: Pick<SeatState, "used" | "viewers">): void {
		const { used, viewers } = state;
		const { limits } = plan;
		if (limitsFit(limits, used, viewers)) return;
		const seats = limits.editorSeats ?? used;
		const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
		// A plan without viewers: everyone over its seats has to go, and nobody can be made a viewer.
		if (!limits.viewers) {
			const extra = Math.max(0, used - seats) + viewers;
			const has = viewers === 0 ? `${used} who can edit` : used <= seats ? `${viewers === 1 ? "1 viewer" : `${viewers} viewers`}` : `${used} who can edit and ${viewers === 1 ? "1 viewer" : `${viewers} viewers`}`;
			throw new RequestError(409, "plan_too_small", `${plan.name} is for ${people(seats)} and has no viewers, and ${row.name} has ${has}. Remove ${people(extra)} first.`);
		}
		const extra = used - seats;
		throw new RequestError(409, "plan_too_small", `${plan.name} includes ${people(seats)} who can edit, and ${row.name} has ${used}. Remove ${people(extra)} or make ${extra === 1 ? "them a viewer" : "them viewers"} first.`);
	}

	/**
	 * Moves an org to another plan (docs/public/features/billing.md → Changing plans). An upgrade (nothing gets
	 * worse, and something gets better or the charge is no less) applies at once with proration; anything else is a
	 * downgrade, scheduled for the end of the paid period through a Stripe subscription schedule (or
	 * `cancel_at_period_end` for the free plan), so the org keeps what it paid for until then. Either way the org
	 * ends up on the plan's current version: a change of plan ends grandfathering.
	 */
	async changePlan(row: OrgRow, planId: string, interval: PlanInterval): Promise<void> {
		this.#requireOn();
		const cat = await plansOf(this.deps.db);
		const target = this.#target(cat, row, planId);
		await this.#moveTo(row, cat, target.current, interval, "auto");
	}

	/**
	 * A grandfathered org takes its plan's current terms (Settings → Billing, "Switch to current terms"): at once
	 * when they cost no less, else at the end of the paid period, like any downgrade.
	 */
	async currentTerms(row: OrgRow): Promise<void> {
		this.#requireOn();
		const cat = await plansOf(this.deps.db);
		const p = cat.byId.get(row.plan);
		if (!p || p.current.id === row.planVersionId) throw new RequestError(409, "already_current", "This organization is already on the current terms of its plan.");
		const from = versionOf(cat, row);
		const interval = row.planInterval ?? "month";
		await this.#moveTo(row, cat, p.current, interval, priceCents(p.current, interval) >= priceCents(from, interval) ? "now" : "later");
	}

	async #moveTo(row: OrgRow, cat: Catalog, to: VersionRow, interval: PlanInterval, when: "auto" | "now" | "later"): Promise<void> {
		const db = this.deps.db;
		const name = cat.byId.get(to.planId)?.name ?? to.planId;
		const state = await seatState(db, row);
		// A scheduled downgrade is refused only when the org would not fit now; it is checked the same way.
		this.#assertFits(row, { name, limits: to.limits }, state);
		const fromVersion = versionOf(cat, row);
		const fromInterval = row.planInterval ?? "month";
		if (to.id === row.planVersionId && (isFree(to) || fromInterval === interval)) {
			// Back to what it has: a scheduled change is dropped, nothing else moves.
			if (row.pendingPlanVersionId) await this.cancelPending(row);
			return;
		}
		const has = subscribed(row);
		if (!has) {
			if (!isFree(to)) throw new RequestError(409, "checkout_required", "Choose a plan through checkout first.");
			// From one free version to another: nothing to pay, nothing to wait for.
			await db.update(org).set(onVersion(to, null)).where(eq(org.id, row.id));
			return;
		}
		const now = when === "now" || (when === "auto" && isUpgrade({ ...fromVersion, name: "", limits: state.limits }, fromInterval, { ...to, name }, interval));
		if (isFree(to)) {
			// Ending a subscription is never at once: it runs to the end of what was paid for.
			await this.#releaseSchedule(row);
			const sub = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { cancel_at_period_end: true });
			const at = sub.current_period_end ?? sub.items.data[0]?.current_period_end;
			await db
				.update(org)
				.set({ pendingPlanVersionId: to.id, pendingPlanInterval: null, pendingAt: at ? new Date(at * 1000) : (row.planRenewsAt ?? new Date()), stripeScheduleId: null })
				.where(eq(org.id, row.id));
			return;
		}
		const price = this.#priceOf(to, name, interval);
		if (now) {
			await this.#releaseSchedule(row);
			const current = await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${row.stripeSubscriptionId}`);
			const item = current.items.data[0];
			if (!item) throw new RequestError(502, "stripe_error", "The subscription has no item to change.");
			const updated = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, {
				items: [{ id: item.id, price }],
				proration_behavior: "always_invoice",
				cancel_at_period_end: current.cancel_at_period_end ? false : undefined,
				metadata: { orgId: row.id, planVersionId: to.id },
			});
			await db.update(org).set(onVersion(to, interval)).where(eq(org.id, row.id));
			await this.applySubscription(updated);
			return;
		}
		// A downgrade: the current phase runs to its end at the current price, then the new price takes over.
		const sub = await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${row.stripeSubscriptionId}`);
		if (sub.cancel_at_period_end) await this.#stripe("POST", `/v1/subscriptions/${sub.id}`, { cancel_at_period_end: false });
		const scheduleId = row.stripeScheduleId ?? sub.schedule ?? (await this.#stripe<StripeSchedule>("POST", "/v1/subscription_schedules", { from_subscription: sub.id })).id;
		const schedule = await this.#stripe<StripeSchedule>("GET", `/v1/subscription_schedules/${scheduleId}`);
		const phase = schedule.phases.find((p) => p.end_date && p.end_date * 1000 > Date.now()) ?? schedule.phases[0];
		const end = phase?.end_date ?? sub.current_period_end ?? sub.items.data[0]?.current_period_end;
		if (!phase || !end) throw new RequestError(502, "stripe_error", "Stripe did not say when the paid period ends.");
		await this.#stripe("POST", `/v1/subscription_schedules/${scheduleId}`, {
			end_behavior: "release",
			phases: [
				{ items: phase.items.map((i) => ({ price: priceIdOf(i.price), quantity: 1 })), start_date: phase.start_date, end_date: end, proration_behavior: "none" },
				{ items: [{ price, quantity: 1 }], iterations: 1, metadata: { orgId: row.id, planVersionId: to.id }, proration_behavior: "none" },
			],
		});
		await db.update(org).set({ pendingPlanVersionId: to.id, pendingPlanInterval: interval, pendingAt: new Date(end * 1000), stripeScheduleId: scheduleId }).where(eq(org.id, row.id));
	}

	/** Lets go of a schedule that carried a pending change: the subscription goes on as it is. */
	async #releaseSchedule(row: Pick<OrgRow, "stripeScheduleId">): Promise<void> {
		if (!row.stripeScheduleId) return;
		await this.#stripe("POST", `/v1/subscription_schedules/${row.stripeScheduleId}/release`, {}).catch((err) => {
			// Already released or finished: nothing is left to undo.
			if (!(err instanceof RequestError && err.status === 404)) throw err;
		});
	}

	/** Cancels a scheduled change ("Keep Team 5"): the org stays on what it has, and renews as before. */
	async cancelPending(row: OrgRow): Promise<void> {
		this.#requireOn();
		if (!row.pendingPlanVersionId) throw new RequestError(409, "nothing_pending", "There is no change waiting to happen.");
		if (row.stripeScheduleId) await this.#releaseSchedule(row);
		else if (subscribed(row)) await this.#stripe("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { cancel_at_period_end: false });
		await this.deps.db.update(org).set(NO_PENDING).where(eq(org.id, row.id));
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
			const ending = isFree(to) ? { billingStatus: "ended" as const, stripeSubscriptionId: null, planRenewsAt: null } : {};
			await db.update(org).set({ ...onVersion(to, (row.pendingPlanInterval as PlanInterval | null) ?? row.planInterval), ...ending }).where(and(eq(org.id, row.id), eq(org.pendingPlanVersionId, to.id)));
			applied++;
		}
		return applied;
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Prices pasted in Admin → Plans
	 * ------------------------------------------------------------------------------------------------------- */

	/**
	 * Checks a pasted Stripe price against what the version sells: it exists, is active, in euros, recurring each
	 * month or year as the field says, at the version's amount. Null when it matches; else what does not. Yard never
	 * creates or changes a price.
	 */
	async checkPrice(priceId: string, interval: PlanInterval, cents: number, currency = "eur"): Promise<string | null> {
		let price: StripePrice;
		try {
			price = await this.#stripe<StripePrice>("GET", `/v1/prices/${encodeURIComponent(priceId)}`);
		} catch (err) {
			if (err instanceof RequestError && err.status === 404) return `${priceId} does not exist in this Stripe account.`;
			throw err;
		}
		const problems: string[] = [];
		if (!price.active) problems.push("it is archived (inactive)");
		if (price.currency?.toLowerCase() !== currency) problems.push(`its currency is ${price.currency?.toUpperCase()}, not ${currency.toUpperCase()}`);
		if (!price.recurring) problems.push("it is a one-time price, not a recurring one");
		else if (price.recurring.interval !== interval || (price.recurring.interval_count ?? 1) !== 1) problems.push(`it bills every ${price.recurring.interval_count && price.recurring.interval_count > 1 ? `${price.recurring.interval_count} ` : ""}${price.recurring.interval}, not every ${interval}`);
		if (price.unit_amount !== cents) problems.push(`its amount is ${price.unit_amount === null ? "not fixed" : euros(price.unit_amount)}, not ${euros(cents)}`);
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

	/**
	 * Sets the org's plan from a subscription as Stripe sees it. A price the org already has (its own version, also a
	 * grandfathered one) changes nothing about its limits; another price puts it on exactly that version's terms.
	 */
	async applySubscription(sub: StripeSubscription): Promise<void> {
		const row = await this.#orgFor(sub.customer, sub.metadata?.orgId);
		if (!row) {
			console.warn(JSON.stringify({ tag: "stripe_subscription_unmatched", subscription: sub.id }));
			return;
		}
		// Another subscription than the one we track (an old one ending): only the current one decides.
		if (row.stripeSubscriptionId && row.stripeSubscriptionId !== sub.id && !["active", "trialing", "past_due"].includes(sub.status)) return;
		const item = sub.items?.data?.[0];
		const cat = await plansOf(this.deps.db);
		const own = versionOf(cat, row);
		const ownInterval = item && own.stripePriceMonth === item.price.id ? "month" : item && own.stripePriceYear === item.price.id ? "year" : null;
		const known = ownInterval ? { version: own, interval: ownInterval as PlanInterval } : item ? versionForPrice(cat, item.price.id) : null;
		const periodEnd = sub.current_period_end ?? item?.current_period_end;
		const base = { stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id };
		if (sub.status === "active" || sub.status === "trialing" || sub.status === "past_due") {
			if (!known) console.warn(JSON.stringify({ tag: "stripe_unknown_price", price: item?.price.id ?? null }));
			const terms = !known ? {} : ownInterval && row.planVersionId ? { planInterval: known.interval } : onVersion(known.version, known.interval);
			// The pending change came in (or the subscription no longer ends): nothing waits any more.
			const pending = row.pendingPlanVersionId;
			const pendingDone = pending && ((known && known.version.id === pending) || (isFreeVersion(cat, pending) ? !sub.cancel_at_period_end : !row.stripeScheduleId && !sub.schedule)) ? NO_PENDING : {};
			await this.deps.db
				.update(org)
				.set({
					...base,
					...pendingDone,
					...terms,
					billingStatus: sub.status === "past_due" ? "past_due" : "active",
					planRenewsAt: periodEnd ? new Date(periodEnd * 1000) : null,
					// A plan that fits now: should it end later, the owner hears about it again.
					overSeatsNotifiedAt: null,
				})
				.where(eq(org.id, row.id));
			return;
		}
		if (sub.status === "canceled" || sub.status === "incomplete_expired" || sub.status === "unpaid") {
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
			.set({ stripeCustomerId: customer, ...defaultTerms(cat), ...NO_PENDING, planInterval: null, billingStatus: "ended", stripeSubscriptionId: null, planRenewsAt: null })
			.where(eq(org.id, orgId));
	}

	async handleEvent(event: { type: string; data: { object: Record<string, unknown> } }): Promise<void> {
		const object = event.data?.object ?? {};
		switch (event.type) {
			case "checkout.session.completed": {
				const customer = object.customer as string | undefined;
				const orgId = (object.client_reference_id as string | undefined) ?? (object.metadata as Record<string, string> | undefined)?.orgId;
				const row = await this.#orgFor(customer, orgId);
				if (!row || !customer) return;
				await this.deps.db.update(org).set({ stripeCustomerId: customer }).where(eq(org.id, row.id));
				const subId = object.subscription as string | undefined;
				if (subId) await this.applySubscription(await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${subId}`));
				return;
			}
			case "customer.subscription.created":
			case "customer.subscription.updated":
				await this.applySubscription(object as unknown as StripeSubscription);
				return;
			case "customer.subscription.deleted": {
				const sub = object as unknown as StripeSubscription;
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
				const row = await this.#orgFor(object.customer as string | undefined, null);
				// Full access while Stripe retries; only an ended subscription makes the org over seats.
				if (row && row.billingStatus === "active") await this.deps.db.update(org).set({ billingStatus: "past_due" }).where(eq(org.id, row.id));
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
		const people = await db
			.select({ userId: orgMember.userId, name: user.name, role: orgMember.role })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, row.id))
			.orderBy(asc(orgMember.createdAt), asc(orgMember.userId));
		const editors = people.filter((p) => takesSeat(p.role));
		const viewers = people.filter((p) => !takesSeat(p.role));
		const version = versionOf(cat, row);
		const limits = limitsOf(cat, row);
		const on = this.enabled;
		const overSeats = on && !limitsFit(limits, editors.length, viewers.length);
		const keeperId = keeperOf(editors);
		const keeper = editors.find((e) => e.userId === keeperId);
		const [invites] = await db
			.select({ n: count() })
			.from(orgInvite)
			.where(and(eq(orgInvite.orgId, row.id), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date())));
		const paying = row.billingStatus === "active" || row.billingStatus === "past_due";
		const current = cat.byId.get(version.planId)?.current;
		const pendingVersion = row.pendingPlanVersionId ? cat.versions.get(row.pendingPlanVersionId) : undefined;
		const free = isFree(version);
		return {
			enabled: on,
			paymentsReady: on && this.paymentsReady,
			plan: version.planId,
			interval: free ? null : (row.planInterval ?? null),
			terms: termsDto(cat, version),
			limits,
			grandfathered: !!current && current.id !== version.id,
			currentTerms: current && current.id !== version.id ? termsDto(cat, current) : null,
			pending: pendingVersion && row.pendingAt ? { plan: pendingVersion.planId, name: cat.byId.get(pendingVersion.planId)?.name ?? pendingVersion.planId, interval: (row.pendingPlanInterval as PlanInterval | null) ?? null, at: row.pendingAt.toISOString() } : null,
			plans: choosable(cat).map((p) => planDto(cat, p)),
			status: row.billingStatus,
			seats: { used: editors.length, included: limits.editorSeats },
			editors,
			viewers,
			pendingInvites: invites?.n ?? 0,
			overSeats,
			keeper: keeper ? { userId: keeper.userId, name: keeper.name } : null,
			readOnly: overSeats && takesSeat(caller.role) && caller.userId !== keeperId,
			fits: smallestPlanFor(cat, editors.length, viewers.length)?.id ?? null,
			upgradeTo: on && !limitsFit(limits, editors.length + 1) ? (smallestPlanFor(cat, editors.length + 1, limits.viewers ? 0 : viewers.length)?.id ?? null) : null,
			renewsAt: paying ? (row.planRenewsAt?.toISOString() ?? null) : null,
			nextChargeCents: paying && !free ? priceCents(version, row.planInterval ?? "month") : null,
			canManage: caller.role === "owner",
			hasCustomer: !!row.stripeCustomerId,
		};
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * The over-seats email
	 * ------------------------------------------------------------------------------------------------------- */

	/**
	 * Emails the keeper of every org that is over seats, once (`overSeatsNotifiedAt`): when billing goes live, and
	 * again only after a plan fitted in between. Returns how many went out.
	 */
	async notifyOverSeats(): Promise<number> {
		if (!this.enabled) return 0;
		const db = this.deps.db;
		const cat = await plansOf(db);
		const counts = await db.select({ orgId: orgMember.orgId, role: orgMember.role, n: count() }).from(orgMember).groupBy(orgMember.orgId, orgMember.role);
		const used = new Map<string, number>();
		const viewers = new Map<string, number>();
		for (const c of counts) {
			const into = takesSeat(c.role) ? used : viewers;
			into.set(c.orgId, (into.get(c.orgId) ?? 0) + c.n);
		}
		let sent = 0;
		for (const row of await db.select().from(org)) {
			const over = !limitsFit(limitsOf(cat, row), used.get(row.id) ?? 0, viewers.get(row.id) ?? 0);
			if (!over) {
				if (row.overSeatsNotifiedAt) await db.update(org).set({ overSeatsNotifiedAt: null }).where(eq(org.id, row.id));
				continue;
			}
			if (row.overSeatsNotifiedAt) continue;
			const state = await seatState(db, row);
			const [keeper] = state.keeperId ? await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, state.keeperId)) : [];
			// Claim it first, so two processes never send it twice.
			const [claimed] = await db.update(org).set({ overSeatsNotifiedAt: new Date() }).where(and(eq(org.id, row.id), isNull(org.overSeatsNotifiedAt))).returning({ id: org.id });
			if (!claimed || !keeper) continue;
			await this.deps.mailer.send({ to: keeper.email, kind: "notify", ...overSeatsEmail(this.deps, { orgName: row.name, slug: row.slug, planName: state.planName, limits: state.limits, used: state.used, viewers: state.viewers, fits: smallestPlanFor(cat, state.used, state.viewers) }) });
			sent++;
		}
		return sent;
	}

	/** Applies scheduled changes that are due, then checks seats: now and hourly, on one API process (`cluster.leader`). Only with BILLING on. */
	start(): void {
		if (!this.enabled || this.#timer) return;
		const run = () =>
			void this.deps.cluster
				.leader("billing-over-seats", async () => {
					await this.applyDuePending();
					await this.notifyOverSeats();
				})
				.catch((err) => console.error(JSON.stringify({ tag: "billing_over_seats_failed", error: String(err) })));
		this.#timer = setInterval(run, 3600_000);
		this.#timer.unref?.();
		setTimeout(run, 10_000).unref?.();
	}

	stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}
}

const isFreeVersion = (cat: Catalog, versionId: string): boolean => {
	const v = cat.versions.get(versionId);
	return !!v && isFree(v);
};

function overSeatsEmail(deps: Pick<AppDeps, "env">, input: { orgName: string; slug: string; planName: string; limits: PlanLimits; used: number; viewers: number; fits: CatalogPlan | null }) {
	const { limits, planName } = input;
	const fits = labelOf(input.fits);
	const web = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");
	// Only viewers too many: a plan without them that still fits its editors. Nobody loses anything then.
	const onlyViewers = limitsFit(limits, input.used);
	const total = input.used + (limits.viewers ? 0 : input.viewers);
	const viewers = input.viewers === 1 ? "1 viewer" : `${input.viewers} viewers`;
	const forWhom = limits.editorSeats === 1 ? "one person" : `${limits.editorSeats} people`;
	return {
		subject: `${input.orgName} needs a plan for ${total} people`,
		...renderEmail({
			baseUrl: web,
			preheader: onlyViewers ? `${input.orgName} has ${viewers}; ${planName} is for ${forWhom}.` : `${input.orgName} has ${input.used} people who can edit; ${planName} includes ${limits.editorSeats ?? "any number"}.`,
			heading: `${input.orgName} needs a plan`,
			paragraphs: onlyViewers
				? [
						`${input.orgName} has ${viewers}, and the ${planName} plan is for ${forWhom}, with no viewers. They can still read everything, but ${input.orgName} takes no invites until a plan fits.`,
						`${fits} fits: viewers are free on every team plan. Or remove them. Nothing is deleted, and monitors keep running and alerting.`,
					]
				: [
						`${input.orgName} has ${input.used} people who can edit, and the ${planName} plan includes ${limits.editorSeats}. You keep full access; everyone else can view but not change anything or run agents until a plan fits.`,
						limits.viewers
							? `${fits} fits. Or make people viewers: people who only read are free on every team plan. Nobody is removed, nothing is deleted, and monitors keep running and alerting.`
							: `${fits} fits, and people who only read are free on every team plan. Nobody is removed, nothing is deleted, and monitors keep running and alerting.`,
					],
			action: { label: "Choose a plan", url: `${web}/${input.slug}/settings/billing` },
			footer: { reason: `You got this because you are the owner of ${input.orgName} on Yard.` },
		}),
	};
}

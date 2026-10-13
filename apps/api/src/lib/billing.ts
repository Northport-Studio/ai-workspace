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
 * sets `org.plan` from Stripe. With `BILLING` unset (self-hosted Yard, development) nothing is limited.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { type OrgRole, type Plan, type PlanId, type PlanInterval, PAID_PLANS, planById, planFits, planLabel, priceCents, RequestError, smallestPlanFor, takesSeat } from "@yard/shared";
import type { Billing as BillingDto } from "@yard/shared/contract";
import { and, asc, count, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { Db } from "../db/client.ts";
import { org, orgInvite, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { renderEmail } from "./email-layout.ts";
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

/** The plan that applies: an ended subscription is Solo again, whatever plan it was. `past_due` keeps its plan. */
export const effectivePlan = (row: Pick<OrgRow, "plan" | "billingStatus">): Plan => (row.billingStatus === "ended" ? planById("free") : planById(row.plan));

export interface SeatState {
	plan: Plan;
	/** People who can edit, oldest member first. */
	editors: { userId: string; role: OrgRole; createdAt: Date }[];
	used: number;
	/** People who only read. They count only on a plan without viewers (Solo). */
	viewers: number;
	overSeats: boolean;
	/** The oldest owner: keeps full access while the org is over seats. */
	keeperId: string | null;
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
	const plan = effectivePlan(row);
	const editors = await editorsOf(db, row.id);
	const viewers = await viewerCount(db, row.id);
	return { plan, editors, used: editors.length, viewers, overSeats: billingEnabled(db) && !planFits(plan, editors.length, viewers), keeperId: keeperOf(editors) };
}

/**
 * True when this person is read-only because their org is over its seats: billing is on, they hold a seat, the org
 * has more editors than its plan includes, and they are not its keeper. What `workspaceAccess` passes as `readOnly`.
 */
export async function seatLimited(db: Db, row: OrgRow, userId: string, orgRole: OrgRole): Promise<boolean> {
	if (!billingEnabled(db) || !takesSeat(orgRole)) return false;
	const plan = effectivePlan(row);
	if (plan.seats === null) return false;
	const editors = await editorsOf(db, row.id);
	if (planFits(plan, editors.length)) return false;
	return keeperOf(editors) !== userId;
}

/** `402 plan_required`, naming the plan that fits in the body (`plan`) and the message. */
export const planRequired = (plan: Plan, message: string): RequestError => new RequestError(402, "plan_required", message, { plan: plan.id });

/** The refusal for a write by someone who is read-only because of seats. */
export function overSeatsRefusal(row: Pick<OrgRow, "name">, fits: Plan): RequestError {
	return planRequired(fits, `${row.name} has more people who can edit than its plan includes, so you can view but not change anything or run agents until a plan fits. ${planLabel(fits)} fits. Monitors keep running.`);
}

/**
 * Refuses one more editor (an invite, accepting one, or making a viewer an editor) when the plan has no room for
 * them, or the org is already over seats. Viewers never reach this: see `assertViewersAllowed`.
 */
export async function assertRoomForEditor(db: Db, row: OrgRow, what: "invite" | "accept" | "promote"): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (planFits(state.plan, state.used + 1)) return;
	const next = smallestPlanFor(state.used + 1);
	const head = state.overSeats ? `${row.name} has more people who can edit than ${state.plan.name} includes.` : `${row.name} uses all ${state.plan.seats} ${state.plan.seats === 1 ? "seat" : "seats"} of ${state.plan.name}.`;
	// Solo has no viewers, so there is nothing free to offer instead.
	const tail = what === "accept" ? (state.plan.viewers ? "Ask an owner to upgrade, or to invite you as a viewer (free)." : "Ask an owner to upgrade.") : state.plan.viewers ? "Viewers are free and always welcome." : "Viewers are free on every team plan.";
	throw planRequired(next, `${head} Upgrade to ${planLabel(next)} to ${what === "promote" ? "make more people editors" : "invite more people"}. ${tail}`);
}

/**
 * Refuses one more viewer (an invite, accepting one, or making an editor a viewer) on a plan that has none: Solo is
 * one person, and only team plans have people who only read.
 */
export async function assertViewersAllowed(db: Db, row: OrgRow, what: "invite" | "accept" | "demote"): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (state.plan.viewers) return;
	// Someone who stops editing frees a seat and becomes a viewer; anyone else is one more viewer.
	const next = what === "demote" ? smallestPlanFor(state.used - 1, state.viewers + 1) : smallestPlanFor(state.used, state.viewers + 1);
	const head = `${state.plan.name} is for one person and has no viewers.`;
	const tail = what === "accept" ? "Ask an owner to upgrade." : what === "demote" ? `Upgrade to ${planLabel(next)} to make people viewers, or remove them.` : `Upgrade to ${planLabel(next)} to invite people who only read.`;
	throw planRequired(next, `${head} ${tail}`);
}

/** An org over its seats takes no invites at all until a plan fits. */
export async function assertNotOverSeats(db: Db, row: OrgRow): Promise<void> {
	if (!billingEnabled(db)) return;
	const state = await seatState(db, row);
	if (!state.overSeats) return;
	const fits = smallestPlanFor(state.used, state.viewers);
	if (!state.plan.viewers) throw planRequired(fits, `${state.plan.name} is for one person and ${row.name} has more, so it takes no invites until a plan fits. Upgrade to ${planLabel(fits)}, or remove people.`);
	throw planRequired(fits, `${row.name} has more people who can edit than ${state.plan.name} includes, so it takes no invites until a plan fits. Upgrade to ${planLabel(fits)}, or make people viewers.`);
}

/**
 * The caller may change things at the org level (create a workspace, connect a repository): a member who can edit.
 * A viewer gets 403; someone read-only because of seats gets 402.
 */
export async function requireOrgEditor(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (scope.role === "viewer") throw new RequestError(403, "forbidden", "Viewers can look at everything but not change it.");
	const db = c.get("deps").db;
	if (await seatLimited(db, scope.org, scope.auth.user.id, scope.role)) throw overSeatsRefusal(scope.org, smallestPlanFor((await editorsOf(db, scope.org.id)).length));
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
	metadata?: Record<string, string>;
	items: { data: { id: string; price: { id: string }; current_period_end?: number }[] };
}

/** `409 payments_not_configured`: billing is on, but this instance cannot take payments (no Stripe key, or no price for the plan). */
export const paymentsNotConfigured = (message = "Payments are not set up on this instance yet."): RequestError => new RequestError(409, "payments_not_configured", message);

/** How long a webhook signature stays good (Stripe's own default). */
const SIGNATURE_TOLERANCE_S = 300;

export class Billing {
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly deps: AppDeps) {
		setBillingFor(deps.db, deps.env.BILLING);
	}

	get enabled(): boolean {
		return this.deps.env.BILLING;
	}

	/** Stripe is set up: there is a key to call it with. Without one, limits still apply and paid plans cannot be bought. */
	get paymentsReady(): boolean {
		return !!this.deps.env.STRIPE_SECRET_KEY;
	}

	/** The Stripe price for a plan and interval, from config. */
	priceFor(plan: PlanId, interval: PlanInterval): string | undefined {
		const env = this.deps.env;
		const prices: Record<string, string | undefined> = {
			"team2:month": env.STRIPE_PRICE_TEAM2_MONTH,
			"team2:year": env.STRIPE_PRICE_TEAM2_YEAR,
			"team5:month": env.STRIPE_PRICE_TEAM5_MONTH,
			"team5:year": env.STRIPE_PRICE_TEAM5_YEAR,
			"team10:month": env.STRIPE_PRICE_TEAM10_MONTH,
			"team10:year": env.STRIPE_PRICE_TEAM10_YEAR,
			"business:month": env.STRIPE_PRICE_BUSINESS_MONTH,
			"business:year": env.STRIPE_PRICE_BUSINESS_YEAR,
		};
		return prices[`${plan}:${interval}`];
	}

	/** Which plan a Stripe price is, or null for a price this instance does not know. */
	planForPrice(priceId: string): { plan: PlanId; interval: PlanInterval } | null {
		for (const p of PAID_PLANS) for (const interval of ["month", "year"] as const) if (this.priceFor(p.id, interval) === priceId) return { plan: p.id, interval };
		return null;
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
			throw new RequestError(502, "stripe_error", json.error?.message ?? "Stripe refused the request.");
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

	/** A Checkout page for a first subscription (or one after the last ended). Stripe Tax adds VAT. */
	async checkout(row: OrgRow, plan: PlanId, interval: PlanInterval, owner: { email: string }): Promise<string> {
		this.#requireOn();
		if (row.stripeSubscriptionId && (row.billingStatus === "active" || row.billingStatus === "past_due")) {
			throw new RequestError(409, "already_subscribed", "This organization already has a subscription: change its plan instead.");
		}
		const state = await seatState(this.deps.db, row);
		this.#assertFits(row, planById(plan), state);
		const price = this.priceFor(plan, interval);
		if (!price) throw paymentsNotConfigured(`${planLabel(plan, interval)} cannot be bought on this instance yet: payments for it are not set up.`);
		const customer = await this.#customer(row, owner.email);
		const session = await this.#stripe<{ url: string }>("POST", "/v1/checkout/sessions", {
			mode: "subscription",
			customer,
			client_reference_id: row.id,
			line_items: [{ price, quantity: 1 }],
			automatic_tax: { enabled: true },
			customer_update: { address: "auto", name: "auto" },
			tax_id_collection: { enabled: true },
			subscription_data: { metadata: { orgId: row.id } },
			metadata: { orgId: row.id },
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

	#assertFits(row: Pick<OrgRow, "name">, plan: Plan, state: Pick<SeatState, "used" | "viewers">): void {
		const { used, viewers } = state;
		if (planFits(plan, used, viewers)) return;
		const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
		// A plan without viewers (Solo) is one person: everyone else has to go, and nobody can be made a viewer.
		if (!plan.viewers) {
			const extra = used - plan.seats! + viewers;
			const has = viewers === 0 ? `${used} who can edit` : used <= plan.seats! ? `${viewers === 1 ? "1 viewer" : `${viewers} viewers`}` : `${used} who can edit and ${viewers === 1 ? "1 viewer" : `${viewers} viewers`}`;
			throw new RequestError(409, "plan_too_small", `${plan.name} is for ${people(plan.seats!)} and has no viewers, and ${row.name} has ${has}. Remove ${people(extra)} first.`);
		}
		const extra = used - plan.seats!;
		throw new RequestError(
			409,
			"plan_too_small",
			`${plan.name} includes ${people(plan.seats!)} who can edit, and ${row.name} has ${used}. Remove ${people(extra)} or make ${extra === 1 ? "them a viewer" : "them viewers"} first.`,
		);
	}

	/**
	 * Moves an org with a subscription to another plan at once, with proration both ways (Stripe invoices the
	 * difference now). Solo ends the subscription. Fewer seats than editors is refused; viewers only count for Solo, which has none.
	 */
	async changePlan(row: OrgRow, plan: PlanId, interval: PlanInterval): Promise<void> {
		this.#requireOn();
		const state = await seatState(this.deps.db, row);
		const target = planById(plan);
		this.#assertFits(row, target, state);
		const subscribed = !!row.stripeSubscriptionId && (row.billingStatus === "active" || row.billingStatus === "past_due");
		if (target.id === "free") {
			if (subscribed) await this.#stripe("DELETE", `/v1/subscriptions/${row.stripeSubscriptionId}`, { prorate: true, invoice_now: true });
			await this.deps.db.update(org).set({ plan: "free", planInterval: null, billingStatus: subscribed ? "ended" : row.billingStatus, stripeSubscriptionId: null, planRenewsAt: null }).where(eq(org.id, row.id));
			return;
		}
		if (!subscribed) throw new RequestError(409, "checkout_required", "Choose a plan through checkout first.");
		if (row.plan === target.id && row.planInterval === interval) return;
		const price = this.priceFor(target.id, interval);
		if (!price) throw paymentsNotConfigured(`${planLabel(target, interval)} cannot be bought on this instance yet: payments for it are not set up.`);
		const current = await this.#stripe<StripeSubscription>("GET", `/v1/subscriptions/${row.stripeSubscriptionId}`);
		const item = current.items.data[0];
		if (!item) throw new RequestError(502, "stripe_error", "The subscription has no item to change.");
		// Only the owner's change touches the subscription's price: until then it keeps the price it was bought at.
		const updated = await this.#stripe<StripeSubscription>("POST", `/v1/subscriptions/${row.stripeSubscriptionId}`, { items: [{ id: item.id, price }], proration_behavior: "always_invoice" });
		await this.applySubscription(updated);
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

	/** Sets the org's plan from a subscription as Stripe sees it. */
	async applySubscription(sub: StripeSubscription): Promise<void> {
		const row = await this.#orgFor(sub.customer, sub.metadata?.orgId);
		if (!row) {
			console.warn(JSON.stringify({ tag: "stripe_subscription_unmatched", subscription: sub.id }));
			return;
		}
		// Another subscription than the one we track (an old one ending): only the current one decides.
		if (row.stripeSubscriptionId && row.stripeSubscriptionId !== sub.id && !["active", "trialing", "past_due"].includes(sub.status)) return;
		const item = sub.items?.data?.[0];
		const known = item ? this.planForPrice(item.price.id) : null;
		const periodEnd = sub.current_period_end ?? item?.current_period_end;
		const base = { stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id };
		if (sub.status === "active" || sub.status === "trialing" || sub.status === "past_due") {
			if (!known) console.warn(JSON.stringify({ tag: "stripe_unknown_price", price: item?.price.id ?? null }));
			await this.deps.db
				.update(org)
				.set({
					...base,
					...(known ? { plan: known.plan, planInterval: known.interval } : {}),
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

	async #ended(orgId: string, customer: string): Promise<void> {
		await this.deps.db.update(org).set({ stripeCustomerId: customer, plan: "free", planInterval: null, billingStatus: "ended", stripeSubscriptionId: null, planRenewsAt: null }).where(eq(org.id, orgId));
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
		const people = await db
			.select({ userId: orgMember.userId, name: user.name, role: orgMember.role })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, row.id))
			.orderBy(asc(orgMember.createdAt), asc(orgMember.userId));
		const editors = people.filter((p) => takesSeat(p.role));
		const viewers = people.filter((p) => !takesSeat(p.role));
		const plan = effectivePlan(row);
		const on = this.enabled;
		const overSeats = on && !planFits(plan, editors.length, viewers.length);
		const keeperId = keeperOf(editors);
		const keeper = editors.find((e) => e.userId === keeperId);
		const [pending] = await db
			.select({ n: count() })
			.from(orgInvite)
			.where(and(eq(orgInvite.orgId, row.id), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date())));
		const paying = row.billingStatus === "active" || row.billingStatus === "past_due";
		return {
			enabled: on,
			paymentsReady: on && this.paymentsReady,
			plan: plan.id,
			interval: plan.id === "free" ? null : (row.planInterval ?? null),
			status: row.billingStatus,
			seats: { used: editors.length, included: plan.seats },
			editors,
			viewers,
			pendingInvites: pending?.n ?? 0,
			overSeats,
			keeper: keeper ? { userId: keeper.userId, name: keeper.name } : null,
			readOnly: overSeats && takesSeat(caller.role) && caller.userId !== keeperId,
			fits: smallestPlanFor(editors.length, viewers.length).id,
			upgradeTo: on && !planFits(plan, editors.length + 1) ? smallestPlanFor(editors.length + 1).id : null,
			renewsAt: paying ? (row.planRenewsAt?.toISOString() ?? null) : null,
			nextChargeCents: paying && plan.id !== "free" ? priceCents(plan, row.planInterval ?? "month") : null,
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
		const counts = await db.select({ orgId: orgMember.orgId, role: orgMember.role, n: count() }).from(orgMember).groupBy(orgMember.orgId, orgMember.role);
		const used = new Map<string, number>();
		const viewers = new Map<string, number>();
		for (const c of counts) {
			const into = takesSeat(c.role) ? used : viewers;
			into.set(c.orgId, (into.get(c.orgId) ?? 0) + c.n);
		}
		let sent = 0;
		for (const row of await db.select().from(org)) {
			const over = !planFits(effectivePlan(row), used.get(row.id) ?? 0, viewers.get(row.id) ?? 0);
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
			await this.deps.mailer.send({ to: keeper.email, kind: "notify", ...overSeatsEmail(this.deps, { orgName: row.name, slug: row.slug, plan: state.plan, used: state.used, viewers: state.viewers }) });
			sent++;
		}
		return sent;
	}

	/** Checks now and then hourly, on one API process (`cluster.leader`). Only with BILLING on. */
	start(): void {
		if (!this.enabled || this.#timer) return;
		const run = () => void this.deps.cluster.leader("billing-over-seats", async () => void (await this.notifyOverSeats())).catch((err) => console.error(JSON.stringify({ tag: "billing_over_seats_failed", error: String(err) })));
		this.#timer = setInterval(run, 3600_000);
		this.#timer.unref?.();
		setTimeout(run, 10_000).unref?.();
	}

	stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}
}

function overSeatsEmail(deps: Pick<AppDeps, "env">, input: { orgName: string; slug: string; plan: Plan; used: number; viewers: number }) {
	const fits = smallestPlanFor(input.used, input.viewers);
	const web = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");
	// Only viewers too many: a plan without them (Solo) that still fits its editors. Nobody loses anything then.
	const onlyViewers = planFits(input.plan, input.used);
	const total = input.used + (input.plan.viewers ? 0 : input.viewers);
	const viewers = input.viewers === 1 ? "1 viewer" : `${input.viewers} viewers`;
	return {
		subject: `${input.orgName} needs a plan for ${total} people`,
		...renderEmail({
			baseUrl: web,
			preheader: onlyViewers ? `${input.orgName} has ${viewers}; ${input.plan.name} is for one person.` : `${input.orgName} has ${input.used} people who can edit; ${input.plan.name} includes ${input.plan.seats ?? "any number"}.`,
			heading: `${input.orgName} needs a plan`,
			paragraphs: onlyViewers
				? [
						`${input.orgName} has ${viewers}, and the ${input.plan.name} plan is for one person, with no viewers. They can still read everything, but ${input.orgName} takes no invites until a plan fits.`,
						`${planLabel(fits)} fits: viewers are free on every team plan. Or remove them. Nothing is deleted, and monitors keep running and alerting.`,
					]
				: [
						`${input.orgName} has ${input.used} people who can edit, and the ${input.plan.name} plan includes ${input.plan.seats === 1 ? "1" : input.plan.seats}. You keep full access; everyone else can view but not change anything or run agents until a plan fits.`,
						input.plan.viewers
							? `${planLabel(fits)} fits. Or make people viewers: people who only read are free on every team plan. Nobody is removed, nothing is deleted, and monitors keep running and alerting.`
							: `${planLabel(fits)} fits, and people who only read are free on every team plan. Nobody is removed, nothing is deleted, and monitors keep running and alerting.`,
					],
			action: { label: "Choose a plan", url: `${web}/${input.slug}/settings/billing` },
			footer: { reason: `You got this because you are the owner of ${input.orgName} on Yard.` },
		}),
	};
}

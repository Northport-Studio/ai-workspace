import { z } from "zod";

/**
 * Licenses and plans are data (docs/public/features/billing.md): instance admins manage them in Admin → Plans, and
 * the API serves them (`GET /v1/plans`). A *license* belongs to a person, costs a price per month or year, and lets
 * them edit in any organization where their role allows it (and use hosted domains). Without one a person reads
 * everything they can see, and edits only what they created or own. An *Enterprise* plan is bought by an
 * organization for all its members at a lower per-seat price, with a minimum number of seats. Prices are per seat.
 * Workspaces, projects, agents, monitors and the runners people bring are never counted.
 */
export const PlanId = z
	.string()
	.min(1)
	.max(40)
	.regex(/^[a-z0-9][a-z0-9-]*$/, "Lowercase letters, digits and dashes");
export type PlanId = z.infer<typeof PlanId>;

export const PlanInterval = z.enum(["month", "year"]);
export type PlanInterval = z.infer<typeof PlanInterval>;

/**
 * What a plan allows, one closed object: a new key needs its own enforcement point (and a direction in
 * `LIMIT_DIRECTION`), so nothing is limited by accident.
 */
export const PlanLimits = z
	.object({
		/** The fewest seats it is sold in: 1 for a license, 10 for Enterprise. */
		minSeats: z.number().int().min(1).max(1_000_000),
		/** Bought by an organization, it licenses every member of that organization (and nobody outside it). */
		coversOrg: z.boolean(),
	})
	.strict()
	.meta({ id: "PlanLimits" });
export type PlanLimits = z.infer<typeof PlanLimits>;
export type LimitKey = keyof PlanLimits;

/** Which way is better for each limit: fewer seats to buy at least, covering the whole org. */
const LIMIT_DIRECTION: { [K in LimitKey]: (a: PlanLimits[K], b: PlanLimits[K]) => number } = {
	minSeats: (a, b) => Math.sign(b - a),
	coversOrg: (a, b) => Number(a) - Number(b),
};
export const LIMIT_KEYS = Object.keys(LIMIT_DIRECTION) as LimitKey[];

/** 1 when `a` is better than `b` for this limit, -1 when worse, 0 when the same. */
export function compareLimit<K extends LimitKey>(key: K, a: PlanLimits[K], b: PlanLimits[K]): number {
	return LIMIT_DIRECTION[key](a, b);
}

/** The better of the two, per limit: what an org keeps when its plan changes (grandfathering). */
export function mergeBetter(a: PlanLimits, b: PlanLimits): PlanLimits {
	const out = { ...a } as Record<LimitKey, unknown>;
	for (const key of LIMIT_KEYS) if (compareLimit(key, b[key] as never, a[key] as never) > 0) out[key] = b[key];
	return out as PlanLimits;
}

export const sameLimits = (a: PlanLimits, b: PlanLimits): boolean => LIMIT_KEYS.every((k) => compareLimit(k, a[k] as never, b[k] as never) === 0);

/** Each limit that differs between `from` and `to`, and whether `to` is better there. */
export function limitChanges(from: PlanLimits, to: PlanLimits): { key: LimitKey; from: unknown; to: unknown; better: boolean }[] {
	return LIMIT_KEYS.flatMap((key) => {
		const c = compareLimit(key, to[key] as never, from[key] as never);
		return c === 0 ? [] : [{ key, from: from[key], to: to[key], better: c > 0 }];
	});
}

/** The limits of a person's own license (and what a plan row that never had its own is read as). */
export const LICENSE_LIMITS: PlanLimits = { minSeats: 1, coversOrg: false };

/** What a plan costs, as far as these helpers need it. */
export interface PlanPrice {
	name: string;
	/** Cents, per seat, in `currency`. */
	monthlyCents: number;
	yearlyCents: number;
	currency?: string;
}
export interface PlanTermsLike extends PlanPrice {
	limits: PlanLimits;
}

export const isFree = (p: Pick<PlanPrice, "monthlyCents" | "yearlyCents">): boolean => p.monthlyCents === 0 && p.yearlyCents === 0;

/** The plan's price for an interval, in cents. */
export const priceCents = (plan: Pick<PlanPrice, "monthlyCents" | "yearlyCents">, interval: PlanInterval): number => (interval === "year" ? plan.yearlyCents : plan.monthlyCents);

/**
 * A change that applies at once rather than at the end of the paid period: no limit gets worse, and either one gets
 * better or the charge is at least what it was (monthly → yearly of the same plan).
 */
export function isUpgrade(from: PlanTermsLike, fromInterval: PlanInterval, to: PlanTermsLike, toInterval: PlanInterval): boolean {
	const changes = limitChanges(from.limits, to.limits);
	if (changes.some((c) => !c.better)) return false;
	if (changes.length) return true;
	return priceCents(to, toInterval) >= priceCents(from, fromInterval);
}

/** How prices are shown: Stripe Tax adds VAT where it applies, included in the price. */
export const VAT_NOTE = "Prices include VAT where it applies.";

const SYMBOLS: Record<string, string> = { eur: "€", usd: "$", gbp: "£" };

/** "$19.99", "€99.90", "$0": an amount in cents in the plan's currency (US dollars when none is given). */
export function money(cents: number, currency = "usd"): string {
	const symbol = SYMBOLS[currency.toLowerCase()];
	const amount = (cents / 100).toFixed(2);
	if (cents === 0) return `${symbol ?? ""}0${symbol ? "" : ` ${currency.toUpperCase()}`}`;
	return symbol ? `${symbol}${amount}` : `${amount} ${currency.toUpperCase()}`;
}

/** The euro-only form from before plans carried a currency. */
export const euros = (cents: number): string => money(cents, "eur");

/** "License ($19.99/month)", "License ($199.90/year)", "Free (free)". A seat price: Enterprise says "per seat". */
export function planLabel(plan: PlanPrice, interval: PlanInterval = "month"): string {
	if (isFree(plan)) return `${plan.name} (free)`;
	return `${plan.name} (${money(priceCents(plan, interval), plan.currency)}/${interval})`;
}

/** "Per person", "Per seat, at least 10 seats". */
export function seatsText(limits: PlanLimits): string {
	if (limits.coversOrg) return `Every member of the organization, from ${limits.minSeats} seats`;
	return limits.minSeats === 1 ? "One person, any organization" : `From ${limits.minSeats} seats`;
}

/** One limit as people read it, for comparisons. */
export function limitText(key: LimitKey, value: unknown): string {
	if (key === "minSeats") return value === 1 ? "sold per person" : `at least ${value} seats`;
	return value ? "licenses every member of the organization" : "licenses one person";
}

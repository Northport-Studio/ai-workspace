import { z } from "zod";

/**
 * Plans are data (docs/public/features/billing.md): instance admins manage them in Admin → Plans, and the API serves
 * them (`GET /v1/plans`). What is here only works on that data: one flat price per organization, in euros, and the
 * limits a plan sets. A plan limits only how many people can edit (owners, admins and members: `takesSeat` in
 * `roles.ts`) and whether people who only read (viewers) may join. Workspaces, projects, agents, monitors and the
 * runners people bring are never counted.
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
		/** People who can edit; null: no upper limit. */
		editorSeats: z.number().int().min(1).max(1_000_000).nullable(),
		/** Read-only members (viewers) may join, free and unlimited. */
		viewers: z.boolean(),
	})
	.strict()
	.meta({ id: "PlanLimits" });
export type PlanLimits = z.infer<typeof PlanLimits>;
export type LimitKey = keyof PlanLimits;

/** Which way is better for each limit: more seats (null is unlimited), viewers allowed. */
const LIMIT_DIRECTION: { [K in LimitKey]: (a: PlanLimits[K], b: PlanLimits[K]) => number } = {
	editorSeats: (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : Math.sign(a - b)),
	viewers: (a, b) => Number(a) - Number(b),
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

/** True when `editors` people who can edit and `viewers` who only read fit these limits. */
export const limitsFit = (limits: PlanLimits, editors: number, viewers = 0): boolean => (limits.editorSeats === null || editors <= limits.editorSeats) && (limits.viewers || viewers === 0);

/** What a plan costs, as far as these helpers need it. */
export interface PlanPrice {
	name: string;
	/** Euro cents. */
	monthlyCents: number;
	yearlyCents: number;
}
export interface PlanTermsLike extends PlanPrice {
	limits: PlanLimits;
}

export const isFree = (p: Pick<PlanPrice, "monthlyCents" | "yearlyCents">): boolean => p.monthlyCents === 0 && p.yearlyCents === 0;

/** The plan's price for an interval, in cents. */
export const priceCents = (plan: Pick<PlanPrice, "monthlyCents" | "yearlyCents">, interval: PlanInterval): number => (interval === "year" ? plan.yearlyCents : plan.monthlyCents);

/**
 * A change that applies at once (with proration) rather than at the end of the paid period: no limit gets worse,
 * and either one gets better or the charge is at least what it was (Team 5 monthly → Team 5 yearly).
 * Anything else is a downgrade: the org keeps what it paid for until the period ends.
 */
export function isUpgrade(from: PlanTermsLike, fromInterval: PlanInterval, to: PlanTermsLike, toInterval: PlanInterval): boolean {
	const changes = limitChanges(from.limits, to.limits);
	if (changes.some((c) => !c.better)) return false;
	if (changes.length) return true;
	return priceCents(to, toInterval) >= priceCents(from, fromInterval);
}

/** The cheapest plan (in the order given, on a tie) whose limits have room for `editors` and `viewers`; null when none does. */
export function smallestPlanFor<T extends PlanTermsLike>(plans: readonly T[], editors: number, viewers = 0): T | null {
	let best: T | null = null;
	for (const p of plans) if (limitsFit(p.limits, editors, viewers) && (!best || p.monthlyCents < best.monthlyCents)) best = p;
	return best;
}

/** How prices are shown: Stripe Tax adds VAT where it applies, included in the price. */
export const VAT_NOTE = "Prices include VAT where it applies.";

/** "€9.99", "€99.90", "€0". */
export function euros(cents: number): string {
	return cents === 0 ? "€0" : `€${(cents / 100).toFixed(2)}`;
}

/** "Team 2 (€9.99/month)", "Team 2 (€99.90/year)", "Solo (free)". */
export function planLabel(plan: PlanPrice, interval: PlanInterval = "month"): string {
	if (isFree(plan)) return `${plan.name} (free)`;
	return `${plan.name} (${euros(priceCents(plan, interval))}/${interval})`;
}

/** "Up to 5 people", "1 person", "Any number of people". */
export function seatsText(limits: PlanLimits): string {
	if (limits.editorSeats === null) return "Any number of people";
	return limits.editorSeats === 1 ? "1 person" : `Up to ${limits.editorSeats} people`;
}

/** "Free viewers" or "No viewers". */
export const viewersText = (limits: PlanLimits): string => (limits.viewers ? "Viewers free and unlimited" : "No viewers");

/** One limit as people read it, for comparisons: "5 people who can edit", "viewers allowed". */
export function limitText(key: LimitKey, value: unknown): string {
	if (key === "editorSeats") return value === null ? "any number of people who can edit" : value === 1 ? "1 person who can edit" : `${value} people who can edit`;
	return value ? "viewers allowed" : "no viewers";
}

import { z } from "zod";

/**
 * The plans: one flat price per organization, in euros, every feature on every plan. A plan only sets how many
 * people can edit (owners, admins and members: `takesSeat` in `roles.ts`); viewers are free and unlimited on every
 * plan. The Stripe price of each plan and interval comes from config (`STRIPE_PRICE_*`), never from here, and a
 * subscription keeps the price it was bought at until its owner changes plan (docs/public/features/billing.md).
 */
export const PlanId = z.enum(["free", "team5", "team10", "business"]);
export type PlanId = z.infer<typeof PlanId>;

export const PlanInterval = z.enum(["month", "year"]);
export type PlanInterval = z.infer<typeof PlanInterval>;

export interface Plan {
	id: PlanId;
	name: string;
	/** People who can edit; null: no upper limit. */
	seats: number | null;
	/** Euro cents. Yearly is ten times monthly: two months free. */
	monthlyCents: number;
	yearlyCents: number;
	/** Who it is for, in a few words. */
	summary: string;
}

const yearly = (monthly: number) => monthly * 10;

/** In order, smallest first. Solo (`free`) is free forever. */
export const PLANS: readonly Plan[] = [
	{ id: "free", name: "Solo", seats: 1, monthlyCents: 0, yearlyCents: 0, summary: "One person. Every feature, on your own hardware." },
	{ id: "team5", name: "Team 5", seats: 5, monthlyCents: 999, yearlyCents: yearly(999), summary: "Up to 5 people working together in shared workspaces." },
	{ id: "team10", name: "Team 10", seats: 10, monthlyCents: 2499, yearlyCents: yearly(2499), summary: "Up to 10 people." },
	{ id: "business", name: "Business", seats: null, monthlyCents: 4999, yearlyCents: yearly(4999), summary: "11 people and more, with no upper limit." },
];

/** The plans you pay for: what checkout and Stripe prices exist for. */
export const PAID_PLANS = PLANS.filter((p) => p.monthlyCents > 0);
export const PaidPlanId = z.enum(["team5", "team10", "business"]);
export type PaidPlanId = z.infer<typeof PaidPlanId>;

/** How prices are shown: Stripe Tax adds VAT where it applies, included in the price. */
export const VAT_NOTE = "Prices include VAT where it applies.";

/** A plan by id; anything unknown (an old value) reads as Solo. */
export function planById(id: string | null | undefined): Plan {
	return PLANS.find((p) => p.id === id) ?? PLANS[0]!;
}

/** True when `editors` people fit the plan. */
export const planFits = (plan: Plan | PlanId, editors: number): boolean => {
	const p = typeof plan === "string" ? planById(plan) : plan;
	return p.seats === null || editors <= p.seats;
};

/** The smallest plan that has room for `editors` people who can edit. */
export function smallestPlanFor(editors: number): Plan {
	return PLANS.find((p) => planFits(p, editors)) ?? PLANS.at(-1)!;
}

/** "€9.99", "€99.90", "€0". */
export function euros(cents: number): string {
	return cents === 0 ? "€0" : `€${(cents / 100).toFixed(2)}`;
}

/** The plan's price for an interval, in cents. */
export const priceCents = (plan: Plan, interval: PlanInterval): number => (interval === "year" ? plan.yearlyCents : plan.monthlyCents);

/** "Team 5 (€9.99/month)", "Team 5 (€99.90/year)", "Solo (free)". */
export function planLabel(plan: Plan | PlanId, interval: PlanInterval = "month"): string {
	const p = typeof plan === "string" ? planById(plan) : plan;
	if (p.monthlyCents === 0) return `${p.name} (free)`;
	return `${p.name} (${euros(priceCents(p, interval))}/${interval})`;
}

/** "Up to 5 people", "1 person", "11 and more". */
export function seatsText(plan: Plan): string {
	if (plan.seats === null) return "11 people and more";
	return plan.seats === 1 ? "1 person" : `Up to ${plan.seats} people`;
}

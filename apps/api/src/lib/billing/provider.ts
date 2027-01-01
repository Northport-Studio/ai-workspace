/**
 * Who takes payments (plan O, O26). This server has none (`BILLING_PROVIDER=none`, Q31): plans are shown, every
 * write answers 404 and backup answers 402 `billing_disabled` (DM33). No provider secret is made or read here; a
 * provider added later brings its own, sealed like any other.
 */
import type { Invoice, PlanId, Pricing } from "@yard/shared/contract";
import type { Env } from "../../env.ts";

export interface BillingProvider {
	name: string;
	configured: boolean;
	/** The checkout page for a plan; null when there is none. */
	checkout(orgId: string, plan: PlanId, interval: "month" | "year"): Promise<string | null>;
	portal(orgId: string): Promise<string | null>;
	invoices(orgId: string): Promise<Invoice[]>;
}

const none: BillingProvider = {
	name: "none",
	configured: false,
	checkout: async () => null,
	portal: async () => null,
	invoices: async () => [],
};

export function billingProvider(env: Pick<Env, "BILLING_PROVIDER">): BillingProvider {
	switch (env.BILLING_PROVIDER) {
		default:
			return none;
	}
}

/** The price list (public). Euro cents. */
export const PRICING: Pricing = {
	plans: [
		{ id: "beta", name: "Beta", monthlyCents: null, yearlyCents: null, runMinutes: null, seats: null, features: ["Everything while Yard is in beta", "Your own machines"] },
		{ id: "solo", name: "Solo", monthlyCents: 1200, yearlyCents: 1000, runMinutes: 1000, seats: 1, features: ["One person", "1,000 remote run minutes"] },
		{ id: "studio", name: "Studio", monthlyCents: 4900, yearlyCents: 4100, runMinutes: 5000, seats: 10, features: ["Up to 10 people", "5,000 remote run minutes", "Yard Cloud backup add-on"] },
		{ id: "agency", name: "Agency", monthlyCents: 14900, yearlyCents: 12400, runMinutes: 20000, seats: null, features: ["Unlimited people", "20,000 remote run minutes", "Priority support"] },
	],
	backup: { centsPer100Gb: 400, retentionDays: 30 },
};

export const includedMinutes = (plan: PlanId): number | null => PRICING.plans.find((p) => p.id === plan)?.runMinutes ?? null;

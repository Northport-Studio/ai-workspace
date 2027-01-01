import { z } from "zod";

/** Plans (plan O, O26). `beta` is what every org has until a billing provider is set up. */
export const PlanId = z.enum(["beta", "solo", "studio", "agency"]).meta({ id: "PlanId" });
export type PlanId = z.infer<typeof PlanId>;

export const BillingInterval = z.enum(["month", "year"]).meta({ id: "BillingInterval" });
export type BillingInterval = z.infer<typeof BillingInterval>;

export const PricingPlan = z
	.object({
		id: PlanId,
		name: z.string(),
		/** Euro cents per month, billed monthly; null: free. */
		monthlyCents: z.number().int().nullable(),
		/** Euro cents per month, billed yearly. */
		yearlyCents: z.number().int().nullable(),
		/** Remote-run minutes included each month; null: none counted. */
		runMinutes: z.number().int().nullable(),
		seats: z.number().int().nullable(),
		features: z.array(z.string()),
	})
	.meta({ id: "PricingPlan" });
export type PricingPlan = z.infer<typeof PricingPlan>;

export const Pricing = z
	.object({
		plans: z.array(PricingPlan),
		/** Yard Cloud backup: euro cents per 100 GB per month, and how long copies are kept. */
		backup: z.object({ centsPer100Gb: z.number().int(), retentionDays: z.number().int() }),
	})
	.meta({ id: "Pricing" });
export type Pricing = z.infer<typeof Pricing>;

export const RunMinutes = z
	.object({
		/** `YYYY-MM`. */
		period: z.string(),
		minutes: z.number().int(),
		boxMinutes: z.number().int(),
		/** What the plan includes; null: not metered. */
		included: z.number().int().nullable(),
	})
	.meta({ id: "RunMinutes" });
export type RunMinutes = z.infer<typeof RunMinutes>;

export const RunMinutesHistory = z.object({ periods: z.array(RunMinutes) }).meta({ id: "RunMinutesHistory" });
export type RunMinutesHistory = z.infer<typeof RunMinutesHistory>;

export const BackupState = z
	.object({ status: z.enum(["off", "active", "canceled"]), sizeGb: z.number().int(), retentionDays: z.number().int() })
	.meta({ id: "BackupState" });
export type BackupState = z.infer<typeof BackupState>;

export const Invoice = z
	.object({ id: z.string(), date: z.string(), amountCents: z.number().int(), status: z.string(), url: z.string().nullable() })
	.meta({ id: "Invoice" });
export type Invoice = z.infer<typeof Invoice>;

export const OrgBilling = z
	.object({
		/** False: the server has no billing provider. Plans show, every action is off. */
		configured: z.boolean(),
		/** The provider's name (`none` when not configured). */
		provider: z.string(),
		plan: PlanId,
		interval: BillingInterval,
		status: z.enum(["active", "trialing", "past_due", "canceled"]),
		trialEndsAt: z.string().nullable(),
		usage: RunMinutes,
		backup: BackupState,
		invoices: z.array(Invoice),
	})
	.meta({ id: "OrgBilling" });
export type OrgBilling = z.infer<typeof OrgBilling>;

export const BillingCheckoutBody = z.object({ plan: PlanId, interval: BillingInterval }).meta({ id: "BillingCheckoutBody" });
export type BillingCheckoutBody = z.infer<typeof BillingCheckoutBody>;

/** Where to send the person: the provider's checkout or customer portal. */
export const BillingRedirect = z.object({ url: z.string() }).meta({ id: "BillingRedirect" });
export type BillingRedirect = z.infer<typeof BillingRedirect>;

export const PutBackupBody = z
	.object({ on: z.boolean(), sizeGb: z.number().int().min(100).max(10_000).multipleOf(100).optional() })
	.meta({ id: "PutBackupBody" });
export type PutBackupBody = z.infer<typeof PutBackupBody>;

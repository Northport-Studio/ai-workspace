import { z } from "zod";
import { PlanId, PlanInterval, PlanLimits } from "../plans.ts";

/** What a version of a plan costs and allows: the terms an org bought. */
export const PlanTerms = z
	.object({
		id: PlanId,
		name: z.string(),
		summary: z.string(),
		/** The plan's version (1, 2, …): a change of price or limits makes a new one. */
		version: z.number().int(),
		/** Cents per seat, in `currency`. */
		monthlyCents: z.number().int(),
		yearlyCents: z.number().int(),
		currency: z.string(),
		limits: PlanLimits,
	})
	.meta({ id: "PlanTerms" });
export type PlanTerms = z.infer<typeof PlanTerms>;

/** A plan people can choose, at its current version (`GET /v1/plans`). */
export const Plan = PlanTerms.extend({
	/** Every new org starts on it, and an ended subscription falls back to it. */
	isDefault: z.boolean(),
	/** Stripe prices are set for the interval: it can be bought once payments are set up. */
	buyable: z.object({ month: z.boolean(), year: z.boolean() }),
	/** When the plan or its prices or limits last changed. */
	updatedAt: z.string(),
}).meta({ id: "Plan" });
export type Plan = z.infer<typeof Plan>;

export const PlanList = z
	.object({
		/** Public plans that take new subscribers, in order. */
		plans: z.array(Plan),
		/** The newest change to any of them. */
		updatedAt: z.string().nullable(),
	})
	.meta({ id: "PlanList" });
export type PlanList = z.infer<typeof PlanList>;

/* -------------------------------------------------------------------------------------------------------------
 * Admin → Plans
 * ----------------------------------------------------------------------------------------------------------- */

const StripePriceId = z
	.string()
	.trim()
	.regex(/^price_\w+$/, "A Stripe price id starts with price_")
	.nullable();

export const AdminPlanVersion = z
	.object({
		id: z.string(),
		version: z.number().int(),
		monthlyCents: z.number().int(),
		yearlyCents: z.number().int(),
		currency: z.string(),
		limits: PlanLimits,
		stripePriceMonth: z.string().nullable(),
		stripePriceYear: z.string().nullable(),
		/** Prices are set for every paid interval: people can buy it once Stripe is configured. */
		buyable: z.boolean(),
		/** Orgs on this version, and how many of them pay through Stripe now. */
		orgs: z.number().int(),
		subscribers: z.number().int(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "AdminPlanVersion" });
export type AdminPlanVersion = z.infer<typeof AdminPlanVersion>;

export const AdminPlan = z
	.object({
		id: PlanId,
		name: z.string(),
		summary: z.string(),
		sortOrder: z.number().int(),
		public: z.boolean(),
		isDefault: z.boolean(),
		archivedAt: z.string().nullable(),
		stripeProductId: z.string().nullable(),
		updatedAt: z.string(),
		/** Newest first; the first is the current version. */
		versions: z.array(AdminPlanVersion),
		/** Orgs on any version of it, and how many of them are on an older one. */
		orgs: z.number().int(),
		grandfathered: z.number().int(),
	})
	.meta({ id: "AdminPlan" });
export type AdminPlan = z.infer<typeof AdminPlan>;

export const AdminPlans = z
	.object({
		plans: z.array(AdminPlan),
		/** A Stripe key is set: pasted price ids are checked, and paid plans can be bought. */
		paymentsReady: z.boolean(),
		/** Where the admin creates prices: the Stripe dashboard. */
		stripeDashboardUrl: z.string(),
	})
	.meta({ id: "AdminPlans" });

const VersionFields = {
	monthlyCents: z.number().int().min(0).max(100_000_00),
	yearlyCents: z.number().int().min(0).max(1_000_000_00),
	limits: PlanLimits,
	stripePriceMonth: StripePriceId.optional(),
	stripePriceYear: StripePriceId.optional(),
};

export const CreateAdminPlanBody = z
	.object({
		id: PlanId,
		name: z.string().trim().min(1).max(60),
		summary: z.string().trim().max(200).default(""),
		public: z.boolean().default(true),
		stripeProductId: z.string().trim().max(100).nullable().optional(),
		...VersionFields,
	})
	.meta({ id: "CreateAdminPlanBody" });

export const UpdateAdminPlanBody = z
	.object({
		name: z.string().trim().min(1).max(60).optional(),
		summary: z.string().trim().max(200).optional(),
		public: z.boolean().optional(),
		/** Makes this the default plan (the one before stops being it). */
		isDefault: z.literal(true).optional(),
		archived: z.boolean().optional(),
		stripeProductId: z.string().trim().max(100).nullable().optional(),
	})
	.meta({ id: "UpdateAdminPlanBody" });

export const ReorderAdminPlansBody = z.object({ ids: z.array(PlanId).min(1).max(200) }).meta({ id: "ReorderAdminPlansBody" });

/** A new version: new prices or limits, with the Stripe prices for them. */
export const CreatePlanVersionBody = z.object(VersionFields).meta({ id: "CreatePlanVersionBody" });

/** Fill in or correct the Stripe price ids of a version nobody pays through yet. */
export const UpdatePlanVersionStripeBody = z.object({ stripePriceMonth: StripePriceId.optional(), stripePriceYear: StripePriceId.optional() }).meta({ id: "UpdatePlanVersionStripeBody" });

/** What saving a new version would do to the orgs on the plan, before it is saved. */
export const PlanVersionPreview = z
	.object({
		/** Orgs on an older version of the plan. */
		orgs: z.number().int(),
		/** Of those, the ones that pay: they keep their price. */
		keepPrice: z.number().int(),
		/** What gets better at once, and for how many orgs ("2 more people who can edit"). */
		gains: z.array(z.object({ text: z.string(), orgs: z.number().int() })),
		/** Orgs that keep a limit better than the new version's: they become grandfathered. */
		grandfathered: z.number().int(),
		/** "312 orgs keep their price; 40 gain 2 more people who can edit; nobody loses anything." */
		summary: z.string(),
	})
	.meta({ id: "PlanVersionPreview" });
export type PlanVersionPreview = z.infer<typeof PlanVersionPreview>;

/** What Stripe says about one pasted price id. */
export const StripePriceCheck = z
	.object({ interval: PlanInterval, priceId: z.string(), ok: z.boolean(), problem: z.string().nullable() })
	.meta({ id: "StripePriceCheck" });
export type StripePriceCheck = z.infer<typeof StripePriceCheck>;

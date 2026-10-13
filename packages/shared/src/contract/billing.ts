import { z } from "zod";
import { PlanId, PlanInterval, PlanLimits } from "../plans.ts";
import { OrgRole } from "../roles.ts";
import { Plan, PlanTerms } from "./plans.ts";

const Person = z.object({ userId: z.string(), name: z.string(), role: OrgRole });

/** An organization's plan and seats, for Settings → Billing and the over-seats banner. Any member may read it. */
export const Billing = z
	.object({
		/** False when the instance does not bill (`BILLING=0`): nothing is limited then. */
		enabled: z.boolean(),
		/** Paid plans can be bought here: Stripe is set up. False: limits still apply, and the buy button says payments are not set up yet. */
		paymentsReady: z.boolean(),
		plan: PlanId,
		interval: PlanInterval.nullable(),
		/** The version of the plan the org bought: its price and limits. */
		terms: PlanTerms,
		/** What is enforced: the terms' limits, raised wherever a later version of the plan is better. */
		limits: PlanLimits,
		/** On earlier terms of its plan than the current ones: it keeps its price and the better of the limits. */
		grandfathered: z.boolean(),
		/** The plan's current terms, when the org is on earlier ones. */
		currentTerms: PlanTerms.nullable(),
		/** A change scheduled for the end of the paid period (a downgrade), which the owner can cancel. */
		pending: z.object({ plan: PlanId, name: z.string(), interval: PlanInterval.nullable(), at: z.string() }).nullable(),
		/** The plans to choose from: public, taking new subscribers, at their current terms. */
		plans: z.array(Plan),
		/** `none`: never subscribed. `past_due`: full access while Stripe retries. `ended`: the subscription is over. */
		status: z.enum(["none", "active", "past_due", "ended"]),
		/** People who can edit (owners, admins and members) and how many the plan includes (null: no limit). */
		seats: z.object({ used: z.number().int(), included: z.number().int().nullable() }),
		editors: z.array(Person),
		/** Read-only members: free and never counted where the plan allows viewers; any here put a plan without them over it. */
		viewers: z.array(Person),
		pendingInvites: z.number().int(),
		/** More editors than the limits allow, or viewers on a plan without them: everyone but `keeper` is read-only until a plan fits. */
		overSeats: z.boolean(),
		/** Who keeps full access while the org is over seats: its oldest owner. */
		keeper: z.object({ userId: z.string(), name: z.string() }).nullable(),
		/** The caller is read-only because of seats (not because they are a viewer). */
		readOnly: z.boolean(),
		/** The smallest plan for the editors and viewers there are now. */
		fits: PlanId.nullable(),
		/** The smallest plan with room for one more editor, when this one is full; null while there is room. */
		upgradeTo: PlanId.nullable(),
		/** The next charge, from Stripe. */
		renewsAt: z.string().nullable(),
		nextChargeCents: z.number().int().nullable(),
		/** Owners change the plan and open the customer portal; everyone else reads. */
		canManage: z.boolean(),
		/** There is a Stripe customer to open the portal for (invoices, payment method). */
		hasCustomer: z.boolean(),
	})
	.meta({ id: "Billing" });
export type Billing = z.infer<typeof Billing>;

export const BillingCheckoutBody = z.object({ plan: PlanId, interval: PlanInterval.default("month") }).meta({ id: "BillingCheckoutBody" });

/** Stripe's hosted page to open: checkout or the customer portal. */
export const BillingRedirect = z.object({ url: z.string() }).meta({ id: "BillingRedirect" });

export const BillingPlanBody = z.object({ plan: PlanId, interval: PlanInterval.default("month") }).meta({ id: "BillingPlanBody" });

import { z } from "zod";
import { PlanId, PlanInterval } from "../plans.ts";
import { OrgRole } from "../roles.ts";
import { Plan, PlanTerms } from "./plans.ts";

/**
 * How a person holds a license where they are looking: their own, one an organization pays for, or Enterprise
 * (which covers them in that organization only). Null: none.
 */
export const LicenseVia = z.enum(["own", "org", "enterprise"]);
export type LicenseVia = z.infer<typeof LicenseVia>;

/** One license of a person: who pays for it and until when. */
export const License = z
	.object({
		id: z.string(),
		userId: z.string(),
		name: z.string(),
		/** `self`: the holder pays; `org`: an organization does. */
		paidBy: z.enum(["self", "org"]),
		orgName: z.string().nullable(),
		plan: PlanId,
		interval: PlanInterval.nullable(),
		status: z.enum(["active", "past_due", "ended"]),
		renewsAt: z.string().nullable(),
		/** Ends at the end of the paid period. */
		cancelAtPeriodEnd: z.boolean(),
		/** Holds only until then: carried over from an organization's old seat plan, or a free license with an end date. */
		expiresAt: z.string().nullable(),
		/** Given for free by an instance admin: not billed, and only an admin takes it back. */
		free: z.boolean(),
	})
	.meta({ id: "License" });
export type License = z.infer<typeof License>;

const Person = z.object({
	userId: z.string(),
	name: z.string(),
	role: OrgRole,
	/** May edit here: owners (always), and anyone holding a license that counts in this organization. */
	licensed: z.boolean(),
	via: LicenseVia.nullable(),
	/** The license was given for free by an instance admin: nothing is billed for it. */
	free: z.boolean(),
});

/**
 * An organization's licensing, for Settings → Billing: its Enterprise subscription, the licenses it pays for, and
 * which of its people can edit. Any member may read it; owners manage it.
 */
export const Billing = z
	.object({
		/** False when the instance does not bill (`BILLING=0`): nothing is limited then. */
		enabled: z.boolean(),
		/** Licenses can be bought here: Stripe is set up. False: limits still apply, and the buy button says payments are not set up yet. */
		paymentsReady: z.boolean(),
		/** The plans to choose from: public, taking new subscribers, at their current terms (per seat). */
		plans: z.array(Plan),
		/** The organization's Enterprise subscription; null while it has none. */
		enterprise: z
			.object({
				plan: PlanId,
				terms: PlanTerms,
				interval: PlanInterval.nullable(),
				status: z.enum(["active", "past_due"]),
				/** Seats billed: its members who can edit, and at least the plan's minimum. */
				seats: z.number().int(),
				minSeats: z.number().int(),
				renewsAt: z.string().nullable(),
				nextChargeCents: z.number().int().nullable(),
				/** On earlier terms of its plan than the current ones: keeps its price. */
				grandfathered: z.boolean(),
				currentTerms: PlanTerms.nullable(),
				/** Cancelled: it ends then, and the organization falls back to the free plan. */
				endsAt: z.string().nullable(),
			})
			.nullable(),
		/** Members who can edit, with whether they hold a license that counts here. */
		people: z.array(Person),
		/** The licenses this organization pays for (each one belongs to its holder, in any organization). */
		licenses: z.array(License),
		/** Still on an organization seat plan from before licenses: honoured until it renews, then licenses or Enterprise. */
		legacy: z.object({ plan: z.string(), renewsAt: z.string().nullable() }).nullable(),
		/** The caller: may they edit here, and why. */
		caller: z.object({ licensed: z.boolean(), via: LicenseVia.nullable(), free: z.boolean(), readOnly: z.boolean() }),
		pendingInvites: z.number().int(),
		/** Owners buy licenses and manage Enterprise; everyone else reads. */
		canManage: z.boolean(),
		/** There is a Stripe customer to open the portal for (invoices, payment method). */
		hasCustomer: z.boolean(),
	})
	.meta({ id: "Billing" });
export type Billing = z.infer<typeof Billing>;

/** The caller's own licenses: Settings → Account → License. */
export const MyLicense = z
	.object({
		enabled: z.boolean(),
		paymentsReady: z.boolean(),
		/** The license plan people can buy for themselves, at its current terms; null when there is none to choose. */
		plan: Plan.nullable(),
		licenses: z.array(License),
		/** Holds a license now (paid by themselves or by an organization). */
		licensed: z.boolean(),
		/** There is a Stripe customer to open the portal for. */
		hasCustomer: z.boolean(),
	})
	.meta({ id: "MyLicense" });
export type MyLicense = z.infer<typeof MyLicense>;

export const BillingCheckoutBody = z.object({ interval: PlanInterval.default("month") }).meta({ id: "BillingCheckoutBody" });

/** An organization pays for a member's license. */
export const BillingLicenseBody = z.object({ userId: z.string(), interval: PlanInterval.default("month") }).meta({ id: "BillingLicenseBody" });

/** Stripe's hosted page to open: checkout or the customer portal. */
export const BillingRedirect = z.object({ url: z.string() }).meta({ id: "BillingRedirect" });

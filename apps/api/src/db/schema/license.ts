import { boolean, index, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { planVersion } from "./billing.ts";
import { org } from "./org.ts";

/**
 * A person's license (docs/public/features/billing.md): lets them edit in any organization where their role allows
 * it, and use hosted domains. The holder pays for it, or an organization does (`paidByOrgId`), and it stays the
 * holder's whichever organization that is. One Stripe subscription each, so cancelling one never touches another;
 * `expiresAt` is set on a license that came from an organization's old seat plan and is honoured until it renews.
 * A `free` license was given by an instance admin (`createdBy`): no Stripe, nobody pays, it holds until an admin takes
 * it back or its `expiresAt`.
 */
export const license = pgTable(
	"license",
	{
		id: id("lic"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The organization that pays for it; null: the holder does. */
		paidByOrgId: text("paid_by_org_id").references(() => org.id, { onDelete: "cascade" }),
		planVersionId: text("plan_version_id").references(() => planVersion.id, { onDelete: "set null" }),
		interval: text("interval", { enum: ["month", "year"] }),
		/** `active` and `past_due` hold the license (full access while Stripe retries); `ended` does not. */
		status: text("status", { enum: ["active", "past_due", "ended"] }).notNull().default("active"),
		stripeCustomerId: text("stripe_customer_id"),
		stripeSubscriptionId: text("stripe_subscription_id").unique(),
		/** The next charge, from Stripe. */
		renewsAt: ts("renews_at"),
		/** Ends at the end of the paid period (the payer cancelled). */
		cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
		/** Holds only until then: a license carried over from an organization's old seat plan. */
		expiresAt: ts("expires_at"),
		/** Given for free by an instance admin (Admin → People): not billed, only an admin ends it. */
		free: boolean("free").notNull().default(false),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: ts("updated_at").notNull().defaultNow(),
	},
	(t) => [index("license_user_idx").on(t.userId), index("license_org_idx").on(t.paidByOrgId)],
);

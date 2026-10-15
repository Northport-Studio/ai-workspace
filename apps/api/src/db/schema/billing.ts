import type { PlanLimits } from "@yard/shared";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";

/**
 * A plan people subscribe to (docs/public/features/billing.md). Instance admins manage plans in Admin → Plans; what
 * a plan costs and allows lives in its versions, so this row only names and orders it.
 */
export const plan = pgTable(
	"plan",
	{
		/** A stable slug (`free`, `team5`): what `org.plan` and the API's bodies name. */
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		/** Who it is for, in a few words. */
		summary: text("summary").notNull().default(""),
		sortOrder: integer("sort_order").notNull().default(0),
		/** Shown on the pricing page and in Settings → Billing. A hidden plan still serves the orgs on it. */
		public: boolean("public").notNull().default(true),
		/** The plan every new org and every ended subscription falls back to: exactly one, and free. */
		isDefault: boolean("is_default").notNull().default(false),
		/** No new subscribers; orgs on it keep it. */
		archivedAt: ts("archived_at"),
		/** The Stripe product, pasted by the admin for reference. Yard never creates products or prices. */
		stripeProductId: text("stripe_product_id"),
		createdAt: createdAt(),
		/** Any change to the plan or a new version of it. */
		updatedAt: ts("updated_at").notNull().defaultNow(),
	},
	(t) => [uniqueIndex("plan_one_default_idx").on(t.isDefault).where(sql`${t.isDefault}`)],
);

/**
 * What a plan costs and allows, append-only: a change of price or limits is a new version, and orgs that bought an
 * older one keep it (grandfathered) until they choose otherwise. A plan's current version is its newest.
 */
export const planVersion = pgTable(
	"plan_version",
	{
		id: id("plv"),
		planId: text("plan_id")
			.notNull()
			.references(() => plan.id, { onDelete: "cascade" }),
		version: integer("version").notNull(),
		/** Cents per seat, in `currency`. */
		monthlyCents: integer("monthly_cents").notNull(),
		yearlyCents: integer("yearly_cents").notNull(),
		currency: text("currency").notNull().default("usd"),
		limits: jsonb("limits").$type<PlanLimits>().notNull(),
		/** Stripe price ids the admin pasted: null on a free plan, or while payments for it are not set up. */
		stripePriceMonth: text("stripe_price_month"),
		stripePriceYear: text("stripe_price_year"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("plan_version_plan_version_idx").on(t.planId, t.version), index("plan_version_month_idx").on(t.stripePriceMonth), index("plan_version_year_idx").on(t.stripePriceYear)],
);

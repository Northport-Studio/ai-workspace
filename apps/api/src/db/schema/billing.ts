import { boolean, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { ts, updatedAt } from "./_columns.ts";
import { org } from "./org.ts";
import { storageBucket } from "./storage.ts";

/**
 * An org's plan (plan O, O26). Every org has one (`o-org-plan` backfills `beta`). The provider columns are only set
 * when the server has a billing provider (`BILLING_PROVIDER`); with none, the plan is all there is.
 */
export const orgPlan = pgTable("org_plan", {
	orgId: text("org_id")
		.primaryKey()
		.references(() => org.id, { onDelete: "cascade" }),
	plan: text("plan", { enum: ["beta", "solo", "studio", "agency"] }).notNull().default("beta"),
	interval: text("interval", { enum: ["month", "year"] }).notNull().default("month"),
	status: text("status", { enum: ["active", "trialing", "past_due", "canceled"] }).notNull().default("active"),
	trialEndsAt: ts("trial_ends_at"),
	providerCustomer: text("provider_customer"),
	providerSubscription: text("provider_subscription"),
	updatedAt: updatedAt(),
});

/** Remote-run minutes an org used in a month (`period` is `YYYY-MM`); `boxMinutes` is the part that ran on a box. */
export const runMinuteUsage = pgTable(
	"run_minute_usage",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		period: text("period").notNull(),
		minutes: integer("minutes").notNull().default(0),
		boxMinutes: integer("box_minutes").notNull().default(0),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.period] })],
);

/** One row per metered run: a run is counted once however often its end is reported. */
export const runMinuteCharge = pgTable("run_minute_charge", {
	runId: text("run_id").primaryKey(),
	orgId: text("org_id")
		.notNull()
		.references(() => org.id, { onDelete: "cascade" }),
	period: text("period").notNull(),
	minutes: integer("minutes").notNull(),
	onBox: boolean("on_box").notNull().default(false),
	chargedAt: ts("charged_at").notNull().defaultNow(),
});

/** Yard Cloud backup (DM33): a copy of each project from one primary, kept 30 days, in `bucket_id`. */
export const backupSubscription = pgTable("backup_subscription", {
	orgId: text("org_id")
		.primaryKey()
		.references(() => org.id, { onDelete: "cascade" }),
	sizeGb: integer("size_gb").notNull().default(100),
	retentionDays: integer("retention_days").notNull().default(30),
	status: text("status", { enum: ["off", "active", "canceled"] }).notNull().default("off"),
	bucketId: text("bucket_id").references(() => storageBucket.id, { onDelete: "set null" }),
	updatedAt: updatedAt(),
});

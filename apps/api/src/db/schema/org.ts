import type { PlanLimits } from "@yard/shared";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { planVersion } from "./billing.ts";

export const org = pgTable("org", {
	id: id("org"),
	slug: text("slug").notNull().unique(),
	name: text("name").notNull(),
	/** The plan's id (`plan.id`, managed in Admin → Plans). Set by checkout and the Stripe webhook. */
	plan: text("plan").notNull().default("free"),
	/** The version of the plan the org bought; null only on a row made before it got one (the default plan's current). */
	planVersionId: text("plan_version_id").references(() => planVersion.id, { onDelete: "set null" }),
	/** What is enforced: the limits of the version bought, raised wherever a later version of the plan is better. */
	limits: jsonb("limits").$type<PlanLimits>(),
	/** On an older version of its plan than the current one (kept for listing; `planVersionId` decides). */
	grandfathered: boolean("grandfathered").notNull().default(false),
	/** A change scheduled for the end of the paid period (a downgrade): the version, interval and when it applies. */
	pendingPlanVersionId: text("pending_plan_version_id").references(() => planVersion.id, { onDelete: "set null" }),
	pendingPlanInterval: text("pending_plan_interval", { enum: ["month", "year"] }),
	pendingAt: ts("pending_at"),
	/** The Stripe subscription schedule that carries the pending change, released when it is cancelled. */
	stripeScheduleId: text("stripe_schedule_id"),
	planInterval: text("plan_interval", { enum: ["month", "year"] }),
	/** `none`: never subscribed; `past_due` keeps full access while Stripe retries; `ended`: the subscription is over. */
	billingStatus: text("billing_status", { enum: ["none", "active", "past_due", "ended"] }).notNull().default("none"),
	stripeCustomerId: text("stripe_customer_id").unique(),
	stripeSubscriptionId: text("stripe_subscription_id"),
	/** When the subscription renews (the next charge), from Stripe. */
	planRenewsAt: ts("plan_renews_at"),
	/** Seats billed on an Enterprise subscription: its members who can edit, at least the plan's minimum. Null: none. */
	licenseSeats: integer("license_seats"),
	/** The over-seats email went out to the owner (once, when billing went live or the plan ended). */
	overSeatsNotifiedAt: ts("over_seats_notified_at"),
	/** Days deleted containers and archived workspaces stay in the bucket. 0 = forever. */
	retentionDays: integer("retention_days").notNull().default(90),
	defaultAgent: text("default_agent"),
	defaultModel: text("default_model"),
	defaultEffort: text("default_effort"),
	/** Optional git remote that receives every workspace history commit. */
	/** Replaced by the per-workspace setting; kept only so old values could be copied over. */
	historyRemote: text("history_remote"),
	/** Email domains allowed to join; empty means any. */
	allowedEmailDomains: jsonb("allowed_email_domains").$type<string[]>().notNull().default([]),
	/** Agents may send feedback about their environment to Yard themselves (`yard feedback` in a box). Off: they offer a card. */
	agentFeedback: boolean("agent_feedback").notNull().default(false),
	/** Free names on the public edge read `<app>-<repo>-<org>` instead of `<app>-<random id>` (docs/hosting.md). */
	publicReadableNames: boolean("public_readable_names").notNull().default(false),
	/** Docs may be shared with a view-only link anyone can open without signing in (`doc_share`). */
	allowPublicDocLinks: boolean("allow_public_doc_links").notNull().default(true),
	/** An instance admin suspended every public name of this org on the edge. */
	publicSuspendedAt: ts("public_suspended_at"),
	publicSuspendedReason: text("public_suspended_reason"),
	createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
	createdAt: createdAt(),
});

export const orgMember = pgTable(
	"org_member",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** `viewer` reads everything and writes nothing; it takes no seat (docs/public/features/billing.md). */
		role: text("role", { enum: ["owner", "admin", "member", "viewer"] }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.orgId, t.userId] }), index("org_member_user_idx").on(t.userId)],
);

export const orgInvite = pgTable(
	"org_invite",
	{
		id: id("inv"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		/** Null for a shareable link. */
		email: text("email"),
		role: text("role", { enum: ["owner", "admin", "member", "viewer"] }).notNull().default("member"),
		/** Set when the invite also grants a role on one workspace. */
		workspaceId: text("workspace_id"),
		workspaceRole: text("workspace_role", { enum: ["owner", "editor", "viewer"] }),
		tokenHash: text("token_hash").notNull().unique(),
		maxUses: integer("max_uses"),
		uses: integer("uses").notNull().default(0),
		expiresAt: ts("expires_at").notNull(),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		revokedAt: ts("revoked_at"),
		createdAt: createdAt(),
	},
	(t) => [index("org_invite_org_idx").on(t.orgId)],
);

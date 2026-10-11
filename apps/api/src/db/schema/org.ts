import { boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";

export const org = pgTable("org", {
	id: id("org"),
	slug: text("slug").notNull().unique(),
	name: text("name").notNull(),
	/** `free` (Solo), `team2`, `team5`, `team10` or `business` (`packages/shared/src/plans.ts`). Set by the Stripe webhook. */
	plan: text("plan").notNull().default("free"),
	planInterval: text("plan_interval", { enum: ["month", "year"] }),
	/** `none`: never subscribed; `past_due` keeps full access while Stripe retries; `ended`: the subscription is over. */
	billingStatus: text("billing_status", { enum: ["none", "active", "past_due", "ended"] }).notNull().default("none"),
	stripeCustomerId: text("stripe_customer_id").unique(),
	stripeSubscriptionId: text("stripe_subscription_id"),
	/** When the subscription renews (the next charge), from Stripe. */
	planRenewsAt: ts("plan_renews_at"),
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

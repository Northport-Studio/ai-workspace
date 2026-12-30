import { boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";

export const org = pgTable("org", {
	id: id("org"),
	slug: text("slug").notNull().unique(),
	name: text("name").notNull(),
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
	/** Where new runs go by default (plan D, DM29): a member's own machine, or a remote box. */
	runDefault: text("run_default", { enum: ["own_machine", "remote_box"] }).notNull().default("own_machine"),
	/** Wake a sleeping remote box when work needs it. */
	wakeOfflineBoxes: boolean("wake_offline_boxes").notNull().default(true),
	/** Machines policy (plan O, O19): what a primary does when its disk fills, when to warn, how long on-demand copies stay, phones on cellular. */
	storageFillPolicy: text("storage_fill_policy", { enum: ["keep_newest", "stop_and_warn"] }).notNull().default("keep_newest"),
	storageWarnGb: integer("storage_warn_gb").notNull().default(50),
	onDemandKeepDays: integer("on_demand_keep_days").notNull().default(14),
	cellularSync: boolean("cellular_sync").notNull().default(false),
	/** A line about the org, shown on its settings and people pages. */
	description: text("description").notNull().default(""),
	/** IANA zone the org's schedules and digests read in. Only an owner changes it. */
	timeZone: text("time_zone").notNull().default("UTC"),
	/** The project (workspace id) a new member is added to on joining; null = none. */
	startMembersIn: text("start_members_in"),
	/** Slugs it had before a rename, newest first: an old URL still finds it. */
	slugPrevious: jsonb("slug_previous").$type<string[]>().notNull().default([]),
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
		/** `viewer` reads everything and writes nothing. */
		role: text("role", { enum: ["owner", "admin", "member", "viewer", "guest"] }).notNull(),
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
		role: text("role", { enum: ["owner", "admin", "member", "viewer", "guest"] }).notNull().default("member"),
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

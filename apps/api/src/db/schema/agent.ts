import type { AgentLimitWindow, FeedbackContext } from "@yard/shared/contract";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, unique } from "drizzle-orm/pg-core";
import { accountProvider, agentProvider, createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { container } from "./item-work.ts";
import { workspace } from "./project.ts";
import { org } from "./org.ts";

// Agents, accounts and crew rules are here; an item's work (`container`, repos, criteria, checks, merge queue) is in
// `item-work.ts` and chats in `chat.ts`. Both are exported from here too, so `schema/agent.ts` imports keep working.
export * from "./item-work.ts";
export * from "./chat.ts";

/**
 * A person's sign-in to an agent CLI. The credential files themselves are a
 * sealed bundle in `secret` (scope user, name `agent:<id>`); they are sent to
 * a runner for the length of one turn and nowhere else.
 */
export const agentAccount = pgTable(
	"agent_account",
	{
		id: id("agt"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		provider: accountProvider().notNull(),
		label: text("label").notNull(),
		status: text("status", { enum: ["pending", "active", "expired"] }).notNull().default("pending"),
		/** How it authenticates: the CLI's own sign-in, or an API key the person pasted. */
		auth: text("auth", { enum: ["login", "api_key"] }).notNull().default("login"),
		/** The one used for this provider's turns. */
		isActive: boolean("is_active").notNull().default(false),
		/** The models the CLI offers this account (Codex), as it last said at sign-in or after a turn; null until it said. */
		models: jsonb("models").$type<{ id: string; name: string; efforts?: string[] }[]>(),
		modelsAt: ts("models_at"),
		/** Who it is signed in as at the provider (the CLI's files say, at sign-in); null until then, and for a key. */
		identityEmail: text("identity_email"),
		identityId: text("identity_id"),
		lastUsedAt: ts("last_used_at"),
		/** The named agent this account serves (plan D, DM27); null until the `agent-accounts` job links it. */
		agentId: text("agent_id").references((): AnyPgColumn => agent.id, { onDelete: "set null" }),
		/** A person's own account, or one the org pays for. */
		ownerKind: text("owner_kind", { enum: ["user", "org"] }).notNull().default("user"),
		/** Spend cap per month in cents; null: no cap. At the cap: pause, or fall back to the next account. */
		monthlyCapCents: integer("monthly_cap_cents"),
		capAction: text("cap_action", { enum: ["pause", "fallback"] }).default("pause"),
		expiresAt: ts("expires_at"),
		lastError: text("last_error"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("agent_account_user_idx").on(t.userId)],
);

/**
 * A named agent of an org ("Claude", "Codex"): a provider and model people pick by name, with accounts behind it
 * (plan D, DM27). Crew agents (`workspace_agent` rows) map to ones with `is_crew`.
 */
export const agent = pgTable(
	"agent",
	{
		id: id("agn"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		provider: agentProvider().notNull(),
		model: text("model").notNull(),
		isCrew: boolean("is_crew").notNull().default(false),
		createdAt: createdAt(),
	},
	(t) => [unique("agent_org_name").on(t.orgId, t.name)],
);

/** Which agent (and account) runs by default for an org, a project, a doc or an item. `scope_id` is null for the org. */
export const agentDefault = pgTable(
	"agent_default",
	{
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		scopeKind: text("scope_kind", { enum: ["org", "project", "doc", "item"] }).notNull(),
		scopeId: text("scope_id"),
		agentId: text("agent_id")
			.notNull()
			.references(() => agent.id, { onDelete: "cascade" }),
		accountId: text("account_id").references(() => agentAccount.id, { onDelete: "set null" }),
	},
	(t) => [unique("agent_default_scope").on(t.orgId, t.scopeKind, t.scopeId, t.agentId).nullsNotDistinct()],
);

/**
 * One person's agent account bound to a workspace (D3: accounts stay personal). A bound account runs only in the
 * workspaces it is bound to. There the person's accounts of a provider are tried in `position` order: the next one
 * takes over when one is signed out or out of usage (`lib/crew.ts`).
 */
export const agentAccountProject = pgTable(
	"agent_account_project",
	{
		accountId: text("account_id")
			.notNull()
			.references(() => agentAccount.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		provider: accountProvider().notNull(),
		/** Tried in this order; the next one when usage runs out. */
		position: integer("position").notNull().default(0),
		/** Null: it serves every rule. Else the `crew_rule` ids this account may serve. */
		allowedRules: jsonb("allowed_rules").$type<string[]>(),
		createdAt: createdAt(),
	},
	(t) => [primaryKey({ columns: [t.accountId, t.workspaceId] }), index("agent_account_workspace_user_idx").on(t.userId, t.workspaceId)],
);

/** An agent as a workspace defines it: which CLI, which model, what it is told. Shared by the workspace's members; instructions must not hold secrets. */
export const workspaceAgent = pgTable(
	"workspace_agent",
	{
		id: id("wag"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		provider: agentProvider().notNull(),
		/** Shown in pickers and mentions. */
		name: text("name").notNull(),
		/** Null: the provider's default. */
		model: text("model"),
		effort: text("effort"),
		/** Its spec: how it works and what it is good at, added to the prompt for every turn of this agent. */
		instructions: text("instructions"),
		enabled: boolean("enabled").notNull().default(true),
		position: integer("position").notNull(),
		/** `3d`, `windows`, `frontend`: what the lead reads when it hands work on. A crew rule it was on is one. */
		tags: jsonb("tags").$type<string[]>().notNull().default([]),
		/** Tasks it is given first, not exclusively (plan 10): "3D models", "Windows builds". */
		firstFor: jsonb("first_for").$type<string[]>().notNull().default([]),
		/** For people; never in a prompt. */
		notes: text("notes"),
		/** A computer it runs on: one's name, or what it needs (`windows`, `gpu`, `macos`). Null: the workspace's. */
		computer: text("computer"),
		/** The agent that hands work out in a project. */
		lead: boolean("lead").notNull().default(false),
		/** The crew rules already turned into tags and first tasks (`crew.migrateRules`), so it happens once. */
		fromRules: jsonb("from_rules").$type<string[]>().notNull().default([]),
	},
	(t) => [index("workspace_agent_workspace_idx").on(t.workspaceId, t.position)],
);

export type CrewRuleMode = "in_order" | "agent_picks";

/** When to use which agent. `isDefault`: used when nothing else selects a rule. */
export const crewRule = pgTable(
	"crew_rule",
	{
		id: id("crw"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		instructions: text("instructions"),
		/** Ordered `workspace_agent` ids; one is fine. */
		agentIds: jsonb("agent_ids").$type<string[]>().notNull(),
		mode: text("mode", { enum: ["in_order", "agent_picks"] }).notNull().default("in_order"),
		isDefault: boolean("is_default").notNull().default(false),
		position: integer("position").notNull(),
	},
	(t) => [index("crew_rule_workspace_idx").on(t.workspaceId, t.position)],
);

/** A rule changed for one project. A null field keeps the workspace's. */
export const crewRuleOverride = pgTable(
	"crew_rule_override",
	{
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		ruleId: text("rule_id")
			.notNull()
			.references(() => crewRule.id, { onDelete: "cascade" }),
		agentIds: jsonb("agent_ids").$type<string[]>(),
		mode: text("mode", { enum: ["in_order", "agent_picks"] }),
		instructions: text("instructions"),
		/** The rule's name in this project. */
		name: text("name"),
		/** Deleted in this project only: work it would get goes to the default rule; Reset brings it back. */
		removed: boolean("removed").notNull().default(false),
	},
	(t) => [primaryKey({ columns: [t.containerId, t.ruleId] })],
);

/**
 * An agent account that ran out of AI usage: its turns wait (`chat_queue.held_by`) instead of failing one after
 * another. `key` is the account id, or `<userId>:<provider>` for an agent without one. Removed when usage is back:
 * at `resetsAt`, or when its person presses Resume.
 */
export const agentUsageLimit = pgTable("agent_usage_limit", {
	key: text("key").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	provider: agentProvider().notNull(),
	/** When the provider said usage comes back; null: it did not say, so a person resumes it. */
	resetsAt: ts("resets_at"),
	createdAt: createdAt(),
});

/**
 * The latest plan-limit windows an agent account reported during a turn (Claude Code's 5-hour and weekly windows).
 * `key` is the same as `agent_usage_limit`'s. Only seen during turns: `observedAt` says how old they are.
 */
export const agentLimitSnapshot = pgTable("agent_limit_snapshot", {
	key: text("key").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	provider: accountProvider().notNull(),
	windows: jsonb("windows").$type<AgentLimitWindow[]>().notNull().default([]),
	observedAt: ts("observed_at").notNull(),
});

export const notification = pgTable(
	"notification",
	{
		id: id("ntf"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The org it is in (plan D, DM9); null only for one with no workspace from before. */
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["needs_input", "done", "error", "monitor"] }).notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		href: text("href").notNull(),
		readAt: ts("read_at"),
		/** What it is about (`container-input:<id>`, `conflict:<id>`, …; see `subjects` in lib/notify.ts); null for informational ones. */
		subject: text("subject"),
		/** When the thing it asked for was done, by anyone: read and shown as handled from then on. */
		settledAt: ts("settled_at"),
		/** Held for the person's email digest instead of mailed as it happened: the email category it would have gone out under. */
		digestCategory: text("digest_category"),
		/** When a digest carried it (or it was dropped from one); null while it waits. */
		digestedAt: ts("digested_at"),
		createdAt: createdAt(),
	},
	(t) => [
		index("notification_user_idx").on(t.userId, t.createdAt),
		index("notification_subject_idx").on(t.subject).where(sql`${t.settledAt} is null`),
		index("notification_digest_idx").on(t.userId).where(sql`${t.digestCategory} is not null and ${t.digestedAt} is null`),
	],
);

/** What people asked the Yard team for, mostly from an agent's "suggest this" card. */
export const feedback = pgTable(
	"feedback",
	{
		id: id("fbk"),
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		kind: text("kind", { enum: ["feature", "bug", "other"] }).notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "set null" }),
		chatId: text("chat_id"),
		messageId: text("message_id"),
		/** Where an instance admin got with it. */
		status: text("status", { enum: ["new", "seen", "in_progress", "done"] }).notNull().default("new"),
		/** Put away by an instance admin: out of the inbox, listed under Archived. */
		archivedAt: ts("archived_at"),
		/** Where it was sent from: the page, org, workspace and project, app version, viewport; `area` and the workspace's `runner` are filled by the API. */
		context: jsonb("context").$type<FeedbackContext>(),
		createdAt: createdAt(),
	},
	(t) => [index("feedback_created_idx").on(t.createdAt)],
);

/**
 * Canvas edits that reached the API while the workspace's runner could not
 * take them. Kept here, so an API restart does not lose them, until the
 * runner is back and has them.
 */
export const docPending = pgTable(
	"doc_pending",
	{
		id: id("dpd"),
		docId: text("doc_id").notNull(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** A Yjs update, base64. */
		update: text("update").notNull(),
		authorName: text("author_name"),
		authorEmail: text("author_email"),
		createdAt: createdAt(),
	},
	(t) => [index("doc_pending_doc_idx").on(t.docId, t.createdAt)],
);

/**
 * A process the kernel ended in a workspace's box because the box reached its memory limit (`box.oom` from the
 * runner). Kept for a week: Settings → Resources counts the last day's.
 */
export const boxOomKill = pgTable(
	"box_oom_kill",
	{
		id: id("oom"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** The project whose box it was; null: the workspace's own box. */
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** The bash command it happened in, when the box's hook recorded one. */
		command: text("command"),
		limitBytes: bigint("limit_bytes", { mode: "number" }),
		peakBytes: bigint("peak_bytes", { mode: "number" }),
		at: ts("at").notNull(),
	},
	(t) => [index("box_oom_kill_workspace_at_idx").on(t.workspaceId, t.at)],
);

/** @deprecated Use `agentAccountProject` (plan D, DM27). @alias */
export const agentAccountWorkspace = agentAccountProject;

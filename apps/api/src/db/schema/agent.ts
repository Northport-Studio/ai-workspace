import type { AgentProvider, BuiltinProvider, RemoteSessionCard } from "@yard/shared/contract";
import type { ChatStepRun, ChatAction, ChatContextLink, ChatFromChat, ChatPlace, ChatContextDoc, ChatFiledAction, ContextEntity, FeedbackContext, PrototypePrefs } from "@yard/shared/contract";
import type { AgentLimitWindow, AgentTodo, ChatActivity, ChatBackgroundProcess, ChatContextRef, ChatFollowUp, ChatGitEvent, ChatLoadNotice, ChatMemoryNotice, ChatProjectRef, ChatResourcesNotice, ChatSubagent, ChatTurnUsage, ChatUsageNotice, CriteriaBreakdown, OpenCriterion, ProjectProgress, SetupFailureDetail, SkippedCriterion, UnmanagedWorktree } from "@yard/shared/contract";
import type { ChatFinding, ChatQuestion } from "@yard/shared/chat";
import type { ContextManifestEntry } from "@yard/shared/protocol";
import type { Need } from "@yard/shared";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, index, integer, jsonb, pgTable, primaryKey, real, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { repo } from "./github.ts";
import { canvasSheet, workspace } from "./project.ts";
import { item } from "./item.ts";
import { org } from "./org.ts";
import { runner } from "./machine.ts";

/** `container.review`: the contract's `ProjectReview`, and the diffs it read (a hash) so an unchanged diff is not read twice. */
export type ProjectReviewRow = import("@yard/shared/contract").ProjectReview & { fingerprint: string };

/** Who runs a turn (or holds an account): one of Yard's own agents, or a mod's agent (`mod:<mod>.<name>`). Text, so a mod's needs no migration. */
const agentProvider = () => text("provider").$type<AgentProvider>();
/** Accounts, and the limits they report, are of Yard's own agents only: a mod's agent has no account. */
const accountProvider = () => text("provider").$type<BuiltinProvider>();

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

export const container = pgTable(
	"container",
	{
		id: id("ctr"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** Directory under the workspace home, and the `<slug>` branch name (`ctr/<slug>` for projects made before). Unique among live containers. */
		slug: text("slug").notNull(),
		title: text("title").notNull(),
		instructions: text("instructions").notNull(),
		/** `spec`: the agent writes spec.md and waits for Work. `direct`: it starts working as soon as the project is set up. */
		flow: text("flow", { enum: ["spec", "direct"] }).notNull().default("spec"),
		/** The checkout chosen when it was made. Null: follow the workspace's `checkout_mode`. */
		checkoutMode: text("checkout_mode", { enum: ["worktree", "direct"] }),
		status: text("status", { enum: ["creating", "draft", "ready", "done"] }).notNull().default("creating"),
		agentState: text("agent_state", { enum: ["idle", "running", "awaiting_input", "error", "background"] }).notNull().default("idle"),
		error: text("error"),
		/** The error was the agent account's sign-in being refused: it needs signing in again, not a retry. */
		errorAuth: boolean("error_auth").notNull().default(false),
		/** A failed setup's detail behind `error` (`SetupFailureDetail`: git's command and output), capped at 8 KB; cleared with `error`. */
		errorDetail: jsonb("error_detail").$type<SetupFailureDetail>(),
		plan: jsonb("plan").$type<AgentTodo[]>().notNull().default([]),
		/** The agent's `.yard/progress.md`, parsed by the runner. Kept across turns: Start and Retry do not clear it. */
		progress: jsonb("progress").$type<ProjectProgress>(),
		/** The agent's `.yard/report.md` as the runner read it (`readReport`): kept here so it outlives the project's files. */
		report: text("report"),
		/** When the report last changed. */
		reportAt: ts("report_at"),
		/** Checkouts in the project's directory Yard did not make and could not adopt, as the last measure found them. */
		unmanagedWorktrees: jsonb("unmanaged_worktrees").$type<UnmanagedWorktree[]>().notNull().default([]),
		criteriaDone: integer("criteria_done").notNull().default(0),
		criteriaTotal: integer("criteria_total").notNull().default(0),
		/** The unticked criteria, with the agent's `Open:` reasons. */
		criteriaOpen: jsonb("criteria_open").$type<OpenCriterion[]>().notNull().default([]),
		/**
		 * Unticked criteria someone skipped one by one (by `criterionKey` of their text): not open, not met. A skip goes
		 * when its criterion is ticked or no longer in the spec.
		 */
		criteriaSkipped: jsonb("criteria_skipped").$type<SkippedCriterion[]>().notNull().default([]),
		/** The criteria counted by priority, area and tag (`countCriteria`); null until counted since priorities came in. */
		criteriaBreakdown: jsonb("criteria_breakdown").$type<CriteriaBreakdown>(),
		/** Someone pressed "Accept as is" on a done project with open criteria. Cleared when the criteria change. */
		criteriaAcceptedAt: ts("criteria_accepted_at"),
		/**
		 * An agent asked for this stage (`yard spec status done`, or `draft` for a plan written after the work) during
		 * its turn. Applied when that turn (`statusRequestTurnId`, or the turn that carries it on) ends well, cleared either way.
		 */
		statusRequest: text("status_request", { enum: ["done", "draft"] }),
		statusRequestTurnId: text("status_request_turn_id"),
		/** A frame block older versions put on the workspace canvas. Removed the next time the container is read. */
		blockId: text("block_id"),
		/** Ids of the workspace blocks linked into it. */
		links: jsonb("links").$type<string[]>().notNull().default([]),
		chatLogBlockId: text("chat_log_block_id"),
		/** The spec block this project was made from ("Write spec"), on the tab `sourceSheetId`; the block mirrors the project's spec and status. Null for one made any other way. */
		specBlockId: text("spec_block_id"),
		provider: agentProvider(),
		model: text("model"),
		effort: text("effort"),
		additions: integer("additions").notNull().default(0),
		deletions: integer("deletions").notNull().default(0),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		/** Who pressed Work: they are told when it finishes or needs something. */
		startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
		/** The project's own verification depth, over the workspace's. Null: the workspace's. */
		verificationDepth: text("verification_depth", { enum: ["quick", "standard", "thorough"] }),
		/** The workspace's reviewer on its diff (`lib/diff-reviewer.ts`), with the diff it read (`fingerprint`). Null: not reviewed. */
		review: jsonb("review").$type<ProjectReviewRow>(),
		/** The project's own limits for its box, over the workspace's (`limitCpus`…). Null: the workspace's. */
		limitCpus: real("limit_cpus"),
		limitMemoryMb: integer("limit_memory_mb"),
		shmMb: integer("shm_mb"),
		/** The limits the "this box is small" line was last posted for (`cpus/memoryMb/shmMb`): said once per setting. */
		resourcesWarned: text("resources_warned"),
		/** What the project needs from a machine (`yard needs set`, docs/runner.md → Remote runs); null: nothing declared. */
		needs: jsonb("needs").$type<Need>(),
		/** The runner of the org `yard remote run` sends this project's commands to; null: a person has not picked one. */
		remoteRunnerId: text("remote_runner_id").references(() => runner.id, { onDelete: "set null" }),
		/** Created without starting: no agent turn has run yet. The first chat message or spec edit starts it as creating would have. */
		unstarted: boolean("unstarted").notNull().default(false),
		/** Made from a chat from before projects: folded under Earlier, with no directory or box until its next message. */
		convertedAt: ts("converted_at"),
		/** The canvas it was made from (null: the workspace's own document): where its merged monitors' blocks go unless another is picked. */
		sourceSheetId: text("source_sheet_id"),
		/** The doc it was started from: the doc lists it as linked work. Null otherwise. */
		sourceDocId: text("source_doc_id"),
		/** What it was linked to when started: docs, prototypes, files, other projects, research (`ProjectLink`). */
		linkedItems: jsonb("linked_items").$type<{ kind: "doc" | "prototype" | "file" | "project" | "research"; id: string; label?: string }[]>().notNull().default([]),
		/** What it was given as context, and why (`ContextManifestEntry[]`), as `.yard/context.json` in its directory has it: merged on every link. */
		context: jsonb("context").$type<ContextManifestEntry[]>().notNull().default([]),
		/**
		 * The project this one is a sub-project of, in the same workspace (`lib/sub-projects.ts` checks it): null at the
		 * top level. At most `MAX_PROJECT_DEPTH` levels. When the parent is deleted its children move up a level.
		 */
		parentId: text("parent_id").references((): AnyPgColumn => container.id, { onDelete: "set null" }),
		/** The goal this project is part of (`goal.id`); null for any other project. */
		goalId: text("goal_id"),
		/** Its order within its column of the goal's board. */
		goalPosition: integer("goal_position"),
		/** Not now: the card is back in Next up, unstarted, and the driver leaves it alone. */
		goalDeferredAt: ts("goal_deferred_at"),
		/** Who approved its plan: whose account runs it (the goal's creator when null or without an account). */
		approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
		/** Why it cannot start (nobody has an available account): a review card, not tried again until someone acts on it. */
		goalBlocked: text("goal_blocked"),
		/** When an AI name (title and branch) was asked for, whatever came of it: it is asked once. */
		namedAt: ts("named_at"),
		/** Someone is happy with the finished work: it leaves the active lists for Ready to merge. Cleared when its agent works again. */
		readyToMergeAt: ts("ready_to_merge_at"),
		/** Closed: its directory is in the workspace's archive and it can be reopened. */
		closedAt: ts("closed_at"),
		/** Being deleted: off-limits at once, while its box, worktrees and files are removed in the background; `deletedAt` once they are. */
		deletingAt: ts("deleting_at"),
		deletedAt: ts("deleted_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("container_workspace_idx").on(t.workspaceId, t.slug), index("container_parent_idx").on(t.workspaceId, t.parentId)],
);

export interface RepoStats {
	additions: number;
	deletions: number;
	commits: number;
	dirty: number;
	pushed: boolean;
	unpushed: number;
	/** Against `origin/<base>` as last fetched. Missing on rows measured before these were. */
	aheadBase?: number;
	behindBase?: number;
	upstreamBehind?: number;
	operation?: "merge" | "rebase" | "cherry_pick" | "revert" | null;
	conflicted?: string[];
	/** The checkout's commit. Missing on rows measured before it was stored. */
	head?: string | null;
	/** The checkout was removed when the container was done (the numbers are from just before). */
	removed?: boolean;
}

export const itemRepo = pgTable(
	"item_repo",
	{
		/** Stands for this one worktree: a project can hold a repository twice, with a follow-up. */
		id: text("id").notNull().default(sql`'crp_' || replace(gen_random_uuid()::text, '-', '')`),
		/** The checkout's directory under the project when not the repository's own name: a follow-up's `<repo>--f<part>`. */
		dir: text("dir").notNull().default(""),
		/** The card's number, and the order its pull request merges in. Null: after those that have one. */
		deployOrder: integer("deploy_order"),
		/** The worktree this one follows up: its branch bases on that one. */
		followsId: text("follows_id"),
		/** What the followed worktree's head was when this one was last rebased on it. */
		followsSha: text("follows_sha"),
		/** The n in `[n/m]` pull request titles. */
		part: integer("part"),
		autoRebase: boolean("auto_rebase").notNull().default(true),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		repoId: text("repo_id")
			.notNull()
			.references(() => repo.id, { onDelete: "cascade" }),
		/** `direct`: the project works in `repos/<repo>` itself, no worktree (`workspace_repo.direct_container_id` holds it). */
		mode: text("mode", { enum: ["worktree", "readonly", "direct"] }).notNull(),
		/** Direct only: `workspace` works on the workspace branch; `new` made `ctr/<slug>` in the same checkout. */
		directBranch: text("direct_branch", { enum: ["new", "workspace"] }),
		branch: text("branch").notNull(),
		/** What the branch started from, e.g. `origin/main`. */
		base: text("base").notNull(),
		/** Branch state as the runner last measured it. */
		stats: jsonb("stats").$type<RepoStats>(),
		prNumber: integer("pr_number"),
		prUrl: text("pr_url"),
		prState: text("pr_state", { enum: ["open", "closed", "merged"] }),
		/** Whether GitHub can merge the open pull request, as last asked. */
		prMergeable: text("pr_mergeable", { enum: ["mergeable", "conflicting", "unknown"] }),
		/**
		 * The base commit the pull request's conflict was last reported against (`unknown` when GitHub did not say):
		 * the chat says "has conflicts" once per base commit, not again after every push or sync. Null once it merges.
		 */
		conflictBaseSha: text("conflict_base_sha"),
		/** The open pull request is a draft on GitHub: opened while criteria were open, marked ready once they are not. */
		prDraft: boolean("pr_draft").notNull().default(false),
	},
	(t) => [primaryKey({ columns: [t.containerId, t.repoId, t.dir] }), unique("container_repo_id").on(t.id)],
);

/**
 * A file a person attached to a project after it was made ("Attach" under Context on the project page). The bytes are
 * in the project's directory on the runner at `path` (`.yard/attachments/…`); every turn of the project's agent is
 * told the paths, as it is told the linked blocks.
 */
/**
 * An agent's edit to a doc (`yard doc edit`), never by changing its file. `direct`: applied when it was made (the doc's
 * own chat, or a doc the person named), state `applied`. `proposed`: applied on Accept. Undo puts either back.
 */
export const docEdit = pgTable(
	"doc_edit",
	{
		id: id("ded"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		docId: text("doc_id").notNull(),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		/** The turn that made it: its card is drawn under that turn's reply. Null on rows from before. */
		turnId: text("turn_id"),
		/** Edits of one turn to one doc share it (`<turn>:<doc>`), and land in `position` order. */
		batchId: text("batch_id").notNull().default(sql`''`),
		position: integer("position").notNull().default(0),
		mode: text("mode", { enum: ["direct", "proposed"] }).notNull().default("proposed"),
		/** The agent provider that made it, for the doc's list of changes. */
		agent: text("agent"),
		/** Whose turn it was. */
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		/** The text it replaces; empty: added at the end of the doc (after the batch's previous edit, when there is one). */
		before: text("before").notNull(),
		after: text("after").notNull(),
		state: text("state", { enum: ["proposed", "accepted", "applied", "undone"] }).notNull().default("proposed"),
		createdAt: createdAt(),
	},
	(t) => [index("doc_edit_workspace_idx").on(t.workspaceId, t.docId), index("doc_edit_chat_idx").on(t.chatId), index("doc_edit_batch_idx").on(t.batchId)],
);

export const itemAttachment = pgTable(
	"item_attachment",
	{
		id: id("catt"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		/** Where the file is, under the project's directory. */
		path: text("path").notNull(),
		name: text("name").notNull(),
		size: bigint("size", { mode: "number" }).notNull().default(0),
		attachedBy: text("attached_by").references(() => user.id, { onDelete: "set null" }),
		/** How it is kept: re-copied while its origin changes (`live`), once (`copy`), only named (`link`), or as at `pinned_ref` (`commit`). */
		keptAs: text("kept_as", { enum: ["live", "copy", "link", "commit"] }).notNull().default("copy"),
		pinnedRef: text("pinned_ref"),
		/** Where it came from, under the workspace's home; null for a file uploaded straight to the project. */
		originPath: text("origin_path"),
		/** The origin's content (sha-256) when it was last copied: what "Since then" and local edits are measured from. */
		originVersion: text("origin_version"),
		addedBecause: text("added_because"),
		createdAt: createdAt(),
	},
	(t) => [unique("container_attachment_path").on(t.containerId, t.path)],
);

/** The HEAD of each worktree of a project when something was verified: `{ "<repo slug>": "<sha>" }`. */
export type CommitShas = Record<string, string>;

/**
 * An acceptance criterion the agent (or a person, through the CLI) ticked, kept on the API so the tick outlives the
 * runner's copy of spec.md: `Containers.reapplyTicks` ticks it again in a spec rebuilt from an older state. Keyed by
 * the criterion's text. `revokedAt`: someone unticked it since, so it is never ticked again by itself.
 */
export const itemCriterion = pgTable(
	"item_criterion",
	{
		id: id("crn"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		text: text("text").notNull(),
		tickedAt: ts("ticked_at").notNull().defaultNow(),
		/** `agent`, or the id of the person who ticked it. */
		tickedBy: text("ticked_by").notNull(),
		/** How it was verified, in the ticker's words. */
		note: text("note"),
		commits: jsonb("commits").$type<CommitShas>().notNull().default({}),
		revokedAt: ts("revoked_at"),
	},
	(t) => [uniqueIndex("container_criterion_text_idx").on(t.containerId, t.text)],
);

/** A check the agent ran with `yard check`: what it ran, how it ended, on which commits. The latest 20 per project are kept. */
export const itemCheck = pgTable(
	"item_check",
	{
		id: id("chk"),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		command: text("command").notNull(),
		exitCode: integer("exit_code").notNull(),
		ok: boolean("ok").notNull(),
		durationMs: integer("duration_ms").notNull(),
		/** The last ~4 kB of what it printed. */
		outputTail: text("output_tail").notNull().default(""),
		commits: jsonb("commits").$type<CommitShas>().notNull().default({}),
		createdAt: createdAt(),
	},
	(t) => [index("container_check_container_idx").on(t.containerId, t.createdAt)],
);

export const MERGE_QUEUE_STATES = ["queued", "preparing", "resolving", "waiting", "checks", "merging", "merged", "failed", "removed"] as const;

/**
 * A Done project waiting in its workspace's merge queue (`lib/merge-queue.ts`). The queue merges one project at a
 * time, in `position` order, acting as `queuedBy`. A `failed` item stays until it is retried or removed; `merged`
 * and `removed` ones are history.
 */
export const mergeQueueItem = pgTable(
	"merge_queue_item",
	{
		id: id("mqi"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id")
			.notNull()
			.references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		/** Order in the queue: one more than the last when it was queued (or retried). */
		position: integer("position").notNull(),
		state: text("state", { enum: MERGE_QUEUE_STATES }).notNull().default("queued"),
		method: text("method", { enum: ["merge", "squash", "rebase"] }).notNull().default("squash"),
		/** Close the project once its pull requests are merged. */
		closeAfter: boolean("close_after").notNull().default(true),
		/**
		 * The branch to merge into instead of each pull request's own base (a staging branch): made on GitHub from that
		 * base when it is missing, and every pull request is retargeted to it before it is merged. Null: the base.
		 */
		into: text("into"),
		/** The queue acts as this person: their GitHub token, their agent account. */
		queuedBy: text("queued_by")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Turns the agent was given to resolve conflicts. */
		attempts: integer("attempts").notNull().default(0),
		/** Why it stopped (failed, removed), in words people can act on. */
		error: text("error"),
		/** The conflict-resolution turn: its chat and its queue entry, so its end is recognised. */
		chatId: text("chat_id"),
		turnId: text("turn_id"),
		/** When the CI checks of the current head started to be waited for. */
		checksSince: ts("checks_since"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
		finishedAt: ts("finished_at"),
	},
	(t) => [
		index("merge_queue_item_workspace_idx").on(t.workspaceId, t.position),
		// One item per project, until it is merged or removed.
		uniqueIndex("merge_queue_item_active_idx").on(t.containerId).where(sql`${t.state} not in ('merged', 'removed')`),
	],
);

/**
 * One person's conversation with an agent, in the workspace or in a container.
 * Every chat belongs to one person and runs on their agent account: providers
 * do not allow one chat session to be shared. Anyone with access reads every
 * chat; writing into someone else's starts a new chat of your own that quotes
 * theirs (`forkedFromId`, up to and including message `forkedSeq`).
 */
export const chat = pgTable(
	"chat",
	{
		id: id("cht"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to (plan D, DM10): set beside `container_id` while both are written; `container_id` goes in DM44. */
		itemId: text("item_id").references(() => item.id, { onDelete: "cascade" }),
		/** Whose chat this is. Null only for chats from before chats had owners, until boot assigns them one, or when the person was deleted. */
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		forkedFromId: text("forked_from_id").references((): AnyPgColumn => chat.id, { onDelete: "set null" }),
		forkedSeq: integer("forked_seq"),
		/**
		 * A block's own chat (a prototype, a stat): the block it works for, on the tab `sheetId` (null: the first tab,
		 * the workspace canvas itself). One open chat per block; it is not listed among the workspace's chat tabs.
		 * `blockTitle` is the block's name when the chat was last opened, for the panel's title.
		 */
		blockId: text("block_id"),
		sheetId: text("sheet_id").references(() => canvasSheet.id, { onDelete: "cascade" }),
		blockTitle: text("block_title"),
		/** The doc the chat was started from (its composer); null: no doc. */
		docId: text("doc_id"),
		/**
		 * What the chat is about, set when it is made for one canvas (`canvas`, with `sheetId` the canvas), or for a doc kept
		 * in a document of its own (`doc`, with `sheetId` that document's sheet, one kept apart: the chat goes with it).
		 * Null: read from the columns above (`chatScopeOf`): a project's, a block's, an investigation's, a doc's, else the
		 * workspace's. `conversation`: a person's agent asked in a direct message or a channel (`conversationId`); a project's
		 * conversation uses the person's chat of that project instead.
		 */
		scope: text("scope", { enum: ["canvas", "doc", "conversation"] }),
		/** `scope = conversation`: the conversation the agent was asked in. No foreign key (the schemas import each other the other way). */
		conversationId: text("conversation_id"),
		/** `terminal`: the agent runs as its own CLI in a terminal session (`turnId` is that session's). */
		status: text("status", { enum: ["idle", "running", "awaiting_input", "error", "background", "terminal"] }).notNull().default("idle"),
		/** The turn running in this chat, while one runs: after an API restart it is carried on from here. */
		turnId: text("turn_id"),
		/**
		 * Work the chat's turns left running in the box, followed until it ends; then the agent resumes. Ended and
		 * stopped entries stay until that turn starts. `mode` and `userId`: what the resume runs as.
		 */
		background: jsonb("background").$type<StoredBackground[]>().notNull().default([]),
		/**
		 * The agent CLI's own session of this chat (its transcript is kept in the box, per chat): the next turn, or a
		 * terminal, resumes it while it runs on the same provider and account. Another model's or account's turn starts
		 * a session of its own.
		 */
		cliSession: jsonb("cli_session").$type<ChatCliSession>(),
		/** Per workspace agent and account (`agentKey`): the CLI session it has, and the last message of this chat it has seen. */
		cliSessions: jsonb("cli_sessions").$type<Record<string, ChatSessionSeen>>(),
		/** A child thread or a second opinion: the chat it hangs off, and the message of that chat it branched from. */
		parentChatId: text("parent_chat_id").references((): AnyPgColumn => chat.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["main", "child", "second_opinion"] }).notNull().default("main"),
		/** The step of a proposed plan it runs. */
		stepId: text("step_id"),
		sourceSeq: integer("source_seq"),
		/** Makes a retried delegation return the same child. */
		requestKey: text("request_key"),
		/**
		 * A child that runs on another computer of the org (plan 20, `yard agent call` for an agent that needs one): its
		 * turns go to that runner, in a folder of its own there (`sessions/<chat id>`), and the parent's card follows them.
		 */
		remoteSession: jsonb("remote_session").$type<ChatRemoteSession>(),
		nextSeq: integer("next_seq").notNull().default(1),
		/** Its owner closed it (or cleared it, which starts a fresh one): no tab, nothing more is written in it. The messages stay. */
		closedAt: ts("closed_at"),
		createdAt: createdAt(),
	},
	(t) => [
		index("chat_scope_idx").on(t.workspaceId, t.containerId, t.userId),
		index("chat_doc_idx").on(t.workspaceId, t.docId),
		// One open chat per block of a tab.
		uniqueIndex("chat_block_idx").on(t.workspaceId, sql`coalesce(${t.sheetId}, '')`, t.blockId).where(sql`${t.blockId} is not null and ${t.closedAt} is null`),
		// Two calls of one retried delegation race for this.
		uniqueIndex("chat_request_key_idx").on(t.parentChatId, t.requestKey).where(sql`${t.requestKey} is not null`),
		index("chat_parent_idx").on(t.parentChatId),
	],
);

/** The CLI session a chat carries on (`chat.cliSession`). `accountId` null: the account was the provider's default (the fake agent). */
export interface ChatCliSession {
	provider: string;
	accountId: string | null;
	sessionId: string;
}

/** A child that works on another computer (`chat.remoteSession`): where, and the card in its parent that follows it. */
export interface ChatRemoteSession {
	runnerId: string;
	runnerName: string;
	/** The agent's name, as the card shows it. */
	agent: string;
	/** The parent's message that is the card; null until it is posted. */
	cardMessageId: string | null;
	/** The session's folder as the box sees it, once the runner made it. */
	folder: string | null;
	gpu?: boolean;
	kvm?: boolean;
}

/** What one workspace agent and account has of a chat: its CLI session, and how far it read (`chat.cliSessions`). */
export interface ChatSessionSeen {
	provider: string;
	accountId: string | null;
	agentId: string | null;
	sessionId: string | null;
	seq: number;
	/** The plan's phase (`.yard/progress.md`'s `current_phase`) the session started in: a new phase starts a new session. */
	phase?: number | null;
}

/** A `chat.background` entry: the process as the chat shows it, and the kind of turn (and person) that left it. */
export type StoredBackground = ChatBackgroundProcess & { mode: TurnMode; userId: string };

/** What the "Draft monitors" dialog chose: repositories (directory names under `repos/`), kinds, and the person's optional line. */
export interface DraftMonitorsChoice {
	repos: string[];
	kinds: ("flow" | "cron" | "environment")[];
	note?: string;
}

export interface ChatMessageMeta {
	context?: ChatContextRef[];
	/** A user message sent from the "Draft monitors" dialog: a retry gives the agent the same instructions. */
	draftMonitors?: DraftMonitorsChoice;
	/** A user message that named monitors as context (they are in `context` too): a retry names them again. */
	monitorIds?: string[];
	/** A user message that gave stats as context (Insights): a retry gives them again. */
	statIds?: string[];
	allStats?: boolean;
	attachments?: string[];
	activity?: ChatActivity[];
	/** The subagents an agent message's turn handed work to. */
	subagents?: ChatSubagent[];
	questions?: ChatQuestion[];
	actions?: ChatAction[];
	/** Feedback ids sent from this message's actions. */
	feedbackSent?: string[];
	/** Projects created from this message's spec actions, oldest first. */
	specsCreated?: { index: number; containerId: string }[];
	/** Apps saved from this message's app actions, oldest first (saving a card again appends another entry). */
	appsSaved?: { index: number; layer: "workspace" | "project"; containerId: string | null; name: string; savedBy: string; at: string }[];
	/** Indexes of app actions the person skipped. */
	appsSkipped?: number[];
	/** Monitors created from this message's monitor actions, and the indexes skipped. */
	monitorsCreated?: { index: number; monitor: "flow" | "cron" | "environment"; id: string; createdBy: string; at: string }[];
	monitorsSkipped?: number[];
	/** `interrupted`: cut off by its runner going away and not carried on by itself; Resume continues it. `code` / `runnerId`: what stopped a turn before it started (`vault_missing`, …) and the runner it concerns. */
	error?: { message: string; auth: boolean; interrupted?: boolean; accountId?: string; code?: string; runnerId?: string };
	cancelled?: boolean;
	/** Agent messages: the turn they came from (a continuation points its `resumesTurnId` at it). */
	turnId?: string;
	/** Agent messages: what the turn used, as its CLI reported it. */
	turnUsage?: ChatTurnUsage;
	/** Agent messages: the `agent_limit_snapshot` key of the account the turn ran with (never shown). */
	limitsKey?: string;
	agent?: { provider: AgentProvider; model: string | null };
	/** What kind of turn produced or was asked for by this message. */
	mode?: TurnMode;
	/** Agent messages: the steps it proposes (`chat-steps`), as they stand; and what it found (`chat-findings`). */
	steps?: ChatStepRun[];
	findings?: ChatFinding[];
	/** A system line saying another agent or account takes the chat on, told what it has not seen. */
	handoff?: { to: string; messages: number };
	/** A system line for "Ask another agent": its child chat and where it stands. Not told to the first agent. */
	secondOpinion?: { chatId: string; state: "asked" | "answered" | "sent" | "dismissed" };
	/** A system line about a child this chat started. */
	childChat?: { chatId: string; title: string };
	/** That child works on another computer: its live card (plan 20), rewritten as its turns go. */
	remoteSession?: RemoteSessionCard;
	actionVersion?: { actionId: string; versionId: string; title: string; branch: string; files: { path: string; added: number; removed: number }[]; problems: string[] };
	actionRun?: { actionId: string; runId: string; title: string; toolName: string; params: Record<string, string> };
	/** A system line saying an agent-to-agent exchange stopped at the workspace's limit. */
	turnLimit?: number;
	/** A system line saying a rule fell through to the next agent or account, and who was walked past. */
	crewFallthrough?: { to: string; skipped: { name: string; why: "disabled" | "signed_out" | "out_of_usage" | "no_account" }[] };
	/**
	 * A system line Yard posted when it carried a turn on (interrupted, background ended, processes stopped), or an agent
	 * reply cut off and carried on by itself: Retry looks past both.
	 */
	resume?: boolean;
	/** A system line about the project's branches: a push, a pull request opened, merged or closed. */
	git?: ChatGitEvent;
	/** A system line about the runner's load: the turn waits for it, it started, or the workspace was paused or restarted. */
	load?: ChatLoadNotice;
	/** A system line saying the agent account ran out of AI usage: its turns wait until `resetsAt`, or until resumed. */
	usage?: ChatUsageNotice;
	/** A user message pushed into a running turn rather than starting one. */
	steered?: boolean;
	/** Typed into the agent's terminal session rather than sent from the chat; on a system line, about that session. */
	via?: "terminal";
	/** An agent message that is the reply so far of a turn that goes on (a message was steered into it). */
	continued?: boolean;
	/** A system line saying someone other than whoever wrote last carried the chat on, on their own agent account. */
	handover?: { userId: string };
	/** A system line saying the kernel ended a command in the box for memory. Told to the agent in the next turn's history. */
	memory?: ChatMemoryNotice;
	resources?: ChatResourcesNotice;
	/** A system line linking to a follow-up project an agent created from this chat (`yard project create`). */
	followUp?: ChatFollowUp;
	/** A user message another project's agent sent (`yard project message`): that project. */
	fromProject?: ChatProjectRef;
	/** A system line saying an agent of this chat sent a message to another project: which one. */
	sentTo?: ChatProjectRef;
	/** A user message another chat's agent sent (`yard chat message`): that chat. */
	fromChat?: ChatFromChat;
	/** A user message that gave docs as context, or chose a prototype run's preferences: a retry gives them again. */
	contextDocs?: ChatContextDoc[];
	/** Things attached from outside the chat's place, as links: a retry gives them again. */
	contextLinks?: ChatContextLink[];
	/** Things and files given as context (`context`, `contextPaths` of the message): a retry gives them again. */
	given?: ContextEntity[];
	givenPaths?: string[];
	prototypePrefs?: PrototypePrefs;
	/** Agent messages of a turn in the workspace's docs: what it filed into the library's folders. */
	filed?: ChatFiledAction;
}

export type TurnMode = "chat" | "spec-draft" | "implement";

export const chatMessage = pgTable(
	"chat_message",
	{
		id: id("msg"),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		seq: integer("seq").notNull(),
		role: text("role", { enum: ["user", "agent", "system"] }).notNull(),
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		text: text("text").notNull(),
		meta: jsonb("meta").$type<ChatMessageMeta>().notNull().default({}),
		/** Agent messages: the workspace's agent that wrote it, the rule that picked it, and the effort it ran at. */
		workspaceAgentId: text("workspace_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		ruleId: text("rule_id").references((): AnyPgColumn => crewRule.id, { onDelete: "set null" }),
		effort: text("effort"),
		/** An agent-to-agent card: who it is from, and who it is for. */
		fromAgentId: text("from_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		toAgentId: text("to_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("chat_message_seq").on(t.chatId, t.seq)],
);

/** Messages waiting for the agent to be free. Drained first in, first out. */
export const chatQueue = pgTable(
	"chat_queue",
	{
		id: id("que"),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		text: text("text").notNull(),
		mode: text("mode", { enum: ["chat", "spec-draft", "implement"] }).notNull().default("chat"),
		contextBlockIds: jsonb("context_block_ids").$type<string[]>().notNull().default([]),
		/** Context blocks of other tabs than `sheetId`, each read from its own tab's document (`sheetId` null: the first tab). */
		contextBlocks: jsonb("context_blocks").$type<{ sheetId: string | null; blockId: string }[]>().notNull().default([]),
		/** The sheet the message was sent from (its context comes from there); null: the workspace canvas, or a project. */
		sheetId: text("sheet_id"),
		attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
		provider: agentProvider(),
		model: text("model"),
		effort: text("effort"),
		/** Set on an item Yard queued itself to carry on a turn that was cut off: the turn it continues. */
		resumesTurnId: text("resumes_turn_id"),
		/** Held while its agent account is out of AI usage: the `agent_usage_limit` key. Nothing after it in its chat runs meanwhile. */
		heldBy: text("held_by"),
		/** The `item_queue` entry a Start work made this message from (W4); not a foreign key, `item_queue` lives in item.ts. */
		itemQueueId: text("item_queue_id"),
		/** Sent by another project's agent (`yard project message`): that project. A turn it starts never wakes another agent. */
		fromContainerId: text("from_container_id").references(() => container.id, { onDelete: "set null" }),
		/** The page the message was written on, when the agent is told about it: `quick-start`. */
		place: text("place", { enum: ["quick-start"] }),
		/** Sent by another chat's agent (`yard chat message`): that chat. A turn it starts never wakes another chat. */
		fromChat: jsonb("from_chat").$type<ChatFromChat>(),
		/** Where the person was when they sent it (page, item, canvas tab): the prompt says so for this message only. */
		location: jsonb("location").$type<ChatPlace>(),
		/** Sent from the "Draft monitors" dialog: what it chose. The turn's prompt carries the instructions for it; `text` is the one sentence the chat shows. */
		draftMonitors: jsonb("draft_monitors").$type<DraftMonitorsChoice>(),
		/** Monitors named as context without a block ("Ask the agent to check"): their own ids. */
		monitorIds: jsonb("monitor_ids").$type<string[]>().notNull().default([]),
		/** Stats given as context (Insights): their card ids, or every stat the sender may open (`allStats`). */
		statIds: jsonb("stat_ids").$type<string[]>().notNull().default([]),
		allStats: boolean("all_stats").notNull().default(false),
		/** Changes of the review digest (a feature since removed) asked about: no longer written; kept with its data until dropping it is decided. */
		reviewChanges: jsonb("review_changes").$type<{ repo: string; changeId: string }[]>().notNull().default([]),
		/** Docs given as context: each one whole, or only the parts under some of its headings. */
		contextDocs: jsonb("context_docs").$type<ChatContextDoc[]>(),
		/** Unused: extra canvases (sheets) were removed. Kept until a migration drops it. */
		contextCanvases: jsonb("context_canvases").$type<{ sheetId: string }[]>(),
		/** Things attached from outside the chat's place, as links: told to the agent as references. */
		contextLinks: jsonb("context_links").$type<ChatContextLink[]>(),
		/** Things given as context (`ContextEntity`) and files given by their paths: resolved into the files the agent reads. */
		context: jsonb("context").$type<ContextEntity[]>(),
		contextPaths: jsonb("context_paths").$type<string[]>(),
		/** The composer's prototype mode for this run, told to the agent as one line. */
		prototypePrefs: jsonb("prototype_prefs").$type<PrototypePrefs>(),
		/** A project chat: the blocks and repositories linked from the chat since its last message, named to the agent as newly added. */
		added: jsonb("added").$type<{ blockIds: string[]; repos: string[] }>(),
		/** The workspace's agent asked for, the sender's account asked for, and the rule asked for or that picked it. Unset: the resolver chooses when the turn starts. */
		workspaceAgentId: text("workspace_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		accountId: text("account_id").references((): AnyPgColumn => agentAccount.id, { onDelete: "set null" }),
		ruleId: text("rule_id").references((): AnyPgColumn => crewRule.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("chat_queue_chat_idx").on(t.chatId, t.createdAt), index("chat_queue_held_idx").on(t.heldBy)],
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

// The project page's tables were renamed `item_*` with their rows and ids (plan D, DM10); the old names stay until DM44.
/** @deprecated Use `itemRepo`. @alias */
export const containerRepo = itemRepo;
/** @deprecated Use `itemAttachment`. @alias */
export const containerAttachment = itemAttachment;
/** @deprecated Use `itemCriterion`. @alias */
export const containerCriterion = itemCriterion;
/** @deprecated Use `itemCheck`. @alias */
export const containerCheck = itemCheck;
/** @deprecated Use `agentAccountProject` (plan D, DM27). @alias */
export const agentAccountWorkspace = agentAccountProject;

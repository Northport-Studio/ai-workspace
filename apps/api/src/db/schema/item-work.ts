import type { AgentTodo, CriteriaBreakdown, OpenCriterion, ProjectProgress, SetupFailureDetail, SkippedCriterion, UnmanagedWorktree } from "@yard/shared/contract";
import type { ContextManifestEntry } from "@yard/shared/protocol";
import type { Need } from "@yard/shared";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, index, integer, jsonb, pgTable, primaryKey, real, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { agentProvider, createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { chat } from "./chat.ts";
import { repo } from "./github.ts";
import { workspace } from "./project.ts";
import { item } from "./item.ts";
import { runner } from "./machine.ts";

/** An item's work: its box and worktrees (the `container` table), repos, doc edits, attachments, criteria, checks and the merge queue. */

/** `container.review`: the contract's `ProjectReview`, and the diffs it read (a hash) so an unchanged diff is not read twice. */
export type ProjectReviewRow = import("@yard/shared/contract").ProjectReview & { fingerprint: string };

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
		/** Files its diff touches, over every worktree (runner 0.74.1+; 0 until its next measure). */
		filesChanged: integer("files_changed").notNull().default(0),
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
	/** Files the diff touches. Missing on rows measured before runner 0.74.1. */
	files?: number;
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

// The project page's tables were renamed `item_*` with their rows and ids (plan D, DM10); the old names stay until DM44.
/** @deprecated Use `itemRepo`. @alias */
export const containerRepo = itemRepo;
/** @deprecated Use `itemAttachment`. @alias */
export const containerAttachment = itemAttachment;
/** @deprecated Use `itemCriterion`. @alias */
export const containerCriterion = itemCriterion;
/** @deprecated Use `itemCheck`. @alias */
export const containerCheck = itemCheck;

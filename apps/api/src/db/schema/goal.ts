import { GOAL_ITERATION_REASONS, type GoalAlwaysAsk, type GoalContextItem, type GoalCriterion, type GoalDiffLine, type GoalPlan } from "@yard/shared/contract";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";

/**
 * A goal: one sentence an agent carries to the end, through a decision document (goal.md, the doc `docId` of the
 * workspace's own document) and a list of ordinary projects (`container.goalId`). Its agent is the chat `chatId`.
 * Its files are in `goals/<slug>/` of the workspace home, with the design rounds made before stages were dropped.
 */
export const goal = pgTable(
	"goal",
	{
		id: id("gol"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		/** Its directory under `goals/` in the workspace home. Unique in the workspace. */
		slug: text("slug").notNull(),
		title: text("title").notNull(),
		/** The sentence it was set with. */
		statement: text("statement").notNull(),
		autonomy: text("autonomy", { enum: ["ask", "autopilot"] }).notNull().default("ask"),
		alwaysAsk: jsonb("always_ask").$type<GoalAlwaysAsk[]>().notNull().default([]),
		/** @deprecated Read once by the goal backfill, never after; `state` replaces it. Dropped with `goal_stage` in a later release. */
		phase: text("phase", { enum: ["goal", "decisions", "design", "build", "met"] }).notNull().default("decisions"),
		state: text("state", { enum: ["running", "waiting", "paused", "done", "error"] }).notNull().default("running"),
		pausedAt: ts("paused_at"),
		pausedBy: text("paused_by").references(() => user.id, { onDelete: "set null" }),
		/** Why it is paused: a person paused it, or its spend reached `budgetCents` (null while it is not paused). */
		pausedReason: text("paused_reason", { enum: ["person", "budget"] }),
		/** What its agents may spend in all, in US cents (the sum `Goals.usage` reads); null: no limit. */
		budgetCents: integer("budget_cents"),
		chatId: text("chat_id"),
		docId: text("doc_id"),
		/** The pinned repositories it builds in, each at a branch (null: the workspace's). */
		repos: jsonb("repos").$type<{ repoId: string; branch: string | null }[]>().notNull().default([]),
		health: text("health", { enum: ["on-track", "at-risk", "off-track"] }),
		healthText: text("health_text"),
		healthAt: ts("health_at"),
		/** @deprecated Unread since the goal backfill, dropped with `goal_stage` in a later release (as are the next two). */
		designRound: integer("design_round").notNull().default(0),
		designKeptAt: ts("design_kept_at"),
		designRoundAt: ts("design_round_at"),
		/** Iterations in a row that changed nothing: at `MAX_STALLS` the driver stops and the goal reads as an error. */
		stalls: integer("stalls").notNull().default(0),
		/** New work pauses at this many items to review (projects ready to merge, plans to approve, open decisions). */
		reviewCap: integer("review_cap").notNull().default(8),
		/** Projects at work at the same time. */
		concurrency: integer("concurrency").notNull().default(3),
		/** Things given to the goal, each kept as live, a copy, a link or at a commit. */
		context: jsonb("context").$type<GoalContextItem[]>(),
		/** The doc side of the board. */
		boardDocOn: boolean("board_doc_on").notNull().default(false),
		/** When its stages became projects (`backfillGoals`); a goal with this set is never converted again. */
		backfilledAt: ts("backfilled_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		closedAt: ts("closed_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("goal_slug_idx").on(t.workspaceId, t.slug), index("goal_chat_idx").on(t.chatId)],
);

/**
 * @deprecated A stage of a goal's old plan. Read only by the goal backfill, dropped in a later release, so the data can
 * be recovered until then.
 */
export const goalStage = pgTable(
	"goal_stage",
	{
		id: id("gst"),
		goalId: text("goal_id")
			.notNull()
			.references(() => goal.id, { onDelete: "cascade" }),
		/** 1-based place in the plan. */
		index: integer("index").notNull(),
		title: text("title").notNull(),
		criteria: jsonb("criteria").$type<GoalCriterion[]>().notNull().default([]),
		state: text("state", { enum: ["planned", "building", "paused", "done", "rolled-back"] }).notNull().default("planned"),
		containerId: text("container_id").references(() => container.id, { onDelete: "set null" }),
		/** The checkpoint: a tag on the commit the stage ended on. */
		tag: text("tag"),
		commit: text("commit"),
		doneAt: ts("done_at"),
		pausedAtStep: integer("paused_at_step"),
		createdAt: createdAt(),
	},
	(t) => [index("goal_stage_goal_idx").on(t.goalId, t.index)],
);

/** A change the goal's agent made from a chat message that the person can undo: a plan change, or a section of goal.md. */
export const goalChange = pgTable(
	"goal_change",
	{
		id: id("gch"),
		goalId: text("goal_id")
			.notNull()
			.references(() => goal.id, { onDelete: "cascade" }),
		/** The agent message of the turn that made it; null when it is not known (made outside a turn). */
		chatMessageId: text("chat_message_id"),
		/** The turn that made it: the agent message is matched to it when the turn ends. */
		turnId: text("turn_id"),
		kind: text("kind", { enum: ["plan", "section"] }).notNull(),
		summary: text("summary").notNull(),
		diff: jsonb("diff").$type<GoalDiffLine[]>().notNull().default([]),
		/** `plan`: the plan before the change. `section`: the heading of the section added. */
		undo: jsonb("undo").$type<{ plan?: GoalPlan; heading?: string }>().notNull(),
		undoneAt: ts("undone_at"),
		createdAt: createdAt(),
	},
	(t) => [index("goal_change_goal_idx").on(t.goalId)],
);

/**
 * An iteration of a goal: one step the goal driver took it on, from what woke it (`reason`) to how its turn ended. A
 * wake of the goal's agent is a turn (`turnId`); a project the driver queued itself has none.
 */
export const goalIteration = pgTable(
	"goal_iteration",
	{
		id: id("git"),
		goalId: text("goal_id")
			.notNull()
			.references(() => goal.id, { onDelete: "cascade" }),
		/** 1-based, per goal. */
		index: integer("index").notNull(),
		reason: text("reason", { enum: GOAL_ITERATION_REASONS }).notNull(),
		/** What changed, in a sentence ("The project foundation finished"). */
		detail: text("detail"),
		/** The project it is about: a project finished is told once, a project stuck once per stop. */
		containerId: text("container_id"),
		/** @deprecated Kept for iterations from before the backfill; later ones hold the derived value. */
		phase: text("phase", { enum: ["goal", "decisions", "design", "build", "met"] }).notNull(),
		turnId: text("turn_id"),
		/** The goal as it stood when the iteration started (`goalFingerprint`): its end compares to it for `no-change`. */
		fingerprint: text("fingerprint"),
		/** What the turn did, from its agent message. */
		summary: text("summary"),
		startedAt: ts("started_at").notNull().defaultNow(),
		endedAt: ts("ended_at"),
		outcome: text("outcome", { enum: ["progress", "waiting", "no-change", "error"] }),
	},
	(t) => [index("goal_iteration_goal_idx").on(t.goalId, t.index), index("goal_iteration_turn_idx").on(t.turnId)],
);

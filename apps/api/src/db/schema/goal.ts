import type { GoalAlwaysAsk, GoalCriterion, GoalDiffLine, GoalPlan } from "@yard/shared/contract";
import { index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";

/**
 * A goal: one sentence an agent carries to the end, through a decision document (goal.md, the doc `docId` of the board
 * `boardId`), a design, and a build in stages (`goal_stage`), each an ordinary project. Its agent is the chat `chatId`.
 * Its files (the design, the plan's history) are in `goals/<slug>/` of the workspace home.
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
		phase: text("phase", { enum: ["goal", "decisions", "design", "build", "met"] }).notNull().default("decisions"),
		state: text("state", { enum: ["running", "waiting", "paused", "done", "error"] }).notNull().default("running"),
		pausedAt: ts("paused_at"),
		pausedBy: text("paused_by").references(() => user.id, { onDelete: "set null" }),
		chatId: text("chat_id"),
		boardId: text("board_id"),
		docId: text("doc_id"),
		/** The pinned repositories it builds in, each at a branch (null: the workspace's). */
		repos: jsonb("repos").$type<{ repoId: string; branch: string | null }[]>().notNull().default([]),
		health: text("health", { enum: ["on-track", "at-risk", "off-track"] }),
		healthText: text("health_text"),
		healthAt: ts("health_at"),
		designRound: integer("design_round").notNull().default(0),
		designKeptAt: ts("design_kept_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		closedAt: ts("closed_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("goal_slug_idx").on(t.workspaceId, t.slug), index("goal_chat_idx").on(t.chatId)],
);

/** A stage of a goal's plan: what it builds (its criteria) and, once started, the project that builds it. */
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

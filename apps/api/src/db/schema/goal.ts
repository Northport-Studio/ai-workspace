import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";

/**
 * A goal: one sentence an agent carries to the end, through a decision document (goal.md, the doc `docId` of the
 * workspace's own document) and a list of ordinary projects (`container.goalId`). Its agent is the chat `chatId`.
 * Its files are in `goals/<slug>/` of the workspace home. Goals were removed: nothing writes these rows any more, and
 * only a goal's title, slug, state and chat are still read (the chat list and links).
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
		alwaysAsk: jsonb("always_ask").$type<string[]>().notNull().default([]),
		state: text("state", { enum: ["running", "waiting", "paused", "done", "error"] }).notNull().default("running"),
		pausedAt: ts("paused_at"),
		pausedBy: text("paused_by").references(() => user.id, { onDelete: "set null" }),
		/** Why it is paused: a person paused it, or its spend reached `budgetCents` (null while it is not paused). */
		pausedReason: text("paused_reason", { enum: ["person", "budget"] }),
		/** What its agents may spend in all, in US cents; null: no limit. */
		budgetCents: integer("budget_cents"),
		chatId: text("chat_id"),
		docId: text("doc_id"),
		/** The pinned repositories it builds in, each at a branch (null: the workspace's). */
		repos: jsonb("repos").$type<{ repoId: string; branch: string | null }[]>().notNull().default([]),
		health: text("health", { enum: ["on-track", "at-risk", "off-track"] }),
		healthText: text("health_text"),
		healthAt: ts("health_at"),
		/** Iterations in a row that changed nothing. */
		stalls: integer("stalls").notNull().default(0),
		/** New work paused at this many items to review (projects ready to merge, plans to approve, open decisions). */
		reviewCap: integer("review_cap").notNull().default(8),
		/** Projects at work at the same time. */
		concurrency: integer("concurrency").notNull().default(3),
		/** Things given to the goal, each kept as live, a copy, a link or at a commit. */
		context: jsonb("context").$type<unknown[]>(),
		/** The doc side of the board. */
		boardDocOn: boolean("board_doc_on").notNull().default(false),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		closedAt: ts("closed_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("goal_slug_idx").on(t.workspaceId, t.slug), index("goal_chat_idx").on(t.chatId)],
);

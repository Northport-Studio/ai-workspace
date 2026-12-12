import { date, index, integer, jsonb, pgTable, smallint, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";
import type { TaskAgent } from "@yard/shared/contract";

/** A named key date of a cycle or event: COB, Onward, Code freeze, End, or any other. */
export interface Milestone {
	label: string;
	/** `YYYY-MM-DD`. */
	on: string;
}

/**
 * Plan: cycles of weeks (or events: the same row with `kind = event`, for a launch or an offsite), goals per area
 * within a cycle, and tasks. A task has a short number per workspace (`T-42`) that mentions use.
 */
export const cycle = pgTable(
	"cycle",
	{
		id: id("cyc"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["cycle", "event"] })
			.notNull()
			.default("cycle"),
		name: text("name").notNull(),
		startsOn: date("starts_on").notNull(),
		endsOn: date("ends_on").notNull(),
		milestones: jsonb("milestones").$type<Milestone[]>().notNull().default([]),
		briefDocId: text("brief_doc_id"),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
		archivedAt: ts("archived_at"),
	},
	(t) => [index("cycle_ws_idx").on(t.workspaceId, t.startsOn)],
);

/** A goal of an area (Frontend, Backend, Design…) within a cycle; its tasks count towards its progress. */
export const cycleGoal = pgTable(
	"cycle_goal",
	{
		id: id("cgl"),
		cycleId: text("cycle_id")
			.notNull()
			.references(() => cycle.id, { onDelete: "cascade" }),
		area: text("area").notNull(),
		title: text("title").notNull(),
		driverId: text("driver_id").references(() => user.id, { onDelete: "set null" }),
		contributorIds: text("contributor_ids").array().notNull().default([]),
		informedIds: text("informed_ids").array().notNull().default([]),
		effort: smallint("effort"),
		impact: smallint("impact"),
		position: integer("position").notNull(),
	},
	(t) => [index("cycle_goal_cycle_idx").on(t.cycleId, t.position)],
);

/** A piece of work. Without a cycle it is in the Backlog; `planned_on` places it in a week of its cycle. */
export const task = pgTable(
	"task",
	{
		id: id("tsk"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		number: integer("number").notNull(),
		title: text("title").notNull(),
		body: text("body"),
		status: text("status", { enum: ["todo", "doing", "review", "done", "dropped"] })
			.notNull()
			.default("todo"),
		assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
		cycleId: text("cycle_id").references(() => cycle.id, { onDelete: "set null" }),
		cycleGoalId: text("cycle_goal_id").references(() => cycleGoal.id, { onDelete: "set null" }),
		area: text("area"),
		plannedOn: date("planned_on"),
		dueOn: date("due_on"),
		effort: smallint("effort"),
		impact: smallint("impact"),
		containerId: text("container_id").references(() => container.id, { onDelete: "set null" }),
		/** Who works it: a workspace agent or a crew rule, and whether to start it once one is free. Null: nobody yet. */
		agent: jsonb("agent").$type<TaskAgent>(),
		/** The doc its description is kept in (a doc of its workspace's document); null until the description is first edited. */
		docId: text("doc_id"),
		/** Repositories named on it; empty: worked out from its description and context when work starts. */
		repoIds: text("repo_ids").array().notNull().default([]),
		position: integer("position").notNull(),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
		doneAt: ts("done_at"),
	},
	(t) => [uniqueIndex("task_ws_number_unique").on(t.workspaceId, t.number), index("task_cycle_idx").on(t.cycleId), index("task_assignee_idx").on(t.assigneeId)],
);

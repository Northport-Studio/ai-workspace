import type { Phase, PhaseTemplate } from "@yard/shared/contract";
import { boolean, date, index, integer, jsonb, pgTable, smallint, text, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { container } from "./agent.ts";
import { user } from "./auth.ts";
import { workspace } from "./workspace.ts";

/**
 * How a workspace's cycles repeat (`@yard/shared/plan` turns it into dates). At most one per workspace; without one,
 * cycles are made by hand.
 */
export const planSchedule = pgTable("plan_schedule", {
	workspaceId: text("workspace_id")
		.primaryKey()
		.references(() => workspace.id, { onDelete: "cascade" }),
	cadence: text("cadence", { enum: ["weekly", "monthly_date", "monthly_weekday"] }).notNull(),
	every: smallint("every").notNull().default(1),
	/** 1–7, Monday is 1. */
	weekday: smallint("weekday"),
	monthDay: smallint("month_day"),
	/** 1–4, or -1 for the last. */
	nth: smallint("nth"),
	anchorOn: date("anchor_on").notNull(),
	nameStyle: text("name_style", { enum: ["number", "dates"] })
		.notNull()
		.default("number"),
	nextNumber: integer("next_number").notNull().default(1),
	unfinished: text("unfinished", { enum: ["roll", "backlog", "keep"] })
		.notNull()
		.default("roll"),
	phaseTemplate: jsonb("phase_template").$type<PhaseTemplate[]>().notNull().default([]),
	/** Who set it last: the maker of the cycles it creates. */
	updatedBy: text("updated_by")
		.notNull()
		.references(() => user.id),
	updatedAt: ts("updated_at").notNull().defaultNow(),
});

/**
 * Plan: cycles (made by the schedule, or by hand; or events: the same row with `kind = event`, for a launch or an
 * offsite), goals per area within a cycle, and tasks. A task has a short number per workspace (`T-42`) that
 * mentions use.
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
		/** Scheduled cycles: 24 in "Cycle 24". */
		number: integer("number"),
		/** Made by the schedule: a change of schedule may redraw it while it has not started. */
		scheduled: boolean("scheduled").notNull().default(false),
		startsOn: date("starts_on").notNull(),
		endsOn: date("ends_on").notNull(),
		/** Phases (ranges) and points (a day, maybe a time) the team defined. */
		phases: jsonb("phases").$type<Phase[]>().notNull().default([]),
		/** Its open tasks were moved on when it ended; keeps that from happening twice. */
		rolledOverAt: ts("rolled_over_at"),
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

/** A piece of work. Without a cycle it is in the Backlog. `planned_on` (a week of its cycle) is no longer written. */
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
		/** The cycle it rolled over from, until a person moves it. */
		rolledFromCycleId: text("rolled_from_cycle_id").references((): AnyPgColumn => cycle.id, { onDelete: "set null" }),
		rolledCount: smallint("rolled_count").notNull().default(0),
		position: integer("position").notNull(),
		createdBy: text("created_by")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
		doneAt: ts("done_at"),
	},
	(t) => [uniqueIndex("task_ws_number_unique").on(t.workspaceId, t.number), index("task_cycle_idx").on(t.cycleId), index("task_assignee_idx").on(t.assigneeId)],
);

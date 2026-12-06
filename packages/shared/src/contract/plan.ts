import { z } from "zod";

/**
 * Plan: cycles (made by the workspace's schedule, or by hand) and events, goals per area, and tasks. A task is
 * `T-<number>` in mentions (`[[task:tsk_…]](T-42)`). Dates are `YYYY-MM-DD`, counted in UTC.
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A date: YYYY-MM-DD.");
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time: HH:MM.");

/** A phase (a range of days) or a point (one day, with an optional time) of a cycle. The team names them; none are built in. */
export const Phase = z
	.object({
		id: z.string().min(1).max(40),
		kind: z.enum(["phase", "point"]),
		name: z.string().trim().min(1).max(60),
		/** A phase's first day, or a point's day. */
		from: Day,
		/** A phase's last day (inclusive). */
		to: Day.optional(),
		/** A point's time. */
		at: Time.optional(),
	})
	.meta({ id: "Phase" });
export type Phase = z.infer<typeof Phase>;

/** A phase or point by day of the cycle (1 is its first day), copied into every new cycle. */
export const PhaseTemplate = z
	.object({
		kind: z.enum(["phase", "point"]),
		name: z.string().trim().min(1).max(60),
		fromDay: z.number().int().min(1).max(400),
		toDay: z.number().int().min(1).max(400).optional(),
		at: Time.optional(),
	})
	.meta({ id: "PhaseTemplate" });
export type PhaseTemplate = z.infer<typeof PhaseTemplate>;

/**
 * How cycles repeat. `weekly`: on `weekday`, every `every` weeks counted from `anchorOn`. `monthly_date`: on
 * `monthDay` (clamped to the month's last day). `monthly_weekday`: on the `nth` `weekday` of the month (-1 is the
 * last). Monthly cadences repeat every `every` months counted from `anchorOn`'s month.
 */
export const ScheduleRule = z
	.object({
		cadence: z.enum(["weekly", "monthly_date", "monthly_weekday"]),
		every: z.number().int().min(1).max(12).default(1),
		/** 1–7, Monday is 1. */
		weekday: z.number().int().min(1).max(7).nullable().default(null),
		monthDay: z.number().int().min(1).max(31).nullable().default(null),
		nth: z
			.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)])
			.nullable()
			.default(null),
		anchorOn: Day,
	})
	.refine((r) => r.cadence === "monthly_date" || r.weekday !== null, { message: "Pick a day of the week.", path: ["weekday"] })
	.refine((r) => r.cadence !== "monthly_date" || r.monthDay !== null, { message: "Pick a day of the month.", path: ["monthDay"] })
	.refine((r) => r.cadence !== "monthly_weekday" || r.nth !== null, { message: "Pick which week of the month.", path: ["nth"] })
	.meta({ id: "ScheduleRule" });
export type ScheduleRule = z.infer<typeof ScheduleRule>;

export const CycleNameStyle = z.enum(["number", "dates"]).meta({ id: "CycleNameStyle" });
export type CycleNameStyle = z.infer<typeof CycleNameStyle>;
/** What happens to a cycle's open tasks when it ends: on to the next cycle, back to the Backlog, or nothing. */
export const UnfinishedPolicy = z.enum(["roll", "backlog", "keep"]).meta({ id: "UnfinishedPolicy" });
export type UnfinishedPolicy = z.infer<typeof UnfinishedPolicy>;

/** A cycle a schedule would make. */
export const CyclePreview = z.object({ name: z.string(), startsOn: Day, endsOn: Day }).meta({ id: "CyclePreview" });
export type CyclePreview = z.infer<typeof CyclePreview>;

export const PlanScheduleBody = z
	.object({
		rule: ScheduleRule,
		nameStyle: CycleNameStyle.default("number"),
		unfinished: UnfinishedPolicy.default("roll"),
		phaseTemplate: z.array(PhaseTemplate).max(30).default([]),
		/** The number the next cycle made gets; left out, it carries on from the last one. */
		nextNumber: z.number().int().min(1).max(100_000).optional(),
	})
	.meta({ id: "PlanScheduleBody" });
export type PlanScheduleBody = z.infer<typeof PlanScheduleBody>;
export const PreviewScheduleBody = z.object({ rule: ScheduleRule, nameStyle: CycleNameStyle.default("number") }).meta({ id: "PreviewScheduleBody" });

export const PlanScheduleDto = z
	.object({
		rule: ScheduleRule,
		nameStyle: CycleNameStyle,
		unfinished: UnfinishedPolicy,
		phaseTemplate: z.array(PhaseTemplate),
		/** The number the next cycle made gets. */
		nextNumber: z.number().int(),
		/** "Every 2 weeks, starting Monday". */
		summary: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "PlanSchedule" });
export type PlanScheduleDto = z.infer<typeof PlanScheduleDto>;
/** The schedule (null without one) and the next three cycles it makes. */
export const PlanScheduleView = z.object({ schedule: PlanScheduleDto.nullable(), preview: z.array(CyclePreview) }).meta({ id: "PlanScheduleView" });
export type PlanScheduleView = z.infer<typeof PlanScheduleView>;
export const CyclePreviewList = z.object({ cycles: z.array(CyclePreview), summary: z.string() }).meta({ id: "CyclePreviewList" });
export type CyclePreviewList = z.infer<typeof CyclePreviewList>;

export const TaskStatus = z.enum(["todo", "doing", "review", "done", "dropped"]).meta({ id: "TaskStatus" });
export type TaskStatus = z.infer<typeof TaskStatus>;
export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
	{ id: "todo", label: "To do" },
	{ id: "doing", label: "Doing" },
	{ id: "review", label: "In review" },
	{ id: "done", label: "Done" },
	{ id: "dropped", label: "Dropped" },
];
export const PlanPerson = z.object({ id: z.string(), name: z.string() });
/** A cycle as a task names it: where it rolled over from. */
export const CycleRef = z.object({ id: z.string(), name: z.string(), number: z.number().int().nullable() }).meta({ id: "CycleRef" });
const Score = z.number().int().min(1).max(5);

export const CycleGoalDto = z
	.object({
		id: z.string(),
		cycleId: z.string(),
		area: z.string(),
		title: z.string(),
		driver: PlanPerson.nullable(),
		contributors: z.array(PlanPerson),
		informed: z.array(PlanPerson),
		effort: Score.nullable(),
		impact: Score.nullable(),
		position: z.number().int(),
		/** Its tasks: done, and all but dropped. */
		done: z.number().int(),
		all: z.number().int(),
	})
	.meta({ id: "CycleGoal" });
export type CycleGoalDto = z.infer<typeof CycleGoalDto>;

export const CycleDto = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		kind: z.enum(["cycle", "event"]),
		name: z.string(),
		/** Scheduled cycles: 24 in "Cycle 24". */
		number: z.number().int().nullable(),
		/** Made by the workspace's schedule. */
		scheduled: z.boolean(),
		startsOn: Day,
		endsOn: Day,
		phases: z.array(Phase),
		/** Its open tasks were moved on when it ended. */
		rolledOverAt: z.string().nullable(),
		/** Tasks that rolled over into it and are still here, and the cycle they came from. */
		rolledIn: z.object({ count: z.number().int(), from: CycleRef }).nullable(),
		briefDocId: z.string().nullable(),
		goals: z.array(CycleGoalDto),
		done: z.number().int(),
		all: z.number().int(),
		archivedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "Cycle" });
export type CycleDto = z.infer<typeof CycleDto>;

export const TaskPull = z.object({ number: z.number().int(), url: z.string(), state: z.enum(["open", "closed", "merged"]) }).meta({ id: "TaskPull" });
/** The project doing a task: its status (`ready`, `done`…), what its agent is doing, and its pull requests. */
export const TaskProject = z.object({ id: z.string(), slug: z.string(), title: z.string(), status: z.string(), agentState: z.string(), pulls: z.array(TaskPull) }).meta({ id: "TaskProject" });
export const TaskDto = z
	.object({
		id: z.string(),
		number: z.number().int(),
		/** `T-42`. */
		ref: z.string(),
		title: z.string(),
		body: z.string().nullable(),
		status: TaskStatus,
		assignee: PlanPerson.nullable(),
		cycleId: z.string().nullable(),
		cycleGoalId: z.string().nullable(),
		area: z.string().nullable(),
		plannedOn: Day.nullable(),
		dueOn: Day.nullable(),
		effort: Score.nullable(),
		impact: Score.nullable(),
		/** The cycle it rolled over from, until a person moves it. */
		rolledFrom: CycleRef.nullable(),
		/** How many times it has rolled over. */
		rolledCount: z.number().int(),
		/** The project doing it, with its state. */
		project: TaskProject.nullable(),
		position: z.number().int(),
		createdBy: PlanPerson,
		createdAt: z.string(),
		doneAt: z.string().nullable(),
	})
	.meta({ id: "Task" });
export type TaskDto = z.infer<typeof TaskDto>;

export const CreateCycleBody = z
	.object({
		kind: z.enum(["cycle", "event"]).default("cycle"),
		name: z.string().trim().min(1).max(120),
		startsOn: Day,
		endsOn: Day,
		/** Left out: the schedule's phase template, or none. */
		phases: z.array(Phase).max(30).optional(),
		briefDocId: z.string().nullable().optional(),
	})
	.refine((body) => body.endsOn >= body.startsOn, { message: "A cycle ends on or after it starts.", path: ["endsOn"] })
	.meta({ id: "CreateCycleBody" });
export const UpdateCycleBody = z
	.object({
		name: z.string().trim().min(1).max(120),
		startsOn: Day,
		endsOn: Day,
		phases: z.array(Phase).max(30),
		/** Save the cycle's phases as the schedule's template, by day of the cycle. */
		saveAsTemplate: z.boolean(),
		briefDocId: z.string().nullable(),
		archived: z.boolean(),
	})
	.partial()
	.meta({ id: "UpdateCycleBody" });
/** How many tasks an undo moved back. */
export const UndoRolloverResult = z.object({ moved: z.number().int() }).meta({ id: "UndoRolloverResult" });

export const GoalBody = z
	.object({
		area: z.string().trim().min(1).max(60),
		title: z.string().trim().min(1).max(200),
		driverId: z.string().nullable(),
		contributorIds: z.array(z.string()).max(50),
		informedIds: z.array(z.string()).max(50),
		effort: Score.nullable(),
		impact: Score.nullable(),
	})
	.partial()
	.meta({ id: "GoalBody" });
export const ReorderBody = z.object({ ids: z.array(z.string()).min(1).max(500) }).meta({ id: "ReorderBody" });

export const CreateTaskBody = z
	.object({
		title: z.string().trim().min(1).max(300),
		body: z.string().max(40_000).optional(),
		status: TaskStatus.optional(),
		assigneeId: z.string().nullable().optional(),
		cycleId: z.string().nullable().optional(),
		cycleGoalId: z.string().nullable().optional(),
		area: z.string().max(60).nullable().optional(),
		plannedOn: Day.nullable().optional(),
		dueOn: Day.nullable().optional(),
		effort: Score.nullable().optional(),
		impact: Score.nullable().optional(),
	})
	.meta({ id: "CreateTaskBody" });
export const UpdateTaskBody = z
	.object({
		title: z.string().trim().min(1).max(300),
		body: z.string().max(40_000).nullable(),
		status: TaskStatus,
		assigneeId: z.string().nullable(),
		cycleId: z.string().nullable(),
		cycleGoalId: z.string().nullable(),
		area: z.string().max(60).nullable(),
		plannedOn: Day.nullable(),
		dueOn: Day.nullable(),
		effort: Score.nullable(),
		impact: Score.nullable(),
		/** The project started from this task: links them (`started_from`). */
		containerId: z.string().nullable(),
		position: z.number().int(),
	})
	.partial()
	.meta({ id: "UpdateTaskBody" });
export const TaskList = z.object({ tasks: z.array(TaskDto) }).meta({ id: "TaskList" });
export type TaskList = z.infer<typeof TaskList>;
export const CycleList = z.object({ cycles: z.array(CycleDto) }).meta({ id: "CycleList" });
export type CycleList = z.infer<typeof CycleList>;

/** A pasted sprint sheet (CSV or TSV) with a header row. Columns are matched by name: area, goal, driver, contributors, informed, effort, impact; any other column holding a date becomes a point of the cycle. */
export const ImportCycleBody = z
	.object({
		name: z.string().trim().min(1).max(120),
		startsOn: Day,
		endsOn: Day,
		kind: z.enum(["cycle", "event"]).default("cycle"),
		text: z.string().min(1).max(200_000),
	})
	.meta({ id: "ImportCycleBody" });

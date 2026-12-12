import { z } from "zod";

/**
 * Plan: cycles of weeks and events, goals per area, and tasks. A task is `T-<number>` in mentions
 * (`[[task:tsk_…]](T-42)`). Dates are `YYYY-MM-DD`.
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A date: YYYY-MM-DD.");

export const Milestone = z.object({ label: z.string().trim().min(1).max(60), on: Day }).meta({ id: "Milestone" });
export type Milestone = z.infer<typeof Milestone>;
/** The key dates a new cycle starts with. */
export const MILESTONE_TEMPLATE = ["COB", "Onward", "Code freeze", "End"] as const;

/** The template's dates for a cycle: COB and Onward on its first day, Code freeze two days before its end, End on its last. */
export function templateMilestones(startsOn: string, endsOn: string): Milestone[] {
	const freeze = new Date(`${endsOn}T00:00:00Z`);
	freeze.setUTCDate(freeze.getUTCDate() - 2);
	const freezeOn = freeze.toISOString().slice(0, 10);
	return [
		{ label: "COB", on: startsOn },
		{ label: "Onward", on: startsOn },
		{ label: "Code freeze", on: freezeOn < startsOn ? startsOn : freezeOn },
		{ label: "End", on: endsOn },
	];
}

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
		startsOn: Day,
		endsOn: Day,
		milestones: z.array(Milestone),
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
/**
 * Who a task is handed to: one workspace agent (`agentId`) or a crew rule (`ruleId`), never both. `whenFree` starts it
 * once one of them is free (a mod's dispatcher does it, by `core.task.start`); `flow` is how it starts.
 */
export const TaskAgent = z
	.object({
		agentId: z.string().max(64).optional(),
		ruleId: z.string().max(64).optional(),
		whenFree: z.boolean().optional(),
		flow: z.enum(["spec", "direct"]).optional(),
		/** The model the agent works with (`opus-5.5`, `gpt-5-codex`, a local model's name); unset: the agent's own default. */
		model: z.string().trim().min(1).max(80).optional(),
		/** The machine it runs on (a workspace runner's id); unset: the workspace's own machine. */
		runnerId: z.string().max(64).optional(),
	})
	.refine((a) => !(a.agentId && a.ruleId), { message: "An agent or a rule, not both." })
	.meta({ id: "TaskAgent" });
export type TaskAgent = z.infer<typeof TaskAgent>;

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
		/** The project doing it, with its state. */
		project: TaskProject.nullable(),
		/** The agent or rule it is handed to. */
		agent: TaskAgent.nullable(),
		/** The doc holding its description, once made; its text is then the task's text. */
		docId: z.string().nullable(),
		/** Repositories named on it; none: worked out from its description and context when work starts. */
		repoIds: z.array(z.string()),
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
		/** Left out: the template (COB, Onward, Code freeze, End). */
		milestones: z.array(Milestone).max(20).optional(),
		briefDocId: z.string().nullable().optional(),
	})
	.refine((body) => body.endsOn >= body.startsOn, { message: "A cycle ends on or after it starts.", path: ["endsOn"] })
	.meta({ id: "CreateCycleBody" });
export const UpdateCycleBody = z
	.object({ name: z.string().trim().min(1).max(120), startsOn: Day, endsOn: Day, milestones: z.array(Milestone).max(20), briefDocId: z.string().nullable(), archived: z.boolean() })
	.partial()
	.meta({ id: "UpdateCycleBody" });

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

const TaskDocId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a doc id");
const TaskRepoIds = z.array(z.string().min(1).max(64)).max(20);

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
		agent: TaskAgent.nullable().optional(),
		docId: TaskDocId.nullable().optional(),
		repoIds: TaskRepoIds.optional(),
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
		agent: TaskAgent.nullable(),
		/** Links the description doc: only while none is linked, or the same one again. */
		docId: TaskDocId.nullable(),
		repoIds: TaskRepoIds,
		position: z.number().int(),
	})
	.partial()
	.meta({ id: "UpdateTaskBody" });
export const TaskList = z.object({ tasks: z.array(TaskDto) }).meta({ id: "TaskList" });
export type TaskList = z.infer<typeof TaskList>;
export const CycleList = z.object({ cycles: z.array(CycleDto) }).meta({ id: "CycleList" });
export type CycleList = z.infer<typeof CycleList>;

/** A pasted sprint sheet (CSV or TSV) with a header row. Columns are matched by name: area, goal, driver, contributors, informed, effort, impact, and key dates by their label. */
export const ImportCycleBody = z
	.object({
		name: z.string().trim().min(1).max(120),
		startsOn: Day,
		endsOn: Day,
		kind: z.enum(["cycle", "event"]).default("cycle"),
		text: z.string().min(1).max(200_000),
	})
	.meta({ id: "ImportCycleBody" });

/*
 * How far a project is and what its agent is doing, in the words the sidebar, the toolbar and the canvas card use.
 * Plain logic, so it can be tested on its own.
 */
import { tallySteps, type ProgressStepStatus, type StepTally } from "@yard/shared";
import { isTestCommand, testRunLabel, testRunsCaption, testRunsFailing, unwrapCommand } from "@yard/shared/tests";
import type { components } from "@yard/shared/client";
import { openCriteriaCount, shipState, type ContainerShip, type ContainerStatusCriteria } from "@yard/shared/ui/app/container-status.ts";
import { progressText } from "@yard/shared/ui/container/plan-bar.ts";
import { stepText, workingLine } from "./working-steps.ts";

type ContainerDto = components["schemas"]["Container"];
export type TestRunDto = components["schemas"]["TestRun"];
type BackgroundDto = components["schemas"]["ChatBackgroundProcess"];

/** One step of a project's plan, whichever list it comes from. */
export interface PlanStep {
	text: string;
	status: ProgressStepStatus;
}

/**
 * A project's plan and how far it is: the one place that picks the list and counts it. The sidebar row, the Progress
 * card, the plan under the opened spec and the working strip all read this, so they show the same numbers.
 */
export interface ProjectPlan extends StepTally {
	/** The agent's progress file (`.yard/progress.md`), else its CLI's task list. */
	source: "file" | "plan";
	/** What is counted, as the source calls it. */
	unit: "steps" | "tasks";
	/** The progress file says the agent is blocked (`state: blocked`, or a step marked `[!]`): the bar turns yellow. */
	stuck: boolean;
	steps: PlanStep[];
}

const TODO_STATUS = { completed: "done", in_progress: "in_progress", pending: "pending" } as const;

/** The project's plan: the steps of its progress file across all phases, else the agent's task list. Null without either. */
export function projectPlan(container: Pick<ContainerDto, "progress" | "plan">): ProjectPlan | null {
	const filed = container.progress?.phases.flatMap((phase) => phase.steps) ?? [];
	if (filed.length > 0) {
		const tally = tallySteps(filed);
		return { ...tally, source: "file", unit: "steps", stuck: container.progress!.state === "blocked" || tally.blocked > 0, steps: filed.map((step) => ({ text: step.text, status: step.status })) };
	}
	const steps = (container.plan ?? []).map((step): PlanStep => ({ text: stepText(step), status: TODO_STATUS[step.status] ?? "pending" }));
	return steps.length > 0 ? { ...tallySteps(steps), source: "plan", unit: "tasks", stuck: false, steps } : null;
}

/** The step the work is at, of how many: the first one not done ("3 of 5"). Null without a plan, or once every step is done. */
export function planStep(plan: ProjectPlan | null): { at: number; of: number } | null {
	if (!plan || plan.total === 0 || plan.done >= plan.total) return null;
	return { at: plan.done + 1, of: plan.total };
}

/** The work waits on a person: the agent asked a question, or its progress file says it is blocked. The bar is yellow meanwhile. */
export const planWaits = (container: Pick<ContainerDto, "agentState">, plan: ProjectPlan | null): boolean => container.agentState === "awaiting_input" || !!plan?.stuck;

/** The plan's count in a row's words: "5/12 steps done, 3 in progress". */
export const planLine = (plan: ProjectPlan): string => progressText({ done: plan.done, active: plan.active, total: plan.total }, plan.unit, true);

/** The steps being worked on, as one line ("Stored width, Journeys, Docs"), else the first one not done. */
export function planCurrent(plan: ProjectPlan): string | null {
	return workingLine(plan.steps.filter((step) => step.status === "in_progress").map((step) => step.text)) ?? plan.steps.find((step) => step.status !== "done")?.text ?? null;
}

/**
 * What the agent is doing right now, as one line: the step it is on, else the task of its plan it works at,
 * else nothing. The spec page, the toolbar and the canvas block show this line; the sidebar row shows `workingCaption()`.
 */
export function activityLine(container: ContainerDto): string | null {
	if (container.agentState !== "running") return null;
	if (container.activity?.text) return container.activity.text;
	const plan = projectPlan(container);
	const filed = plan?.source === "file" ? planCurrent(plan) : null;
	return filed || workingLine((container.plan ?? []).filter((step) => step.status === "in_progress").map(stepText));
}

/**
 * The agent is at work on the project: a turn of its own runs, or work it left running in the box still does.
 * Neither reads as stopped, and nothing is merged or closed meanwhile.
 */
export function agentAtWork(container: ContainerDto): boolean {
	return container.agentState === "running" || container.agentState === "background";
}

/** "12 min", "1 h 05 min": how long background work has run. */
function ranFor(startedAt: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
	if (minutes < 1) return "<1 min";
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/**
 * A background process that is a test command but was not started through `yard run`, as a test run: nothing of it
 * can be counted and its output cannot be read, so it only says that it runs and for how long.
 */
function unreadRun(process: BackgroundDto): TestRunDto {
	return {
		id: `process:${process.id}`,
		command: process.command,
		label: testRunLabel(process.command),
		repo: null,
		origin: "agent",
		processId: process.id,
		source: "activity",
		tool: null,
		unit: "tests",
		passed: 0,
		failed: 0,
		skipped: 0,
		total: null,
		totalKind: null,
		current: null,
		failures: [],
		lastLine: null,
		startedAt: process.startedAt,
		lastReportAt: null,
		state: process.state === "running" ? "running" : "stopped",
		endedAt: process.endedAt ?? null,
		exitCode: null,
	};
}

/**
 * A project's test runs: those Yard follows (`yard run`, a comparison), and the background processes that are a test
 * command started without it, in the activity-only form. Running ones first, the oldest first.
 */
export function projectTestRuns(container: Pick<ContainerDto, "testRuns" | "background">): TestRunDto[] {
	const background = container.background ?? [];
	// A followed run names the process `yard run` is; the background list names the one the turn left (the shell it
	// was started from, often). They are the same work when the turn and the command are: the run takes that id.
	const turnOf = (id: string | null) => id?.slice(0, id.indexOf(":")) ?? "";
	const followed = (container.testRuns ?? []).map((run) => {
		if (!run.processId || background.some((p) => p.id === run.processId)) return run;
		const same = background.find((p) => turnOf(p.id) === turnOf(run.processId) && unwrapCommand(p.command) === unwrapCommand(run.command));
		return same ? { ...run, processId: same.id } : run;
	});
	const known = new Set(followed.map((run) => run.processId));
	const unread = background.filter((p) => p.state === "running" && !known.has(p.id) && isTestCommand(p.command)).map(unreadRun);
	const all = [...followed, ...unread];
	const running = all.filter((run) => run.state === "running").sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
	return [...running, ...all.filter((run) => run.state !== "running")];
}

/**
 * The test runs going in a project as one line: "e2e: 42 of 118, 2 failed, 6 min", and "+1 more" for the others (the
 * oldest is named). Null while none runs.
 */
export function testCaption(container: Pick<ContainerDto, "testRuns" | "background">, now = Date.now()): string | null {
	const runs = projectTestRuns(container);
	// Background work that is no test run is counted with the others: "+1 more". A server (it listens on a port) is not waited on.
	const tests = new Set(runs.map((run) => run.processId));
	const others = (container.background ?? []).filter((p) => p.state === "running" && !p.ports?.length && !tests.has(p.id)).length;
	return testRunsCaption(runs, now, others);
}

/** A test run that is still going has a failing test: the status line turns to the failing colour (it says "failed"). */
export function testsFailing(container: Pick<ContainerDto, "testRuns" | "background">): boolean {
	return testRunsFailing(projectTestRuns(container));
}

/**
 * The work the agent left running in the box, in a few words: a test run with how far it is ("e2e: 42 of 118, 2
 * failed, 6 min"), else "In background: bun run dev, 12 min", and "+1 more" for the others (the oldest is named).
 * Null while nothing runs in the background.
 */
export function backgroundCaption(container: ContainerDto, now = Date.now()): string | null {
	if (container.agentState !== "background") return null;
	const tests = testCaption(container, now);
	if (tests) return tests;
	// Servers (they listen on a port) are not what it waits on.
	const running = (container.background ?? []).filter((p) => p.state === "running" && !p.ports?.length);
	const first = running[0];
	if (!first) return "In background";
	const command = first.command.length > 60 ? `${first.command.slice(0, 59)}…` : first.command;
	return `In background: ${command}, ${ranFor(first.startedAt, now)}${running.length > 1 ? `, +${running.length - 1} more` : ""}`;
}

/** What the agent is doing (or setup, while the project is set up), in the words the toolbar and the canvas block use. Null when it is idle. */
export function agentLine(container: ContainerDto): string | null {
	// Being set up, before any agent runs: the step setup is at ("Cloning acme/web (42%)").
	if (container.status === "creating" && container.setup) return container.setup;
	if (container.agentState === "background") return backgroundCaption(container);
	if (container.agentState !== "running") return null;
	// A test run going during the agent's own turn: how far it is says more than the command the agent is waiting on.
	const tests = testCaption(container);
	if (tests) return tests;
	const live = activityLine(container);
	if (container.status === "creating") return live ?? (container.flow === "direct" ? "Setting up" : "Agent writing spec.md");
	if (container.status === "done") return live ? `${live}, was done` : "Agent working, was done";
	// Between tools, the progress file says where the work is.
	const plan = container.status === "ready" ? projectPlan(container) : null;
	if (plan?.source === "file" && !container.activity?.text) return `Agent running, ${planLine(plan)}${planCurrent(plan) ? `: ${planCurrent(plan)}` : ""}`;
	if (live) return live;
	return plan ? `Agent running, ${planLine(plan)}` : "Agent running";
}

/**
 * What the status label needs of a project's criteria (`containerStatusInfo`): N/M · K OPEN until they are ticked or
 * accepted, with their priorities so only open must-haves count.
 */
export function statusCriteria(container: ContainerDto): ContainerStatusCriteria & { skipped: number; accepted: boolean } {
	return { done: container.criteria.done, total: container.criteria.total, skipped: container.criteria.skipped.length, accepted: !!container.criteria.acceptedAt, priorities: container.criteria.breakdown?.priorities ?? null };
}

/** Where a done project's branches stand (Ready to push, Ready for PR, Ready to merge, Merged…) for its status label; null before done. */
export function statusShip(container: Pick<ContainerDto, "status" | "repos">): ContainerShip | null {
	return container.status === "done" ? shipState(container.repos) : null;
}

/** Criteria a done project still has open that nobody accepted: what holds its merge back. 0 otherwise. */
export function openCriteria(container: ContainerDto): number {
	return container.status === "done" ? openCriteriaCount(statusCriteria(container)) : 0;
}

/** How far a project's work is, for its row in the sidebar. */
export interface ContainerProgress {
	done: number;
	/** Steps being worked on right now; several at once when the agent hands work to others. 0 for criteria. */
	active: number;
	total: number;
	/** Whole percent done, 0–100. */
	percent: number;
	/** What is counted: the agent's progress file, else its CLI's task list, else (without either) the criteria ticked in the spec. */
	source: "file" | "plan" | "criteria";
	/** What the agent is on, while it works (or the step it is stuck on, when it is blocked). */
	current: string | null;
	/** The progress file says the agent is blocked (`state: blocked`, or a step marked `[!]`). */
	blocked: boolean;
}

/**
 * Progress of a project that is being worked on (or is done): its plan (`projectPlan`: the steps of the agent's
 * progress file, else its CLI's task list), else the spec's acceptance criteria. A done project counts its criteria
 * whenever the spec has any: the plan only drives progress while the work is under way, so a later chat turn cannot
 * make a finished project look unfinished. Its progress file still counts while the agent is at it again, or when the
 * file says it is blocked.
 * Null when there is nothing to count yet.
 */
export function containerProgress(container: ContainerDto): ContainerProgress | null {
	if (container.status !== "ready" && container.status !== "done") return null;
	const byCriteria = container.status === "done" && container.criteria.total > 0;
	const working = container.agentState === "running";
	const plan = projectPlan(container);
	const blocked = !!plan?.stuck;
	// On a done project the file still counts while a follow-up turn works through it, or when it says it is stuck.
	if (plan && (!byCriteria || (plan.source === "file" && (working || blocked)))) {
		const stuck = blocked ? plan.steps.find((step) => step.status === "blocked")?.text : undefined;
		const current = working ? planCurrent(plan) : blocked ? (stuck ?? container.progress!.lastAction ?? planCurrent(plan)) : null;
		return { done: plan.done, active: plan.active, total: plan.total, percent: Math.round((plan.done / plan.total) * 100), source: plan.source, current: current || null, blocked };
	}
	const { done, total } = container.criteria;
	if (total > 0) return { done: Math.min(done, total), active: 0, total, percent: Math.round((Math.min(done, total) / total) * 100), source: "criteria", current: null, blocked: false };
	return null;
}

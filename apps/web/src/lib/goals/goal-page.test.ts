// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import { goalStatus, waitingWords } from "#lib/state/goals.svelte.ts";
import { goalState, goalStep, iterationLabel, nextBar, tabCounts } from "./goal-page.ts";

/** A goal as the API gives it, in the decisions phase with nothing waiting. */
function goal(over: Partial<GoalDto> = {}): GoalDto {
	return {
		id: "gol_x",
		workspaceId: "ws_x",
		slug: "discord",
		title: "Build my own Discord",
		statement: "Build my own Discord",
		autonomy: "ask",
		alwaysAsk: [],
		phase: "decisions",
		state: "running",
		pausedAt: null,
		pausedBy: null,
		chatId: "cht_x",
		boardId: null,
		docId: "doc_x",
		repos: [],
		health: null,
		healthText: null,
		healthAt: null,
		designRound: 0,
		designKeptAt: null,
		createdBy: null,
		createdAt: "2026-10-19T10:00:00Z",
		updatedAt: "2026-10-19T10:00:00Z",
		closedAt: null,
		stages: [],
		changes: [],
		usage: { agentMs: 0, costUsd: 0, turns: 0 },
		criteria: { met: 0, total: 0 },
		openQuestion: null,
		needsYou: false,
		appChanges: 0,
		decisions: { total: 58, decided: 41, open: 3, limits: 6, readiness: 41 / 52, confidence: "Good", sections: [], assumed: [], openRows: [], limitRows: [] },
		waiting: [],
		lastCheck: null,
		iteration: null,
		iterations: [],
		waitingFor: null,
		stalls: 0,
		readyToMerge: null,
		...over,
	} as GoalDto;
}

const stage = (index: number, state: GoalDto["stages"][number]["state"], over: Partial<GoalDto["stages"][number]> = {}) =>
	({ id: `gst_${index}`, index, title: `Stage ${index}`, state, criteria: [{ text: "a" }, { text: "b" }], criteriaDone: 0, containerId: null, containerSlug: null, containerTitle: null, branch: null, tag: null, commit: null, doneAt: null, pausedAtStep: null, stepsDone: null, stepsTotal: null, currentStep: null, ...over }) as GoalDto["stages"][number];

const iteration = (index: number, over: Partial<NonNullable<GoalDto["iteration"]>> = {}) => ({ id: `git_${index}`, index, reason: "continue", detail: null, phase: "build", summary: null, startedAt: "2026-10-19T10:00:00Z", endedAt: null, outcome: null, running: true, ...over }) as NonNullable<GoalDto["iteration"]>;

describe("a goal's iterations and what it waits for", () => {
	test("a stage ready to merge: Merge, and Open the project", () => {
		const g = goal({ phase: "build", readyToMerge: 2, waitingFor: "merge", stages: [stage(1, "done"), stage(2, "building", { containerId: "ctr_2", containerSlug: "stage-2" })] });
		expect(nextBar(g)).toMatchObject({ tone: "warn", label: "Stage 2 is ready to merge", actions: [{ id: "open-project" }, { id: "merge", primary: true }] });
		expect(waitingWords(g)).toBe("Stage 2 is ready to merge");
		expect(goalStatus(g)).toEqual({ label: "Stage 2 is ready to merge", tone: "warning" });
	});
	test("a stage's agent asking something: Open the project", () => {
		const g = goal({ phase: "build", waitingFor: "stage-question", stages: [stage(1, "building", { containerId: "ctr_1", containerSlug: "stage-1" })] });
		expect(nextBar(g)).toMatchObject({ label: "Stage 1's agent asks something", actions: [{ id: "open-project", primary: true }] });
		expect(goalStatus(g).label).toBe("Stage 1's agent asks something");
	});
	test("stuck after three iterations that changed nothing: Try again", () => {
		const g = goal({ state: "error", stalls: 3, waitingFor: "stuck" });
		expect(nextBar(g)).toMatchObject({ label: "Stuck after 3 tries", actions: [{ id: "retry", label: "Try again", primary: true }] });
		expect(goalStatus(g)).toEqual({ label: "Stuck after 3 tries", tone: "danger" });
	});
	test("met: the next bar says so", () => {
		expect(nextBar(goal({ phase: "met", state: "done", waitingFor: "met" }))).toMatchObject({ tone: "ok", label: "Goal met", actions: [] });
	});
	test("at work: the head line, the sidebar and the block name the iteration", () => {
		const g = goal({ phase: "build", decisions: null, iteration: iteration(7), stages: [stage(1, "building")] });
		expect(iterationLabel(g)).toBe("Iteration 7");
		expect(goalStatus(g)).toEqual({ label: "Iteration 7", tone: "info" });
		expect(iterationLabel(goal())).toBeNull();
	});
});

describe("a goal's next bar", () => {
	test("open decisions: Decide all for me", () => {
		expect(nextBar(goal())).toMatchObject({ tone: "warn", label: "3 open decisions", actions: [{ id: "decide-all" }] });
	});
	test("a design round to review: Open the screens and Keep this design", () => {
		expect(nextBar(goal({ phase: "design", designRound: 2 }))).toMatchObject({ label: "Review the design", actions: [{ id: "open-screens" }, { id: "keep-design", primary: true }] });
	});
	test("app changes to approve come before anything else but a pause", () => {
		const g = goal({ phase: "build", appChanges: 2, stages: [stage(1, "done", { tag: "stage-1" }), stage(2, "building")] });
		expect(nextBar(g)).toMatchObject({ label: "2 app changes to approve", text: "Stage 2 waits until they are applied.", actions: [{ id: "review-apps" }] });
	});
	test("building: the stage, its step, and the last checkpoint to run", () => {
		const g = goal({ phase: "build", decisions: null, stages: [stage(1, "done", { tag: "stage-1" }), stage(2, "building", { currentStep: "Message list with infinite scroll", stepsDone: 17, stepsTotal: 31 })] });
		expect(nextBar(g)).toMatchObject({ tone: "info", label: "Building stage 2", text: "Message list with infinite scroll · step 18 of 31", aside: "Run stage 1 from stage-1 at any time" });
		expect(goalState(g).label).toBe("Building stage 2");
		expect(goalStep(g)).toBe(3);
	});
	test("paused: since when, by whom, after which step, and Resume", () => {
		const g = goal({ phase: "build", state: "paused", pausedAt: "2026-10-19T14:20:00Z", pausedBy: { id: "usr_h", name: "Henrik" }, appChanges: 2, stages: [stage(2, "paused", { pausedAtStep: 18 })] });
		const bar = nextBar(g)!;
		expect(bar).toMatchObject({ tone: "neutral", label: "Paused", actions: [{ id: "resume", primary: true }] });
		expect(bar.text).toContain("by Henrik, after stage 2 step 18. Its apps keep running; nothing is lost.");
	});
	test("tab counts", () => {
		expect(tabCounts(goal({ designRound: 2, appChanges: 2, stages: [stage(1, "done"), stage(2, "building")] }), 5)).toEqual({ decisions: { text: "41 of 52", warn: "3 open" }, design: { text: "round 2" }, stages: { text: "1 of 2" }, apps: { text: "5", warn: "2 changed" } });
	});
});

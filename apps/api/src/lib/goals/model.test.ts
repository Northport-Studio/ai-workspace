/**
 * The goal driver's next step, rule by rule, on Ask me and on Autopilot: what needs no turn (checkpoint, finish a
 * stage), what the goal waits for, and why its agent is woken.
 */
import { describe, expect, test } from "bun:test";
import { DESIGN_TIMEOUT_MS, STAGE_IDLE_MS, driverLine, driverMessage, GOAL_DRIVER_MARK, type GoalSnapshot, MAX_STALLS, nextStep, type StageSnapshot } from "./model.ts";

const NOW = Date.parse("2026-10-20T12:00:00Z");

const goal = (patch: Partial<GoalSnapshot> = {}): GoalSnapshot => ({
	autonomy: "autopilot",
	phase: "decisions",
	state: "running",
	closed: false,
	alwaysAsk: ["apps", "secrets", "delete-data", "spend"],
	hasRepo: true,
	designRound: 0,
	designKept: false,
	designRoundAt: null,
	openDecisions: 0,
	questions: 0,
	appChanges: 0,
	chatBusy: false,
	stages: [],
	criteria: { met: 0, total: 0 },
	stalls: 0,
	last: null,
	now: NOW,
	...patch,
});

const project = (patch: Partial<NonNullable<StageSnapshot["project"]>> = {}): NonNullable<StageSnapshot["project"]> => ({ agentState: "running", done: false, criteriaLeft: 2, criteriaTotal: 3, prs: [null], queued: false, idleSince: NOW - 60_000, ...patch });
const stage = (index: number, state: StageSnapshot["state"], p: StageSnapshot["project"] = null): StageSnapshot => ({ index, state, project: p });

describe("nextStep", () => {
	test("a closed or done goal does nothing; a paused one waits; one stuck after the stalls waits for Try again", () => {
		expect(nextStep(goal({ closed: true }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ state: "done" }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ state: "paused", openDecisions: 4 }))).toEqual({ kind: "wait", for: "paused" });
		expect(nextStep(goal({ state: "error", stalls: MAX_STALLS }))).toEqual({ kind: "wait", for: "stuck" });
		// An error of one turn (not the stalls) is carried on.
		expect(nextStep(goal({ state: "error", stalls: 1, openDecisions: 1 }))).toEqual({ kind: "wake", reason: "continue" });
	});

	test("a goal the agent marked met is met", () => {
		expect(nextStep(goal({ phase: "met" }))).toEqual({ kind: "met" });
	});

	test("an open question in the goal's chat waits, on Ask me and on Autopilot, and nothing is sent while a turn runs", () => {
		for (const autonomy of ["ask", "autopilot"] as const) {
			expect(nextStep(goal({ autonomy, questions: 1, openDecisions: 3 }))).toEqual({ kind: "wait", for: "question" });
			expect(nextStep(goal({ autonomy, chatBusy: true, openDecisions: 3 }))).toEqual({ kind: "idle" });
		}
	});

	test("app changes waiting for the person hold it", () => {
		expect(nextStep(goal({ appChanges: 2, phase: "build", stages: [stage(1, "planned")] }))).toEqual({ kind: "wait", for: "apps" });
	});

	test("a design round under review waits, and on Autopilot a day without comments wakes it as kept", () => {
		const base = { phase: "design" as const, designRound: 1, designRoundAt: NOW - 3_600_000 };
		expect(nextStep(goal({ ...base, autonomy: "ask" }))).toEqual({ kind: "wait", for: "design" });
		expect(nextStep(goal({ ...base, autonomy: "autopilot" }))).toEqual({ kind: "wait", for: "design" });
		expect(nextStep(goal({ ...base, autonomy: "autopilot", designRoundAt: NOW - DESIGN_TIMEOUT_MS }))).toEqual({ kind: "wake", reason: "design-timeout" });
		expect(nextStep(goal({ ...base, autonomy: "ask", designRoundAt: NOW - DESIGN_TIMEOUT_MS }))).toEqual({ kind: "wait", for: "design" });
	});

	test("open decisions wake the agent (it decides on Autopilot, asks the next question on Ask me); an unreadable goal.md waits", () => {
		expect(nextStep(goal({ autonomy: "autopilot", openDecisions: 5 }))).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal({ autonomy: "ask", openDecisions: 5 }))).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal({ openDecisions: null }))).toEqual({ kind: "idle" });
	});

	test("decisions with nothing open and no plan wake the agent to move on; the design phase draws its first round", () => {
		expect(nextStep(goal({ openDecisions: 0 }))).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal({ phase: "design", designRound: 0, stages: [stage(1, "planned")] }))).toEqual({ kind: "wake", reason: "continue" });
	});

	test("the next planned stage starts on Autopilot; on Ask me the agent asks first; without a repository it asks for one", () => {
		const stages = [stage(1, "done"), stage(2, "planned")];
		expect(nextStep(goal({ phase: "build", stages }))).toEqual({ kind: "start-stage", index: 2 });
		expect(nextStep(goal({ phase: "decisions", stages: [stage(1, "planned")] }))).toEqual({ kind: "start-stage", index: 1 });
		expect(nextStep(goal({ phase: "build", stages, autonomy: "ask" }))).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal({ phase: "build", stages, hasRepo: false }))).toEqual({ kind: "wake", reason: "continue" });
		// A design under review holds it (above); one kept lets it start.
		expect(nextStep(goal({ phase: "design", designRound: 2, designKept: true, stages: [stage(1, "planned")] }))).toEqual({ kind: "start-stage", index: 1 });
	});

	test("a stage at work is left to its project", () => {
		expect(nextStep(goal({ phase: "build", stages: [stage(1, "building", project())] }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ phase: "build", stages: [stage(1, "paused", project({ agentState: "idle" }))] }))).toEqual({ kind: "idle" });
	});

	test("a stage whose project finished with every criterion ticked is merged on Autopilot, held for Merge on Ask me or with merge always asked", () => {
		const done = [stage(1, "building", project({ agentState: "idle", done: true, criteriaLeft: 0 })), stage(2, "planned")];
		expect(nextStep(goal({ phase: "build", stages: done }))).toEqual({ kind: "finish-stage", index: 1 });
		expect(nextStep(goal({ phase: "build", stages: done, autonomy: "ask" }))).toEqual({ kind: "wait", for: "merge" });
		expect(nextStep(goal({ phase: "build", stages: done, alwaysAsk: ["merge"] }))).toEqual({ kind: "wait", for: "merge" });
		// Queued already: the merge queue carries it.
		const queued = [stage(1, "building", project({ agentState: "idle", done: true, criteriaLeft: 0, queued: true, prs: ["open"] }))];
		expect(nextStep(goal({ phase: "build", stages: queued }))).toEqual({ kind: "idle" });
	});

	test("a stage whose project asks something or failed waits for the person", () => {
		expect(nextStep(goal({ phase: "build", stages: [stage(1, "building", project({ agentState: "awaiting_input" }))] }))).toEqual({ kind: "wait", for: "stage-question" });
		expect(nextStep(goal({ phase: "build", stages: [stage(1, "building", project({ agentState: "error" }))] }))).toEqual({ kind: "wait", for: "stage-question" });
	});

	test("a stage whose project stopped with criteria left wakes the goal's agent once per stop", () => {
		const stuck = [stage(1, "building", project({ agentState: "idle", criteriaLeft: 2, idleSince: NOW - STAGE_IDLE_MS }))];
		expect(nextStep(goal({ phase: "build", stages: stuck }))).toEqual({ kind: "wake", reason: "stage-stuck", index: 1 });
		expect(nextStep(goal({ phase: "build", stages: stuck, last: { reason: "stage-stuck", startedAt: NOW - 30_000, ended: true } }))).toEqual({ kind: "idle" });
		// Just made, before its first turn: not stuck.
		const fresh = [stage(1, "building", project({ agentState: "idle", criteriaLeft: 0, criteriaTotal: 0, idleSince: NOW - 5_000 }))];
		expect(nextStep(goal({ phase: "build", stages: fresh }))).toEqual({ kind: "idle" });
		// Done by its agent but with criteria nobody ticked or accepted: stuck too, not merged.
		const unticked = [stage(1, "building", project({ agentState: "idle", done: true, criteriaLeft: 1 }))];
		expect(nextStep(goal({ phase: "build", stages: unticked }))).toEqual({ kind: "wake", reason: "stage-stuck", index: 1 });
	});

	test("a stage whose pull requests are all merged is checkpointed, also while the goal's chat is busy", () => {
		const merged = [stage(1, "building", project({ agentState: "idle", done: true, criteriaLeft: 0, prs: ["merged", "merged"] })), stage(2, "planned")];
		expect(nextStep(goal({ phase: "build", stages: merged, chatBusy: true }))).toEqual({ kind: "checkpoint", index: 1 });
		const partly = [stage(1, "building", project({ agentState: "idle", done: true, criteriaLeft: 0, prs: ["merged", "open"], queued: true }))];
		expect(nextStep(goal({ phase: "build", stages: partly }))).toEqual({ kind: "idle" });
	});

	test("every live stage done: a last verify iteration, once", () => {
		const stages = [stage(1, "done"), stage(2, "rolled-back"), stage(3, "done")];
		expect(nextStep(goal({ phase: "build", stages }))).toEqual({ kind: "wake", reason: "verify" });
		expect(nextStep(goal({ phase: "build", stages, last: { reason: "verify", startedAt: NOW, ended: false } }))).toEqual({ kind: "idle" });
	});
});

describe("driver messages", () => {
	test("carry their mark and one line for the chat", () => {
		const text = driverMessage("Goal driver · iteration 3: Stage 1 was merged", "Stage 1 was merged and tagged stage-1. Start the next one.");
		expect(text.startsWith(GOAL_DRIVER_MARK)).toBe(true);
		expect(driverLine(text)).toBe("Goal driver · iteration 3: Stage 1 was merged");
	});
});

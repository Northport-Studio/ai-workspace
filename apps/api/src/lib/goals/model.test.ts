/**
 * The goal driver's next step and the board's columns, rule by rule: what needs no turn, what is told to the goal's
 * agent and how often, what starts within the goal's limits, and what waits for a person.
 */
import { describe, expect, test } from "bun:test";
import { driverLine, driverMessage, GOAL_DRIVER_MARK, type GoalSnapshot, MAX_STALLS, nextStep, PROJECT_IDLE_MS, projectColumn, type ProjectSnapshot, reviewCount } from "./model.ts";

const NOW = Date.parse("2026-10-20T12:00:00Z");

const project = (patch: Partial<ProjectSnapshot> = {}): ProjectSnapshot => ({ id: "ctr_1", slug: "one", title: "One", status: "draft", agentState: "idle", closed: false, unstarted: true, approved: false, deferred: false, blocked: null, hasPlan: true, criteriaLeft: 1, hasChanges: false, prs: [], queued: false, idleSince: NOW, toldFinished: false, toldStuckAt: null, ...patch });
const running = (id: string) => project({ id, status: "ready", agentState: "running", unstarted: false, approved: true });

const goal = (patch: Partial<GoalSnapshot> = {}): GoalSnapshot => ({ autonomy: "ask", state: "running", closed: false, alwaysAsk: [], openDecisions: 0, questions: 0, appChanges: 0, chatBusy: false, projects: [], reviewCap: 8, concurrency: 3, stalls: 0, last: null, now: NOW, ...patch });

describe("the board's columns", () => {
	test("each state of a project has its column", () => {
		const at = (p: Partial<ProjectSnapshot>, autonomy: "ask" | "autopilot" = "ask") => projectColumn(project(p), autonomy);
		expect(at({})).toEqual({ column: "forYou", reason: "plan" });
		expect(at({}, "autopilot")).toEqual({ column: "nextUp", reason: null });
		expect(at({ approved: true })).toEqual({ column: "nextUp", reason: null });
		expect(at({ deferred: true })).toEqual({ column: "nextUp", reason: null });
		expect(at({ blocked: "nobody" })).toEqual({ column: "forYou", reason: "no_account" });
		expect(at({ status: "ready", unstarted: false })).toEqual({ column: "working", reason: null });
		expect(at({ status: "done", hasChanges: true })).toEqual({ column: "forYou", reason: "ready" });
		expect(at({ status: "done", hasChanges: true, queued: true })).toEqual({ column: "working", reason: null });
		expect(at({ status: "done" })).toEqual({ column: "done", reason: null });
		expect(at({ status: "done", prs: ["merged"], hasChanges: true })).toEqual({ column: "done", reason: null });
		expect(at({ closed: true })).toEqual({ column: "done", reason: null });
	});
});

describe("nextStep", () => {
	test("a closed or done goal does nothing; a paused one waits; one stuck after the stalls waits for Try again", () => {
		expect(nextStep(goal({ closed: true }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ state: "done" }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ state: "paused", openDecisions: 4 }))).toEqual({ kind: "wait", for: "paused" });
		expect(nextStep(goal({ state: "error", stalls: MAX_STALLS }))).toEqual({ kind: "wait", for: "stuck" });
		expect(nextStep(goal({ state: "error", stalls: 1, openDecisions: 1 }))).toEqual({ kind: "wake", reason: "continue" });
	});

	test("an approved project starts; on Ask me an unapproved one waits for review; on Autopilot it starts by itself", () => {
		expect(nextStep(goal({ projects: [project({ approved: true })] }))).toEqual({ kind: "start", project: "ctr_1" });
		expect(nextStep(goal({ projects: [project()] }))).toEqual({ kind: "wait", for: "review" });
		expect(nextStep(goal({ autonomy: "autopilot", projects: [project()] }))).toEqual({ kind: "start", project: "ctr_1" });
	});

	test("concurrency: nothing starts while as many run, and the next starts once one stops", () => {
		const waiting = project({ id: "ctr_next", approved: true });
		expect(nextStep(goal({ concurrency: 2, projects: [running("a"), running("b"), waiting] }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ concurrency: 2, projects: [running("a"), waiting] }))).toEqual({ kind: "start", project: "ctr_next" });
	});

	test("the review cap counts ready projects, plans and open decisions, and stops new work at the cap", () => {
		const approved = project({ id: "ctr_next", approved: true });
		const plan = project({ id: "ctr_plan" });
		const ready = project({ id: "ctr_ready", status: "done", hasChanges: true, criteriaLeft: 0, toldFinished: true, unstarted: false, approved: true });
		const at = goal({ reviewCap: 3, openDecisions: 1, projects: [approved, plan, ready], chatBusy: true });
		expect(reviewCount(at)).toBe(3);
		expect(nextStep(at)).toEqual({ kind: "idle" });
		expect(nextStep({ ...at, chatBusy: false, openDecisions: 0, reviewCap: 2 })).toEqual({ kind: "wait", for: "merge" });
		expect(nextStep({ ...at, reviewCap: 4 })).toEqual({ kind: "start", project: "ctr_next" });
		// goal.md cannot be read: the count is not known, so nothing starts.
		expect(nextStep({ ...at, openDecisions: null, reviewCap: 100 })).toEqual({ kind: "idle" });
	});

	test("a blocked or deferred project is left alone until someone acts", () => {
		expect(nextStep(goal({ autonomy: "autopilot", projects: [project({ approved: true, blocked: "nobody" })] }))).toEqual({ kind: "wait", for: "review" });
		expect(nextStep(goal({ autonomy: "autopilot", projects: [project({ deferred: true })] }))).toEqual({ kind: "wait", for: "review" });
	});

	test("a project that finished wakes the agent once; on Autopilot it is queued first, unless merging is always asked", () => {
		const done = (patch: Partial<ProjectSnapshot> = {}) => project({ status: "done", unstarted: false, approved: true, criteriaLeft: 0, hasChanges: true, ...patch });
		expect(nextStep(goal({ projects: [done()] }))).toEqual({ kind: "wake", reason: "project-finished", project: "ctr_1" });
		expect(nextStep(goal({ projects: [done({ toldFinished: true })] }))).toEqual({ kind: "wait", for: "merge" });
		expect(nextStep(goal({ autonomy: "autopilot", projects: [done()] }))).toEqual({ kind: "merge", project: "ctr_1" });
		expect(nextStep(goal({ autonomy: "autopilot", alwaysAsk: ["merge"], projects: [done({ toldFinished: true })] }))).toEqual({ kind: "wait", for: "merge" });
	});

	test("a project stopped with work left wakes the agent once per stop; just idle, it is given time", () => {
		const stopped = project({ status: "ready", unstarted: false, approved: true, idleSince: NOW - PROJECT_IDLE_MS });
		expect(nextStep(goal({ projects: [stopped] }))).toEqual({ kind: "wake", reason: "project-stuck", project: "ctr_1" });
		expect(nextStep(goal({ projects: [{ ...stopped, toldStuckAt: NOW }] }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ projects: [{ ...stopped, idleSince: NOW - 1000 }] }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ projects: [project({ status: "ready", unstarted: false, agentState: "error", idleSince: NOW })] }))).toEqual({ kind: "wake", reason: "project-stuck", project: "ctr_1" });
		expect(nextStep(goal({ projects: [project({ status: "ready", unstarted: false, agentState: "awaiting_input" })] }))).toEqual({ kind: "wait", for: "stage-question" });
	});

	test("nothing is sent while a turn runs, questions and app changes wait, open decisions and no projects wake it", () => {
		expect(nextStep(goal({ chatBusy: true, openDecisions: 3 }))).toEqual({ kind: "idle" });
		expect(nextStep(goal({ questions: 1, openDecisions: 3 }))).toEqual({ kind: "wait", for: "question" });
		expect(nextStep(goal({ appChanges: 1 }))).toEqual({ kind: "wait", for: "apps" });
		expect(nextStep(goal({ openDecisions: 3 }))).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal())).toEqual({ kind: "wake", reason: "continue" });
		expect(nextStep(goal({ openDecisions: null }))).toEqual({ kind: "idle" });
	});

	test("everything done: a last verify iteration, once at a time", () => {
		const all = [project({ closed: true })];
		expect(nextStep(goal({ projects: all }))).toEqual({ kind: "wake", reason: "verify" });
		expect(nextStep(goal({ projects: all, last: { reason: "verify", startedAt: NOW, ended: false } }))).toEqual({ kind: "idle" });
	});
});

describe("driver messages", () => {
	test("carry their mark and one line for the chat", () => {
		const text = driverMessage("Goal driver · iteration 3: Stage 1 was merged", "Stage 1 was merged and tagged stage-1. Start the next one.");
		expect(text.startsWith(GOAL_DRIVER_MARK)).toBe(true);
		expect(driverLine(text)).toBe("Goal driver · iteration 3: Stage 1 was merged");
	});
});

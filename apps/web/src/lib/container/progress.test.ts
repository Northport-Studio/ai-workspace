// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { activityLine, agentAtWork, agentLine, backgroundCaption, containerProgress, openCriteria, planLine, projectPlan } from "./progress.ts";
import { planRows } from "./project-page.ts";
import { workingCaption } from "./working-steps.ts";

type Container = components["schemas"]["Container"];
type Todo = Container["plan"][number];
type Step = NonNullable<Container["progress"]>["phases"][number]["steps"][number];

const todo = (text: string, status: Todo["status"]): Todo => ({ text, status }) as Todo;
const project = (patch: Partial<Container>): Container =>
	({ status: "ready", agentState: "running", flow: "spec", plan: [], progress: null, activity: null, criteria: { done: 0, total: 0, open: [], acceptedAt: null, ticks: [], lastCheck: null }, ...patch }) as Container;

describe("containerProgress", () => {
	test("while the agent works, its to-do list is counted, as tasks", () => {
		const plan = [todo("Read", "completed"), todo("Edit", "in_progress"), todo("Test", "pending")];
		expect(containerProgress(project({ plan, criteria: { done: 0, total: 10, open: [], acceptedAt: null, ticks: [], lastCheck: null } }))).toEqual({ done: 1, active: 1, total: 3, percent: 33, source: "plan", current: "Edit", blocked: false });
	});

	test("a done project counts its criteria, whatever a later chat turn's to-do list says", () => {
		const criteria = { done: 9, total: 10, open: [{ text: "The e2e covers it", reason: null }], acceptedAt: null, ticks: [], lastCheck: null };
		const later = [todo("Look into it", "completed"), todo("Answer", "pending")];
		const done = project({ status: "done", agentState: "idle", criteria, plan: later });
		expect(containerProgress(done)).toEqual({ done: 9, active: 0, total: 10, percent: 90, source: "criteria", current: null, blocked: false });
		expect(containerProgress({ ...done, criteria: { ...criteria, done: 10, open: [] } })).toMatchObject({ done: 10, total: 10, percent: 100, source: "criteria" });
	});

	test("a done project without criteria (no spec) still counts its list", () => {
		const plan = [todo("Do it", "completed")];
		expect(containerProgress(project({ status: "done", agentState: "idle", flow: "direct", plan }))).toMatchObject({ done: 1, total: 1, source: "plan" });
	});

	const step = (n: number, text: string, status: Step["status"]): Step => ({ n, text, status, note: null, commit: null });
	const file = (state: "working" | "blocked" | "done", phases: [string | null, Step[]][]): Container["progress"] => ({ state, currentPhase: null, updated: null, lastAction: state === "blocked" ? "Which column type?" : null, phases: phases.map(([title, steps]) => ({ title, steps })) });
	const phased = file("working", [
		["The parser", [step(1, "Parser", "done"), step(2, "Contract", "done")]],
		["Runner and API", [step(3, "Runner reads it", "in_progress"), step(4, "API column", "pending")]],
		["The sidebar", [step(5, "Row caption", "pending")]],
	]);

	test("the progress file comes first: steps across all phases, and the step being worked on", () => {
		const plan = [todo("Only this turn", "in_progress")];
		expect(containerProgress(project({ progress: phased, plan }))).toEqual({ done: 2, active: 1, total: 5, percent: 40, source: "file", current: "Runner reads it", blocked: false });
		expect(activityLine(project({ progress: phased, plan }))).toBe("Runner reads it");
	});

	test("a stopped project keeps the file's count, without a caption", () => {
		expect(containerProgress(project({ agentState: "idle", progress: phased }))).toMatchObject({ done: 2, total: 5, source: "file", current: null });
	});

	test("a blocked step or state shows as blocked, with the step it is stuck on", () => {
		const stuck = file("blocked", [[null, [step(1, "Parser", "done"), step(2, "Migration", "blocked")]]]);
		expect(containerProgress(project({ agentState: "awaiting_input", progress: stuck }))).toMatchObject({ done: 1, total: 2, source: "file", current: "Migration", blocked: true });
	});

	test("a done project counts its criteria, unless its agent is at it again or the file says it is blocked", () => {
		const criteria = { done: 12, total: 12, open: [], acceptedAt: null, ticks: [], lastCheck: null };
		const done = project({ status: "done", agentState: "idle", criteria, progress: phased });
		expect(containerProgress(done)).toMatchObject({ done: 12, total: 12, source: "criteria" });
		expect(containerProgress({ ...done, agentState: "running" })).toMatchObject({ done: 2, total: 5, source: "file", current: "Runner reads it" });
		expect(containerProgress({ ...done, progress: { ...phased!, state: "blocked" } })).toMatchObject({ source: "file", blocked: true });
	});

	test("several steps in progress at once: the row, the Progress card, the plan under the spec and the toolbar count the same", () => {
		const parallel = file("working", [
			["Layout", [step(1, "Context line", "done"), step(2, "Resize handle", "done")]],
			["Behaviour and tests", [step(3, "Stored width", "in_progress"), step(4, "Journeys", "in_progress"), step(5, "Keyboard", "pending")]],
			["Docs and check", [step(6, "Docs", "in_progress"), step(7, "Full check", "pending")]],
		]);
		const container = project({ progress: parallel, plan: [todo("Only this turn", "in_progress")] });
		const plan = projectPlan(container)!;
		expect(plan).toMatchObject({ done: 2, active: 3, blocked: 0, total: 7, source: "file", unit: "steps", stuck: false });
		expect(planLine(plan)).toBe("2/7 steps done, 3 in progress");
		// The sidebar row.
		expect(containerProgress(container)).toMatchObject({ done: plan.done, active: plan.active, total: plan.total, source: "file", current: "Stored width, Journeys, Docs" });
		expect(workingCaption(container)).toBe("Stored width, Journeys, Docs");
		// The Progress card's rows.
		const rows = planRows(container);
		expect([rows.filter((row) => row.state === "done").length, rows.filter((row) => row.state === "current").length, rows.length]).toEqual([plan.done, plan.active, plan.total]);
		// The toolbar and the canvas card.
		expect(agentLine(container)).toBe("Agent running, 2/7 steps done, 3 in progress: Stored width, Journeys, Docs");
		// Without a file, the agent's own list is counted the same way, as tasks.
		expect(planLine(projectPlan(project({ plan: [todo("Read", "completed"), todo("Edit", "in_progress"), todo("Test", "pending")] }))!)).toBe("1/3 tasks done, 1 in progress");
		expect(projectPlan(project({}))).toBeNull();
	});

	test("nothing is counted before the work starts", () => {
		expect(containerProgress(project({ status: "draft" }))).toBeNull();
	});
});

describe("openCriteria", () => {
	const criteria = { done: 9, total: 10, open: [], acceptedAt: null, ticks: [], lastCheck: null };
	test("counts what a done project still has open, until someone accepts it", () => {
		expect(openCriteria(project({ status: "done", criteria }))).toBe(1);
		expect(openCriteria(project({ status: "done", criteria: { ...criteria, acceptedAt: "2026-10-05T10:00:00Z", ticks: [], lastCheck: null } }))).toBe(0);
		expect(openCriteria(project({ status: "done", criteria: { ...criteria, done: 10 } }))).toBe(0);
		expect(openCriteria(project({ status: "ready", criteria }))).toBe(0);
	});
});

describe("agentAtWork", () => {
	test("a turn that runs and work left running in the box both count; waiting, stopped and failed do not", () => {
		expect(agentAtWork(project({ agentState: "running" }))).toBe(true);
		expect(agentAtWork(project({ agentState: "background" }))).toBe(true);
		for (const agentState of ["idle", "awaiting_input", "error"] as const) expect(agentAtWork(project({ agentState }))).toBe(false);
	});
});

describe("backgroundCaption", () => {
	const at = Date.parse("2026-10-05T10:12:00Z");
	const running = (command: string, startedAt: string) => ({ id: `evc_1:${command.length}`, turnId: "evc_1", pid: 42, command, startedAt, state: "running" as const });

	test("names the oldest command still running and how long it has run, and counts the others", () => {
		const background = [running("bun run e2e", "2026-10-05T10:00:00Z"), running("bunx vite dev", "2026-10-05T10:05:00Z")];
		expect(backgroundCaption(project({ agentState: "background", background }), at)).toBe("In background: bun run e2e, 12 min, +1 more");
		expect(backgroundCaption(project({ agentState: "background", background: background.slice(0, 1) }), at)).toBe("In background: bun run e2e, 12 min");
	});

	test("only while the project is in the background; the toolbar and the card say the same", () => {
		const background = [running("bun run e2e", "2026-10-05T10:00:00Z")];
		expect(backgroundCaption(project({ agentState: "running", background }), at)).toBeNull();
		expect(agentLine(project({ agentState: "background", background }))).toStartWith("In background: bun run e2e, ");
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { AutomationRun } from "@yard/shared/contract";
import type { RunAutomation, RunDetailClient } from "./run-detail.svelte.ts";

const { RunDetailState, runStepRows, tookText } = await import("./run-detail.svelte.ts");

const FLOW: RunAutomation = {
	id: "atm_1",
	slug: "ship-check",
	title: "Ship check",
	steps: [
		{ id: "build", name: "Build", type: "script" },
		{ id: "ok", name: "Ask to ship", type: "approval" },
		{ id: "done", name: "Say done", type: "notify" },
	],
};

const run = (over: Partial<AutomationRun> = {}): AutomationRun => ({
	id: "arn_1",
	automationId: "atm_1",
	status: "waiting",
	health: null,
	test: false,
	trigger: "manual",
	waitingFor: "an approval from Ada",
	error: null,
	steps: [{ id: "build", name: "Build", type: "script", status: "passed", durationMs: 1234, error: null }],
	startedAt: new Date(Date.now() - 65_000).toISOString(),
	finishedAt: null,
	...over,
});

describe("a run's steps", () => {
	test("what ran, the step it waits on, then the rest not reached", () => {
		expect(runStepRows(run(), FLOW.steps).map((s) => [s.id, s.status, s.took, s.note])).toEqual([
			["build", "passed", "1.2 s", null],
			["ok", "waiting", "", "an approval from Ada"],
			["done", "pending", "", null],
		]);
	});

	test("a finished run: its outcomes, degraded and skipped said", () => {
		const done = run({
			status: "passed",
			waitingFor: null,
			finishedAt: new Date().toISOString(),
			steps: [
				{ id: "build", name: "Build", type: "script", status: "passed", durationMs: 40, error: null, health: "degraded" },
				{ id: "ok", name: "Ask to ship", type: "approval", status: "skipped", durationMs: null, error: null, skipReason: "test run" },
				{ id: "done", name: "Say done", type: "notify", status: "passed", durationMs: 12_500, error: null },
			],
		});
		const rows = runStepRows(done, FLOW.steps);
		expect(rows.map((r) => [r.status, r.took, r.degraded, r.note])).toEqual([
			["passed", "40 ms", true, null],
			["skipped", "", false, "test run"],
			["passed", "13 s", false, null],
		]);
		expect(tookText(null)).toBe("");
	});
});

describe("RunDetailState", () => {
	test("reads the run and its automation; Approve and Stop only when they apply", async () => {
		const calls: string[] = [];
		let current = run();
		const client: RunDetailClient = {
			run: async (id) => (calls.push(`run ${id}`), current),
			automation: async (id) => (calls.push(`automation ${id}`), FLOW),
			resume: async (id) => (calls.push(`resume ${id}`), (current = run({ status: "passed", waitingFor: null, finishedAt: new Date().toISOString() }))),
			stop: async (id) => (calls.push(`stop ${id}`), current),
		};
		const notes: string[] = [];
		const s = new RunDetailState({ client, notify: (t) => notes.push(t) });
		await s.load("ship-check", "arn_1");
		expect(calls).toEqual(["run arn_1", "automation ship-check"]);
		expect(s.live).toBe(true);
		expect(s.canResume).toBe(true);
		expect(s.steps.length).toBe(3);
		expect(s.elapsed).toBe("1 min");

		await s.resume();
		expect(s.run?.status).toBe("passed");
		expect(s.live).toBe(false);
		expect(notes).toEqual(["Approved: the run goes on"]);
		await s.stop();
		expect(calls).not.toContain("stop arn_1");
		s.destroy();
	});

	test("a run that cannot be read says so; a missing automation still shows the run", async () => {
		const s = new RunDetailState({
			client: { run: async () => Promise.reject(new Error("No such run")), automation: async () => FLOW, stop: async () => run(), resume: async () => run() },
		});
		await s.load("x", "arn_9");
		expect(s.error).toContain("No such run");
		expect(s.run).toBeNull();

		const t = new RunDetailState({ client: { run: async () => run({ status: "failed", finishedAt: new Date().toISOString(), waitingFor: null }), automation: async () => Promise.reject(new Error("gone")), stop: async () => run(), resume: async () => run() } });
		await t.load("x", "arn_1");
		expect(t.run?.status).toBe("failed");
		expect(t.automation).toBeNull();
		expect(t.steps.map((r) => r.id)).toEqual(["build"]);
	});
});

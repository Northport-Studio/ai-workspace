// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { AutomationRun } from "@yard/shared/contract";
import type { RunAutomation, RunDetailClient } from "./run-detail.svelte.ts";

const { RunDetailState, runStepRows, tookText, pickChannel, channelName, runHeadline, shareText } = await import("./run-detail.svelte.ts");

const EXTRA = { runAgain: async () => run(), setEnabled: async () => ({}), project: async () => "prj_1", channel: async () => null, share: async () => ({}) } satisfies Partial<RunDetailClient>;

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
			...EXTRA,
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
			client: { run: async () => Promise.reject(new Error("No such run")), automation: async () => FLOW, stop: async () => run(), resume: async () => run(), ...EXTRA },
		});
		await s.load("x", "arn_9");
		expect(s.error).toContain("No such run");
		expect(s.run).toBeNull();

		const t = new RunDetailState({ client: { run: async () => run({ status: "failed", finishedAt: new Date().toISOString(), waitingFor: null }), automation: async () => Promise.reject(new Error("gone")), stop: async () => run(), resume: async () => run(), ...EXTRA } });
		await t.load("x", "arn_1");
		expect(t.run?.status).toBe("failed");
		expect(t.automation).toBeNull();
		expect(t.steps.map((r) => r.id)).toEqual(["build"]);
	});
});

describe("run page helpers", () => {
	test("picks the project's conversation, then a channel of it, and names it like a channel", () => {
		const all = [
			{ id: "c1", kind: "channel", name: "General", containerId: "other" },
			{ id: "c2", kind: "channel", name: "Ship Room", containerId: "prj_1" },
		];
		expect(pickChannel(all, "prj_1")).toEqual({ id: "c2", name: "ship-room" });
		expect(pickChannel([...all, { id: "c3", kind: "project", name: "Web App", containerId: "prj_1" }], "prj_1")?.id).toBe("c3");
		expect(pickChannel([], "prj_1")).toBeNull();
		expect(channelName("Nightly Builds")).toBe("nightly-builds");
	});

	test("the headline follows the run, and the share text carries the link", () => {
		const done = run({ status: "passed", waitingFor: null, finishedAt: new Date().toISOString() });
		expect(runHeadline(done, runStepRows(done, FLOW.steps)).tone).toBe("ok");
		const failed = run({ status: "failed", waitingFor: null, finishedAt: new Date().toISOString() });
		expect(runHeadline(failed, runStepRows(failed, FLOW.steps)).tone).toBe("fail");
		expect(shareText("Ship check", done, "1 min", "https://x/run")).toContain("**Ship check**");
		expect(shareText("Ship check", done, "1 min", "https://x/run").endsWith("https://x/run")).toBe(true);
	});
});

describe("RunDetailState actions", () => {
	test("runs again, pauses once, and shares to the project's channel", async () => {
		const calls: string[] = [];
		const client: RunDetailClient = {
			run: async () => run({ status: "passed", waitingFor: null, finishedAt: new Date().toISOString() }),
			automation: async () => ({ ...FLOW, enabled: true }),
			stop: async () => run(),
			resume: async () => run(),
			runAgain: async (id, t) => (calls.push(`again ${id} ${t}`), run({ id: "arn_2" })),
			setEnabled: async (id, on) => void calls.push(`enabled ${id} ${on}`),
			project: async () => "prj_1",
			channel: async () => ({ id: "c2", name: "ship-room" }),
			share: async (ch, body) => void calls.push(`share ${ch} ${body.includes("https://x")}`),
		};
		const notes: string[] = [];
		const s = new RunDetailState({ client, notify: (t) => notes.push(t) });
		await s.load("ship-check", "arn_1");
		await new Promise((r) => setTimeout(r, 0));
		expect(s.channel?.name).toBe("ship-room");
		expect((await s.runAgain())?.id).toBe("arn_2");
		expect(await s.pause()).toBe(true);
		expect(await s.pause()).toBe(false);
		expect(await s.share("https://x/run")).toBe(true);
		expect(calls).toEqual([`again ${FLOW.id} false`, `enabled ${FLOW.id} false`, "share c2 true"]);
		expect(notes.at(-1)).toBe("Shared to #ship-room");
		s.destroy();
	});
});

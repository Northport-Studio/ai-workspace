import { describe, expect, test } from "bun:test";
import { runFlowSteps, toEngineTemplate, type FlowStepLike, type StepHandler } from "./flow-engine";
import { eventMatches, heartbeatState, newTriggerToken, nextRunOf, triggerProblems } from "./triggers";

type Step = FlowStepLike & Record<string, unknown>;
let clock = 0;
const now = () => (clock += 10);

const ok: StepHandler<Step> = async (step, _s, resolve) => ({ status: "passed", output: { said: resolve(String(step.run ?? "")) } });
const fail: StepHandler<Step> = async () => ({ status: "failed", error: "exit 1" });

describe("runFlowSteps", () => {
	test("templates read inputs, trigger and earlier steps' outputs", async () => {
		const steps: Step[] = [
			{ id: "a", name: "A", type: "script", run: "hi {{inputs.who}} from {{trigger.by}}" },
			{ id: "b", name: "B", type: "script", run: "{{steps.a.said}}!" },
		];
		const r = await runFlowSteps(steps, { inputs: { who: "Ana" }, trigger: { by: "cron" }, handlers: { script: ok }, now });
		expect(r.status).toBe("passed");
		expect(r.outcomes.map((o) => o.output.said)).toEqual(["hi Ana from cron", "hi Ana from cron!"]);
		expect(toEngineTemplate("{{ inputs.x }} {{steps.s-1.y}} {{steps.0.status}}")).toBe("{{captures.inputs.x }} {{captures.steps.s-1.y}} {{steps.0.status}}");
	});

	test("retries try a failing step again, and stop once it passes", async () => {
		let calls = 0;
		const flaky: StepHandler<Step> = async () => (++calls < 2 ? { status: "failed", error: "dropped frame" } : { status: "passed" });
		const r = await runFlowSteps([{ id: "rec", name: "Record", type: "script", retries: 3 }], { handlers: { script: flaky }, now });
		expect(calls).toBe(2);
		expect(r.status).toBe("passed");
		expect(r.outcomes[0]!.log).toContain("Try 2 of 4");
		calls = -10;
		const none = await runFlowSteps([{ id: "rec", name: "Record", type: "script" }], { handlers: { script: flaky }, now });
		expect(none.status).toBe("failed");
		expect(calls).toBe(-9);
	});

	test("a failure skips the rest but cleanup and health run; health is down", async () => {
		const steps: Step[] = [
			{ id: "a", name: "A", type: "script" },
			{ id: "b", name: "B", type: "script" },
			{ id: "c", name: "Cleanup", type: "script", alwaysRun: true },
			{ id: "h", name: "Health", type: "health", alwaysRun: true, from: [] },
		];
		const r = await runFlowSteps(steps, { handlers: { script: async (s) => (s.id === "a" ? fail(s, {} as never, String) : ok(s, {} as never, String)) }, now });
		expect(r.outcomes.map((o) => [o.id, o.status, o.skipReason ?? null])).toEqual([
			["a", "failed", null],
			["b", "skipped", "previous_failure"],
			["c", "passed", null],
			["h", "failed", null],
		]);
		expect(r.health).toBe("down");
		expect(r.status).toBe("failed");
	});

	test("health is up, or degraded past degradedMs; a false branch skips the rest without failing", async () => {
		const steps: Step[] = [
			{ id: "a", name: "A", type: "script" },
			{ id: "h", name: "Health", type: "health", degradedMs: 5 },
			{ id: "br", name: "Only on main", type: "branch", if: "{{inputs.branch}} equals main" },
			{ id: "z", name: "Z", type: "script" },
		];
		const r = await runFlowSteps(steps, { inputs: { branch: "dev" }, handlers: { script: ok }, now });
		expect(r.health).toBe("degraded");
		expect(r.outcomes.at(-1)).toMatchObject({ id: "z", status: "skipped", skipReason: "branch" });
		expect(r.status).toBe("passed");
	});

	test("assert, if, a missing handler, waiting and resume", async () => {
		const steps: Step[] = [
			{ id: "a", name: "A", type: "script", run: "7" },
			{ id: "chk", name: "Check", type: "assert", left: "{{inputs.n}}", operator: "equals", right: "7" },
			{ id: "skip", name: "Skip", type: "script", if: "{{inputs.go}} is_truthy" },
			{ id: "ok", name: "Approve", type: "approval" },
			{ id: "end", name: "End", type: "notify" },
		];
		const handlers = { script: ok, approval: async () => ({ status: "passed" as const, waiting: { label: "Waiting for an approval" } }) };
		const first = await runFlowSteps(steps, { inputs: { go: false, n: 7 }, handlers, now });
		expect(first.status).toBe("waiting");
		expect(first.outcomes.map((o) => o.status)).toEqual(["passed", "passed", "skipped", "passed"]);
		const resumed = await runFlowSteps(steps, { inputs: { go: false, n: 7 }, handlers, resumeFrom: first.outcomes, now });
		expect(resumed.outcomes.at(-1)).toMatchObject({ id: "end", status: "error", error: "no handler for notify steps on this runner" });
	});

	test("Stop skips what is left", async () => {
		let n = 0;
		const r = await runFlowSteps([{ id: "a", name: "A", type: "script" }, { id: "b", name: "B", type: "script" }] as Step[], { handlers: { script: ok }, stopped: () => n++ > 0, now });
		expect(r.status).toBe("stopped");
		expect(r.outcomes[1]).toMatchObject({ status: "skipped", skipReason: "stopped" });
	});
});

describe("triggers", () => {
	const from = new Date("2026-01-05T10:00:00Z");
	test("next run is the earliest schedule; pings and manual do not run", () => {
		expect(nextRunOf([{ type: "schedule", every: "1h" }, { type: "schedule", cron: "15 10 * * *", timezone: "UTC" }, { type: "ping", schedule: "1m" }, { type: "manual" }], from)?.toISOString()).toBe("2026-01-05T10:15:00.000Z");
		expect(nextRunOf([{ type: "webhook" }], from)).toBeNull();
	});
	test("problems name the trigger", () => {
		expect(triggerProblems([{ type: "schedule" }, { type: "schedule", every: "5s" }, { type: "ping", schedule: "nope" }])).toEqual([
			'triggers.0: a schedule needs "every" or "cron"',
			"triggers.1: Runs at most every 30 seconds",
			"triggers.2: Use an interval like 30s, 5m or 1h, or a 5-field cron expression",
		]);
	});
	test("events match by name, wildcard and filter", () => {
		const t = { type: "event" as const, on: ["item.*", "run.finished"], filter: { status: "done", project: "*" } };
		expect(eventMatches(t, { name: "item.moved", fields: { status: "done", project: "p1" } })).toBe(true);
		expect(eventMatches(t, { name: "item.moved", fields: { status: "open", project: "p1" } })).toBe(false);
		expect(eventMatches(t, { name: "run.finished", fields: { status: "done" } })).toBe(false);
		expect(eventMatches(t, { name: "doc.saved", fields: { status: "done", project: "p" } })).toBe(false);
		expect(eventMatches({ type: "manual" }, { name: "item.moved" })).toBe(false);
	});
	test("heartbeats: new, healthy, late after grace, stuck", () => {
		const t = { type: "ping" as const, schedule: "1h", graceSeconds: 60, maxRuntimeSeconds: 600 };
		expect(heartbeatState(t, { lastPingAt: null }, from).state).toBe("new");
		const last = new Date(from.getTime() - 60 * 60_000);
		expect(heartbeatState(t, { lastPingAt: last }, from)).toEqual({ state: "healthy", dueAt: new Date(from.getTime() + 60_000) });
		expect(heartbeatState(t, { lastPingAt: last }, new Date(from.getTime() + 61_000)).state).toBe("late");
		expect(heartbeatState(t, { lastPingAt: last, startedAt: new Date(from.getTime() - 11 * 60_000) }, from).state).toBe("stuck");
	});
	test("tokens are prefixed and random", () => {
		const a = newTriggerToken("whk");
		expect(a).toMatch(/^whk_[A-Za-z0-9]{32}$/);
		expect(newTriggerToken("png")).not.toBe(a.replace("whk", "png"));
	});
});

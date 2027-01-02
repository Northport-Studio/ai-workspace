// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Run, RunFixBody } from "@yard/shared/contract";
import { explainText, RunFixes, weekAggregate, weekSummaryText } from "./diagnosis.svelte.ts";
import type { RunApi } from "./runs-api.ts";

/* W42: a fix button sends its fix to `POST /v1/runs/{id}/fix`; Explain and the week's summary only build text. */

const NOW = new Date("2026-12-30T12:00:00Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function run(over: Partial<Run>): Run {
	return {
		id: "run_1",
		number: 1,
		kind: "agent",
		sourceTable: "chat_turn",
		sourceId: "trn_1",
		chatId: null,
		about: null,
		projectId: null,
		itemId: null,
		title: "Add the import",
		status: "succeeded",
		agentAccountId: null,
		agentProvider: "claude",
		startedBy: null,
		machineId: null,
		location: null,
		queuedAt: null,
		startedAt: ago(1),
		endedAt: null,
		durationMs: 60_000,
		testsPassed: null,
		testsFailed: null,
		costCents: null,
		tokensIn: null,
		tokensOut: null,
		diagnosis: null,
		...over,
	};
}

function fakeApi() {
	const calls: { id: string; body: RunFixBody }[] = [];
	const http: RunApi = {
		detail: async () => {
			throw new Error("not used");
		},
		fix: async (id, body) => {
			calls.push({ id, body });
			return { kind: body.kind, message: "Started", chatId: null, remoteRunId: "rr_2" };
		},
	};
	return { http, calls };
}

describe("RunFixes", () => {
	test("Retry on <machine> sends retry_on with the machine", async () => {
		const { http, calls } = fakeApi();
		const fixes = new RunFixes(http);
		const res = await fixes.apply("run_9", { kind: "retry_on", machineId: "mch_2" });
		expect(calls).toEqual([{ id: "run_9", body: { kind: "retry_on", machineId: "mch_2" } }]);
		expect(res?.remoteRunId).toBe("rr_2");
		expect(fixes.busyOf("run_9")).toBeNull();
	});

	test("Wake and Retry send their kind alone", async () => {
		const { http, calls } = fakeApi();
		const fixes = new RunFixes(http);
		await fixes.apply("run_1", { kind: "wake", machineId: null });
		await fixes.apply("run_1", { kind: "retry" });
		expect(calls.map((c) => c.body)).toEqual([{ kind: "wake" }, { kind: "retry" }]);
	});

	test("a failed fix keeps the error and frees the run", async () => {
		const fixes = new RunFixes({
			detail: async () => {
				throw new Error("x");
			},
			fix: async () => {
				throw new Error("No machine to move it to");
			},
		});
		expect(await fixes.apply("run_1", { kind: "retry" })).toBeNull();
		expect(fixes.error).toContain("No machine");
		expect(fixes.busyOf("run_1")).toBeNull();
	});
});

describe("Explain and the week's summary", () => {
	test("Explain names the run and the rule's diagnosis", () => {
		const text = explainText(run({ status: "failed", testsFailed: 2, diagnosis: { cause: "box_oom", text: "bun test ran out of memory.", fixes: [] } }), "Run #1");
		expect(text).toContain("Why did Run #1 fail");
		expect(text).toContain("2 tests failed");
		expect(text).toContain("bun test ran out of memory.");
	});

	test("the week aggregate counts only the last 7 days", () => {
		const runs = [
			run({ id: "a", number: 1, status: "failed", kind: "test", diagnosis: { cause: "timeout", text: "Out of time.", fixes: [] } }),
			run({ id: "b", number: 2, durationMs: 120_000 }),
			run({ id: "c", number: 3, startedAt: ago(24 * 9) }),
		];
		const w = weekAggregate(runs, NOW);
		expect(w.total).toBe(2);
		expect(w.failed).toBe(1);
		expect(w.causes).toEqual([{ cause: "timeout", count: 1 }]);
		const text = weekSummaryText(w, "SHED");
		expect(text).toContain("2 runs, 1 succeeded, 1 failed");
		expect(text).toContain("#1 Add the import: Out of time.");
	});

	test("an empty week says so", () => {
		expect(weekSummaryText(weekAggregate([], NOW), "All projects")).toContain("there were none");
	});
});

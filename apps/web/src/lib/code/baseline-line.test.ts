// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { TestBaselineView, TestRun } from "@yard/shared/contract";
import { baselineHint, baselineLine } from "./baseline-line.ts";

const at = Date.parse("2026-10-11T12:00:00Z");
const baseline = (status: "running" | "ready" | "failed"): NonNullable<TestBaselineView["baseline"]> => ({ id: "tbl_1", repo: "atlas", branch: "main", sha: "a1b2c3d4e5f6", status, failures: [], perCommand: [], error: null, startedAt: "2026-10-11T10:00:00Z", finishedAt: status === "running" ? null : "2026-10-11T10:00:00Z", stale: false });
const run = (over: Partial<TestRun>): TestRun => ({
	id: "r1", command: "bun run e2e", label: "e2e", repo: "atlas", origin: "baseline", processId: null, source: "output", tool: "playwright", unit: "tests",
	passed: 40, failed: 2, skipped: 0, total: 118, totalKind: "exact", current: null, failures: [], lastLine: null, startedAt: "2026-10-11T11:54:00Z", lastReportAt: "2026-10-11T11:59:58Z", state: "running", endedAt: null, exitCode: null,
	...over,
});

describe("the repository block's baseline line", () => {
	test("while a baseline is taken it names the command that runs and its counts", () => {
		expect(baselineLine({ baseline: baseline("running"), configured: true, progress: [run({})] }, at)).toEqual({ text: "Taking test baseline at a1b2c3d, e2e: 42 of 118, 2 failed", tone: "busy" });
		expect(baselineLine({ baseline: baseline("running"), configured: true, progress: [run({ label: "types", source: "activity", passed: 0, failed: 0, total: null, totalKind: null })] }, at)?.text).toBe("Taking test baseline at a1b2c3d, types running");
	});

	test("before any command reported, and once it is over, the line is as before", () => {
		expect(baselineLine({ baseline: baseline("running"), configured: true, progress: [] }, at)?.text).toBe("Taking test baseline at a1b2c3d…");
		expect(baselineLine({ baseline: baseline("ready"), configured: true, progress: [] }, at)?.text).toBe("Baseline a1b2c3d, 2h old, 0 failing");
		expect(baselineLine({ baseline: null, configured: false, progress: [] }, at)).toBeNull();
	});
});

describe("the repo block menu's baseline hint", () => {
	test("its age, and how many fail in the warn tone", () => {
		expect(baselineHint({ baseline: baseline("ready"), configured: true, progress: [] }, at)).toEqual({ text: "2h old", tone: "plain" });
		const failing = { ...baseline("ready"), failures: [{}, {}, {}] } as unknown as NonNullable<TestBaselineView["baseline"]>;
		expect(baselineHint({ baseline: failing, configured: true, progress: [] }, at)).toEqual({ text: "2h old · 3 failing", tone: "warn" });
		expect(baselineHint({ baseline: baseline("running"), configured: true, progress: [] }, at)?.text).toBe("running");
		expect(baselineHint({ baseline: null, configured: false, progress: [] }, at)).toBeNull();
	});
});

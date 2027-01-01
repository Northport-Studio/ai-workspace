// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { TestRun } from "@yard/shared/contract";
import { CodeProblems, problemPlace, testProblems } from "./problems.svelte.ts";

const run = (id: string, startedAt: string, failures: { file: string; name: string }[], repo = "shed-tool", command = "bun test"): TestRun => ({ id, command, label: "test", repo, startedAt, failures }) as unknown as TestRun;

describe("code problems", () => {
	test("only the last run of each command counts", () => {
		const rows = testProblems([run("t1", "2026-12-30T09:00:00Z", [{ file: "a.test.ts", name: "old" }]), run("t2", "2026-12-30T10:00:00Z", [{ file: "b.test.ts", name: "new" }]), run("t3", "2026-12-30T10:00:00Z", [{ file: "c.ts", name: "x" }], "other")], "shed-tool");
		expect(rows.map((r) => r.path)).toEqual(["b.test.ts"]);
		expect(rows[0]!.testRun).toBe("t2");
	});

	test("rows sort errors first and name the place", () => {
		let agent: string | null = null;
		const p = new CodeProblems({ testRuns: () => [run("t1", "2026-12-30T10:00:00Z", [{ file: "z.test.ts", name: "records" }, { file: "y.test.ts", name: "flushes" }])], repo: () => "shed-tool", agent: () => agent, run: () => ({ id: "run_1", number: 1201 }) });
		p.setMarkers("src/a.ts", [{ line: 3, col: 7, severity: "warning", message: "Unreachable code" }]);
		expect(p.rows.map((r) => [r.severity, problemPlace(r)])).toEqual([
			["error", "y.test.ts"],
			["error", "z.test.ts"],
			["warning", "src/a.ts:3:7"],
		]);
		expect(p.counts).toEqual({ errors: 2, warnings: 1 });
		expect(p.fixing).toBeNull();
		agent = "Claude";
		expect(p.fixing).toEqual({ text: "Claude is fixing 2 of these in run #1201", runId: "run_1" });
		expect(p.next(null)?.path).toBe("y.test.ts");
		expect(p.next(p.rows[2]!.id)?.path).toBe("y.test.ts");
	});
});

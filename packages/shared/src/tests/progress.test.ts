import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { failureLine, isTestCommand, OutputProgressReader, ProgressFileReader, stalledText, testRunBaseText, testRunCount, testRunLabel, testRunLine, testRunPercent, testRunResult, testRunsCaption, testRunStateWord, withoutYardRun, type ProgressSnapshot, type TestRunLike } from "./index.ts";

/** Captured from the real tools; how each was made is in `__fixtures__/README.md`. `.cut.txt` is the same run cut off part way. */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", "progress", name), "utf8");

/** Reads a fixture as a run writes it: in pieces that end anywhere, also inside a line. */
function read(name: string, piece = 37): ProgressSnapshot {
	const text = fixture(name);
	const reader = new OutputProgressReader();
	for (let i = 0; i < text.length; i += piece) reader.push(text.slice(i, i + piece));
	return reader.snapshot();
}
const counts = (s: ProgressSnapshot) => ({ tool: s.tool, unit: s.unit, passed: s.passed, failed: s.failed, skipped: s.skipped, total: s.total });
const failed = (s: ProgressSnapshot) => s.failures.map(failureLine);

describe("live output", () => {
	test("Playwright announces its total, in the list, line and dot reporters", () => {
		for (const name of ["playwright-list.txt", "playwright-line.txt", "playwright-dot.txt"]) {
			const s = read(name);
			expect(counts(s)).toEqual({ tool: "playwright", unit: "tests", passed: 5, failed: 2, skipped: 1, total: 8 });
			expect(failed(s)).toEqual(["tests/math.spec.ts › math > multiplies", "tests/text.spec.ts › text > splits"]);
		}
	});

	test("Playwright cut off mid-run: the total is known, one test is over, and it names the test it was at", () => {
		const s = read("playwright-list.cut.txt");
		expect(counts(s)).toEqual({ tool: "playwright", unit: "tests", passed: 1, failed: 0, skipped: 0, total: 8 });
		expect(s.current).toBe("tests/math.spec.ts > math > adds");
	});

	test("bun test counts each test, and has no total until it ends", () => {
		const s = read("bun-test.txt");
		expect(counts(s)).toEqual({ tool: "bun-test", unit: "tests", passed: 5, failed: 2, skipped: 1, total: 8 });
		expect(failed(s)).toEqual(["math.test.ts › math > multiplies", "text.test.ts › text > splits"]);
		const cut = read("bun-test.cut.txt");
		expect(counts(cut)).toEqual({ tool: "bun-test", unit: "tests", passed: 2, failed: 0, skipped: 0, total: null });
		expect(cut.current).toBe("math.test.ts");
	});

	test("bun test under an agent CLI prints only failures: the summary gives the rest", () => {
		expect(counts(read("bun-test-quiet.txt"))).toEqual({ tool: "bun-test", unit: "tests", passed: 5, failed: 2, skipped: 1, total: 8 });
	});

	test("Vitest: a line per file by default, a line per test with the verbose reporter", () => {
		for (const name of ["vitest-default.txt", "vitest-verbose.txt", "vitest-agent.txt"]) {
			const s = read(name);
			expect(counts(s)).toEqual({ tool: "vitest", unit: "tests", passed: 7, failed: 2, skipped: 1, total: 10 });
			expect(failed(s)).toEqual(["vt/math.test.js › math > multiplies", "vt/text.test.js › text > splits"]);
		}
		const cut = read("vitest-default.cut.txt");
		expect(counts(cut)).toEqual({ tool: "vitest", unit: "tests", passed: 4, failed: 1, skipped: 1, total: null });
		expect(failed(cut)).toEqual(["vt/math.test.js › multiplies"]);
	});

	test("Jest reports whole files until its summary, tests with --verbose", () => {
		expect(counts(read("jest-default.txt"))).toEqual({ tool: "jest", unit: "tests", passed: 7, failed: 2, skipped: 1, total: 10 });
		expect(failed(read("jest-verbose.txt"))).toEqual(["jt/text.test.js › text > splits", "jt/math.test.js › math > multiplies"]);
		const cut = read("jest-verbose.cut.txt");
		expect(counts(cut)).toEqual({ tool: "jest", unit: "tests", passed: 3, failed: 1, skipped: 0, total: null });
		// Without --verbose, before the summary: two files are over, both failed.
		const text = fixture("jest-default.txt");
		const reader = new OutputProgressReader();
		reader.push(text.slice(0, text.indexOf("PASS jt/ok.test.js")));
		expect(counts(reader.snapshot())).toEqual({ tool: "jest", unit: "files", passed: 0, failed: 2, skipped: 0, total: null });
	});

	test("pytest: marks per file by default, a line per test with -v, and its collected total", () => {
		for (const name of ["pytest-default.txt", "pytest-verbose.txt"]) {
			const s = read(name);
			expect(counts(s)).toEqual({ tool: "pytest", unit: "tests", passed: 5, failed: 2, skipped: 1, total: 8 });
			expect(failed(s)).toEqual(["tests/test_math.py › test_multiplies", "tests/test_text.py › TestText > test_splits"]);
		}
		expect(counts(read("pytest-quiet.txt"))).toEqual({ tool: "pytest", unit: "tests", passed: 5, failed: 2, skipped: 1, total: null });
	});

	test("pytest cut off inside a line of marks: the marks written so far count", () => {
		const s = read("pytest-default.cut.txt");
		expect(counts(s)).toEqual({ tool: "pytest", unit: "tests", passed: 4, failed: 1, skipped: 1, total: 8 });
		expect(s.current).toBe("tests/test_text.py");
		// The failing test's name comes at the end: until then its file is what is known.
		expect(failed(s)).toEqual(["tests/test_math.py"]);
		expect(counts(read("pytest-verbose.cut.txt"))).toEqual({ tool: "pytest", unit: "tests", passed: 2, failed: 1, skipped: 0, total: 8 });
	});

	test("go test counts packages, and tests with -v or -json; a failed subtest stands for its parent", () => {
		expect(counts(read("go-default.txt"))).toEqual({ tool: "go-test", unit: "packages", passed: 0, failed: 2, skipped: 0, total: null });
		for (const name of ["go-default.txt", "go-verbose.txt", "go-json.txt"]) expect(failed(read(name))).toEqual(["example.com/fx/mathx › TestMultiplies", "example.com/fx/textx › TestText/splits"]);
		expect(counts(read("go-verbose.txt"))).toEqual({ tool: "go-test", unit: "tests", passed: 3, failed: 2, skipped: 1, total: null });
		expect(counts(read("go-json.txt"))).toEqual({ tool: "go-test", unit: "tests", passed: 3, failed: 2, skipped: 1, total: null });
		expect(counts(read("go-verbose.cut.txt"))).toEqual({ tool: "go-test", unit: "tests", passed: 2, failed: 1, skipped: 1, total: null });
	});

	test("Cypress counts each test under its spec, with its suites in the name", () => {
		const s = read("cypress-default.txt");
		expect(counts(s)).toEqual({ tool: "cypress", unit: "tests", passed: 5, failed: 2, skipped: 1, total: 8 });
		expect(failed(s)).toEqual(["math.cy.js › math > multiplies", "text.cy.js › text > splits"]);
		const cut = read("cypress-default.cut.txt");
		expect(counts(cut)).toEqual({ tool: "cypress", unit: "tests", passed: 0, failed: 0, skipped: 0, total: null });
		expect(cut.current).toBe("math.cy.js");
	});

	test("TAP: the plan is the total, wherever it stands; subtests' own points are not counted", () => {
		const s = read("tap-node.txt");
		expect(counts(s)).toEqual({ tool: "tap", unit: "tests", passed: 3, failed: 1, skipped: 1, total: 5 });
		expect(failed(s)).toEqual(["multiplies"]);
		expect(counts(read("tap-node.cut.txt"))).toEqual({ tool: "tap", unit: "tests", passed: 2, failed: 0, skipped: 0, total: null });
	});

	test("the result is the same whatever the size of the pieces", () => {
		for (const name of ["playwright-dot.txt", "pytest-default.txt", "vitest-default.txt", "cypress-default.txt", "go-verbose.txt"]) {
			expect(read(name, 1)).toEqual(read(name, 100_000));
		}
	});

	test("output no reader knows has no counts, only its last line", () => {
		const reader = new OutputProgressReader();
		reader.push("Compiling the suite\nstep 3 of the migration ran\nwaiting for the server");
		const s = reader.snapshot();
		expect(counts(s)).toEqual({ tool: null, unit: "tests", passed: 0, failed: 0, skipped: 0, total: null });
		expect(s.lastLine).toBe("waiting for the server");
	});

	test("lines prefixed by a package runner are read, and a second run in the same output adds up", () => {
		const reader = new OutputProgressReader();
		reader.push(["@yard/api test: bun test v1.4.3 (c6da4a4d3)", "@yard/api test: (pass) a > one [1.00ms]", "@yard/api test:  1 pass", "@yard/web test: bun test v1.4.3 (c6da4a4d3)", "@yard/web test: (fail) b > two [1.00ms]", ""].join("\n"));
		expect(counts(reader.snapshot())).toEqual({ tool: "bun-test", unit: "tests", passed: 1, failed: 1, skipped: 0, total: null });
	});
});

describe("the progress file", () => {
	test("counts, the test running now and failures, one JSON object per line", () => {
		const reader = new ProgressFileReader();
		expect(reader.seen).toBe(false);
		reader.push('{"total": 12}\n{"passed": 3, "failed": 0, "current": "checkout pays by card"}\nnot json\n{"passed": 4, "fai');
		expect(reader.seen).toBe(true);
		expect(reader.snapshot()).toMatchObject({ passed: 3, failed: 0, skipped: 0, total: 12, current: "checkout pays by card" });
		reader.push('led": 1, "failure": {"file": "checkout.feature", "name": "refunds an order"}}\n{"result": "skipped"}\n{"result": "failed", "file": "cart.feature", "name": "empties"}\n');
		expect(reader.snapshot()).toMatchObject({ passed: 4, failed: 2, skipped: 1, failures: [{ file: "checkout.feature", name: "refunds an order" }, { file: "cart.feature", name: "empties" }] });
	});

	test("a file with nothing readable in it does not count as a report", () => {
		const reader = new ProgressFileReader();
		reader.push('hello\n{"other": 1}\n[1,2]\n{"passed": -4}\n');
		expect(reader.seen).toBe(false);
	});
});

const at = Date.parse("2026-10-11T10:06:00Z");
const run = (over: Partial<TestRunLike> = {}): TestRunLike => ({
	command: "bun run e2e",
	label: "e2e",
	source: "output",
	unit: "tests",
	passed: 40,
	failed: 2,
	skipped: 0,
	total: 118,
	totalKind: "exact",
	current: null,
	failures: [],
	lastLine: null,
	startedAt: "2026-10-11T10:00:00Z",
	lastReportAt: "2026-10-11T10:05:50Z",
	state: "running",
	endedAt: null,
	exitCode: null,
	...over,
});

describe("the wording", () => {
	test("a failed run's check on the base branch: all there before, some new, none there, checking, no result, not checked", () => {
		const a = { file: "src/a.test.ts", name: "a" };
		const b = { file: "src/b.test.ts", name: "b" };
		const base = (over: Partial<NonNullable<TestRunLike["base"]>>) => ({ branch: "main", sha: "a1b2c3d4e5", state: "checked" as const, alsoOnBase: [a, b], new: [], why: null, ...over });
		const failed = run({ state: "failed", failures: [a, b] });
		expect(testRunBaseText({ ...failed, base: base({}) })).toBe("All 2 fail on main@a1b2c3d too");
		expect(testRunBaseText({ ...failed, base: base({ alsoOnBase: [a] }) })).toBe("It fails on main@a1b2c3d too");
		expect(testRunBaseText({ ...failed, base: base({ alsoOnBase: [a], new: [b] }) })).toBe("1 new, 1 also fails on main@a1b2c3d");
		expect(testRunBaseText({ ...failed, base: base({ alsoOnBase: [], new: [a, b] }) })).toBe("2 new: none fail on main@a1b2c3d");
		expect(testRunBaseText({ ...failed, base: base({ state: "checking", alsoOnBase: [] }) })).toBe("Checking on main…");
		expect(testRunBaseText({ ...failed, base: base({ state: "no_result", alsoOnBase: [], why: "setup: setup exited with code 1" }) })).toBe("No result on main@a1b2c3d: setup: setup exited with code 1");
		expect(testRunBaseText(failed)).toBe("Not checked on the base branch");
		expect(testRunBaseText(run({ state: "passed", failed: 0, failures: [] }))).toBeNull();
	});

	test("the status line: counts of the total, the failed count from the first failure, how long", () => {
		expect(testRunLine(run(), at)).toBe("e2e: 42 of 118, 2 failed, 6 min");
		expect(testRunLine(run({ failed: 0, passed: 42 }), at)).toBe("e2e: 42 of 118, 6 min");
	});

	test("an estimated total reads 'about'; without a total there is no percent", () => {
		expect(testRunCount(run({ totalKind: "estimate" }))).toBe("42 of about 118");
		expect(testRunPercent(run({ totalKind: "estimate" }))).toBe(35);
		expect(testRunCount(run({ total: null, totalKind: null }))).toBe("42 done");
		expect(testRunPercent(run({ total: null, totalKind: null }))).toBeNull();
		// A run that went past its estimate has no total any more.
		expect(testRunCount(run({ total: 30, totalKind: "estimate" }))).toBe("42 done");
		expect(testRunCount(run({ unit: "files", total: null, passed: 3, failed: 0 }))).toBe("3 files done");
	});

	test("without counts: the last output and its age, never a number of tests", () => {
		const quiet = run({ source: "activity", passed: 0, failed: 0, total: null, totalKind: null, lastLine: "waiting for the server" });
		expect(testRunLine(quiet, at)).toBe("e2e: running 6 min, last output 10 s ago");
		expect(testRunPercent(quiet)).toBeNull();
		expect(testRunLine({ ...quiet, lastReportAt: null }, at)).toBe("e2e: running 6 min");
	});

	test("a run with no report for 3 minutes is stalled, until it reports again", () => {
		expect(stalledText(run({ lastReportAt: "2026-10-11T10:03:01Z" }), at)).toBeNull();
		expect(stalledText(run({ lastReportAt: "2026-10-11T10:01:30Z" }), at)).toBe("No output for 4 min");
		expect(testRunLine(run({ lastReportAt: "2026-10-11T10:01:30Z" }), at)).toBe("e2e: 42 of 118, 2 failed, 6 min, no output for 4 min");
		expect(stalledText(run({ lastReportAt: "2026-10-11T10:01:30Z", state: "stopped" }), at)).toBeNull();
	});

	test("each ending has its own words", () => {
		const ended = { endedAt: "2026-10-11T10:14:00Z" };
		expect(testRunResult(run({ ...ended, state: "passed", passed: 118, failed: 0 }))).toBe("118 passed in 14 min");
		expect(testRunResult(run({ ...ended, state: "failed", passed: 115, failed: 3 }))).toBe("3 of 118 failed in 14 min");
		expect(testRunResult(run({ ...ended, state: "stopped" }))).toBe("Stopped after 14 min, 42 of 118 done, 2 failed");
		expect(testRunResult(run({ ...ended, state: "timed_out", failed: 0, passed: 42 }))).toBe("Timed out after 14 min, 42 of 118 done");
		expect(testRunResult(run({ ...ended, state: "oom", failed: 0, passed: 42, total: null }))).toBe("Killed for memory after 14 min, 42 done");
		// A SIGKILL that was not memory says what it was, when `yard run` could tell; a stop by Yard says why.
		expect(testRunResult(run({ ...ended, state: "killed", failed: 0, passed: 42, total: null, cause: "killed by a signal from inside the box (not memory, not Yard)" }))).toBe("Killed after 14 min, 42 done: killed by a signal from inside the box (not memory, not Yard)");
		expect(testRunResult(run({ ...ended, state: "killed", failed: 0, passed: 42, total: null }))).toBe("Killed after 14 min, 42 done");
		expect(testRunResult(run({ ...ended, state: "stopped", failed: 0, passed: 42, total: null, cause: "stopped by Yard: the box was stopped after a while with no activity" }))).toBe("Stopped after 14 min, 42 done: stopped by Yard: the box was stopped after a while with no activity");
		expect(testRunStateWord({ state: "killed", failed: 0 })).toBe("Killed");
		expect(testRunResult(run({ ...ended, state: "failed", source: "activity", exitCode: 2 }))).toBe("Failed after 14 min (exit code 2)");
		expect(testRunResult(run({ ...ended, state: "passed", source: "activity" }))).toBe("Ended without an error after 14 min");
	});

	test("several runs: the oldest is named, the others are counted", () => {
		const newer = run({ label: "unit", startedAt: "2026-10-11T10:04:00Z", total: null, totalKind: null, passed: 7, failed: 0 });
		expect(testRunsCaption([newer, run()], at)).toBe("e2e: 42 of 118, 2 failed, 6 min, +1 more");
		expect(testRunsCaption([run({ state: "passed", endedAt: "2026-10-11T10:05:00Z" })], at)).toBeNull();
	});

	test("a command's short name, and which commands are test runs", () => {
		expect(testRunLabel("bun run e2e")).toBe("e2e");
		expect(testRunLabel("bun /opt/yard/yard.ts run --memory 8g -- bun run e2e:changed --quick")).toBe("e2e:changed");
		expect(testRunLabel("npx playwright test --project=chromium")).toBe("playwright");
		expect(withoutYardRun("sh -c bun /opt/yard/yard.ts run -- sh e2e.sh")).toBe("sh e2e.sh");
		expect(testRunLabel("sh e2e.sh")).toBe("e2e.sh");
		expect(testRunLabel("go test ./...")).toBe("go test");
		expect(testRunLabel("python -m pytest -q tests")).toBe("pytest");
		expect(testRunLabel("sh -c 'CI=1 pnpm test:e2e'")).toBe("test:e2e");
		for (const command of ["bun run e2e", "npx playwright test", "go test ./...", "pytest -q", "cargo test", "bun test ./e2e --timeout 180000", "sh -c 'npm run test:unit'"]) expect(isTestCommand(command)).toBe(true);
		for (const command of ["sleep 90.5", "bun run dev", "tail -f test.log", "node server.js"]) expect(isTestCommand(command)).toBe(false);
	});
});

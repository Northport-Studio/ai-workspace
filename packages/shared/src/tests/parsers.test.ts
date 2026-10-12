import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Failure, type TestFormat, compareFailures, describeFailure, parseTestOutput } from "./index.ts";

/** Captured from the real tools; how each was made is in `__fixtures__/README.md`. */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", name), "utf8");
const parse = (format: TestFormat, name: string, exit: number | null) => parseTestOutput(format, { output: fixture(name), exit });
const names = (r: ReturnType<typeof parse>) => (r.ok ? r.failures.map(describeFailure) : r.why);

describe("bun test", () => {
	test("a passing run has no failures", () => {
		expect(parse("bun-test", "bun-pass.txt", 0)).toEqual({ ok: true, failures: [] });
	});

	test("failing tests carry their file and title path", () => {
		expect(names(parse("bun-test", "bun-fail.txt", 1))).toEqual([
			"src/math.test.ts › math > subtracts",
			"src/math.test.ts › math > nested > multiplies > big",
			"src/math.test.ts › top level fails",
		]);
	});

	test("a file that fails to load is a load error", () => {
		expect(names(parse("bun-test", "bun-load-error.txt", 1))).toEqual([
			"src/broken.test.ts › src/broken.test.ts (load error)",
			"src/math.test.ts › math > subtracts",
			"src/math.test.ts › math > nested > multiplies > big",
			"src/math.test.ts › top level fails",
			"src/throws.test.ts › src/throws.test.ts (load error)",
		]);
	});

	test("a test past --timeout fails", () => {
		expect(names(parse("bun-test", "bun-timeout.txt", 1))).toEqual(["e2e/slow.test.ts › journey times out"]);
	});

	test("bun --filter output keeps each package's failures apart", () => {
		expect(names(parse("bun-test", "bun-filter.txt", 1))).toEqual(["@m/a/src/x.test.ts › a breaks"]);
	});

	test("a truncated run has no result, even with failures printed", () => {
		expect(parse("bun-test", "bun-truncated.txt", 143)).toEqual({ ok: false, why: "no test summary in the output" });
	});

	test("an OOM-killed run has no result", () => {
		expect(parse("bun-test", "bun-oom.txt", 137)).toEqual({ ok: false, why: "killed: out of memory" });
	});

	test("a run stopped at its timeout has no result", () => {
		expect(parse("bun-test", "bun-fail.txt", null)).toEqual({ ok: false, why: "timed out" });
	});

	test("empty output has no result", () => {
		expect(parseTestOutput("bun-test", { output: "", exit: 0 }).ok).toBe(false);
		expect(parseTestOutput("bun-test", { output: " 0 pass\n 0 fail\n", exit: 0 })).toEqual({ ok: false, why: "no tests ran" });
	});
});

describe("playwright", () => {
	test("JSON report: failed tests fail, flaky ones pass", () => {
		expect(names(parse("playwright", "pw-json.json", 1))).toEqual(["notes.spec.ts › notes > keeps a title"]);
	});

	test("list reporter: the last result counts", () => {
		expect(names(parse("playwright", "pw-list.txt", 1))).toEqual(["tests/notes.spec.ts › notes > keeps a title"]);
	});

	test("a run that aborted before any test has no result", () => {
		const json = parse("playwright", "pw-json-load-error.json", 1);
		expect(json.ok).toBe(false);
		expect(!json.ok && json.why).toStartWith("playwright ran no tests: Error: Cannot find module 'missing'");
		expect(parse("playwright", "pw-list-load-error.txt", 1)).toEqual({ ok: false, why: "no test summary in the output" });
	});

	test("an OOM-killed run has no result", () => {
		expect(parse("playwright", "pw-list.txt", 137)).toEqual({ ok: false, why: "killed: out of memory" });
	});

	test("a truncated list run has no result", () => {
		const head = fixture("pw-list.txt").split("\n").slice(0, 12).join("\n");
		expect(parseTestOutput("playwright", { output: head, exit: 143 }).ok).toBe(false);
	});
});

describe("tsc", () => {
	const expected = [
		"src/bad.ts › TS2322: Type 'string' is not assignable to type 'number'.",
		"src/bad.ts › TS2339: Property 'nope' does not exist on type 'string'.",
		"src/x.test.ts › TS2307: Cannot find module 'bun:test' or its corresponding type declarations.",
	];

	test("plain output", () => {
		expect(names(parse("tsc", "tsc-plain.txt", 2))).toEqual(expected);
	});

	test("pretty output, colours and all", () => {
		expect(names(parse("tsc", "tsc-pretty.txt", 2))).toEqual(expected);
	});

	test("bun --filter typecheck over two projects", () => {
		expect(names(parse("tsc", "tsc-filter.txt", 2))).toEqual([
			"@m/b/src/bad.ts › TS2322: Type 'number' is not assignable to type 'string'.",
			"@m/b/src/y.test.ts › TS2307: Cannot find module 'bun:test' or its corresponding type declarations.",
			"@m/a/src/bad.ts › TS2322: Type 'string' is not assignable to type 'number'.",
			"@m/a/src/bad.ts › TS2339: Property 'nope' does not exist on type 'string'.",
			"@m/a/src/x.test.ts › TS2307: Cannot find module 'bun:test' or its corresponding type declarations.",
		]);
	});

	test("a clean run prints nothing and exits 0", () => {
		expect(parseTestOutput("tsc", { output: "", exit: 0 })).toEqual({ ok: true, failures: [] });
	});

	test("a failing exit with nothing listed, or a kill, has no result", () => {
		expect(parseTestOutput("tsc", { output: "", exit: 2 }).ok).toBe(false);
		expect(parseTestOutput("tsc", { output: "src/bad.ts(1,1): error TS1: x", exit: 143 }).ok).toBe(false);
		expect(parse("tsc", "tsc-plain.txt", 137)).toEqual({ ok: false, why: "killed: out of memory" });
		const killed = fixture("tsc-filter.txt").replace("@m/a typecheck: Exited with code 2", "@m/a typecheck: Exited with code 137");
		expect(parseTestOutput("tsc", { output: killed, exit: 1 })).toEqual({ ok: false, why: "@m/a: killed: out of memory" });
	});

	test("a type error whose line moved is the same failure", () => {
		const a = parseTestOutput("tsc", { output: "src/a.ts(3,1): error TS2322: Type 'x'.", exit: 2 });
		const b = parseTestOutput("tsc", { output: "src/a.ts(9,4): error TS2322: Type 'x'.", exit: 2 });
		expect(a.ok && b.ok && compareFailures(a.failures, b.failures).alsoOnBase).toHaveLength(1);
	});
});

describe("compareFailures", () => {
	const t = (name: string): Failure => ({ kind: "test", file: "a.test.ts", name });

	test("sorts into new, also on base and fixed", () => {
		const r = compareFailures([t("x"), t("y")], [t("y"), t("z")]);
		expect(r).toEqual({ new: [t("z")], alsoOnBase: [t("y")], fixed: [t("x")] });
	});

	test("counts identical failures", () => {
		const r = compareFailures([t("x")], [t("x"), t("x")]);
		expect(r).toEqual({ new: [t("x")], alsoOnBase: [t("x")], fixed: [] });
	});

	test("a worktree that adds one failure to a failing base", () => {
		const base = parse("bun-test", "bun-fail.txt", 1);
		if (!base.ok) throw new Error(base.why);
		const current = [...base.failures, t("keeps a title")];
		const r = compareFailures(base.failures, current);
		expect(r.new).toEqual([t("keeps a title")]);
		expect(r.alsoOnBase).toHaveLength(3);
		expect(r.fixed).toHaveLength(0);
	});
});

describe("junit (vitest run --reporter=junit)", () => {
	test("a passing run has no failures; skipped tests are not failures", () => {
		expect(parse("junit", "vitest-junit-pass.txt", 0)).toEqual({ ok: true, failures: [] });
	});

	test("failing tests carry their file and title path, with entities decoded", () => {
		expect(names(parse("junit", "vitest-junit.txt", 1))).toEqual(["src/math.test.ts › math > adding > carries over > ten", "src/ok.test.ts › throws"]);
	});

	test("a file that fails to load is a load error", () => {
		expect(names(parse("junit", "vitest-junit-load-error.txt", 1))).toEqual(["src/broken.test.ts › src/broken.test.ts (load error)", "src/ok.test.ts › throws"]);
	});

	test("no report, or one cut off, has no result", () => {
		expect(parseTestOutput("junit", { output: "Error: vitest not found\n", exit: 1 })).toEqual({ ok: false, why: "no JUnit report in the output" });
		const cut = fixture("vitest-junit.txt").split("\n").slice(0, 12).join("\n");
		expect(parseTestOutput("junit", { output: cut, exit: 143 })).toEqual({ ok: false, why: "the JUnit report is cut off" });
	});
});

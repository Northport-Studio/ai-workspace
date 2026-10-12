import { parseBunTest } from "./bun-test.ts";
import { parseJunit } from "./junit.ts";
import { parsePlaywright } from "./playwright.ts";
import { parseTsc } from "./tsc.ts";
import { OOM_EXIT, type ParseResult, type RunOutput, type TestFormat, outputLines, splitFilterOutput } from "./types.ts";

export * from "./types.ts";
export * from "./compare.ts";
export * from "./progress.ts";
export * from "./progress-text.ts";
export { parseBunTest, parseJunit, parsePlaywright, parseTsc };

/**
 * Reads a test or typecheck command's output in the given format. A run killed at the memory limit (exit 137) or
 * stopped at its timeout has no result, whatever it printed before.
 */
export function parseTestOutput(format: TestFormat, run: RunOutput): ParseResult {
	if (run.exit === OOM_EXIT) return { ok: false, why: "killed: out of memory" };
	if (run.exit === null) return { ok: false, why: "timed out" };
	const lines = outputLines(run.output);
	if (format === "playwright") return parsePlaywright(lines);
	if (format === "junit") return parseJunit(lines);
	const segments = splitFilterOutput(lines);
	const killed = segments.find((s) => s.exit === OOM_EXIT);
	if (killed) return { ok: false, why: `${killed.pkg}: killed: out of memory` };
	switch (format) {
		case "bun-test":
			return parseBunTest(segments);
		case "tsc":
			return parseTsc(segments, run.exit);
	}
}

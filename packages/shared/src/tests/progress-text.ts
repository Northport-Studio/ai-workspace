/**
 * A test run in the words the status line, the chat's background list, the `yard` command and the agent's prompt
 * use, so they all say the same. Plain logic over the `TestRun` shape (`../contract/test-runs.ts`).
 */
import type { ProgressFailure, ProgressUnit } from "./progress.ts";

/** What these need of a test run. */
export interface TestRunLike {
	command: string;
	label: string;
	source: "output" | "file" | "activity";
	unit: ProgressUnit;
	passed: number;
	failed: number;
	skipped: number;
	total: number | null;
	totalKind: "exact" | "estimate" | null;
	current: string | null;
	failures: ProgressFailure[];
	lastLine: string | null;
	startedAt: string;
	lastReportAt: string | null;
	state: "running" | "passed" | "failed" | "stopped" | "timed_out" | "oom" | "killed";
	endedAt: string | null;
	exitCode: number | null;
	cause?: string | null;
	/** The same command run on the base branch (`yard tests base`). */
	base?: TestRunBaseLike;
}

/** What these need of a run's check on the base branch (`TestRunBase`). */
export interface TestRunBaseLike {
	branch: string;
	sha: string;
	state: "checking" | "checked" | "no_result";
	alsoOnBase: ProgressFailure[];
	new: ProgressFailure[];
	why: string | null;
}

/** A run that reported nothing for this long is marked as stalled. */
export const STALLED_AFTER_MS = 3 * 60_000;

const TEST_WORD = /(^|[\s/:._-])(e2e|test|tests|spec|specs|playwright|vitest|jest|pytest|cypress|mocha|ava|rspec|phpunit|tap)($|[\s/:._-])/i;
/** A command line that starts a test run: `bun run e2e`, `npx playwright test`, `go test ./...`, `pytest -q`. */
export function isTestCommand(command: string): boolean {
	const text = unwrapCommand(command);
	if (/^(sleep|tail|cat|less|watch|echo|cd|ls|rg|grep|git)\b/.test(text)) return false;
	return TEST_WORD.test(text.split(/\s+(?:\||&&|;|>)\s*/)[0] ?? "") || /^(cargo|go|dotnet|mix|swift|deno|bun|gradle|\.\/gradlew|mvn|make|just|rake|tox|nox) (test|check)\b/.test(text);
}

/**
 * `bun /opt/yard/yard.ts run --memory 8g -- bun run e2e` as the command it runs: `bun run e2e`. Also behind the shell
 * an agent's tool started it with (`bash -c yard run -- bun run e2e`).
 */
export const withoutYardRun = (command: string): string => command.replace(/^(?:(?:ba|da|z)?sh\s+-l?c\s+)?(?:\S*\bbun\s+)?\S*\byard(?:\.ts)?\s+run\b.*?\s--\s+/, "");

/** The command a wrapper runs: `yard run [--memory 8g] -- <command>`, `sh -c '<command>'`, `timeout 600 <command>`. */
export function unwrapCommand(command: string): string {
	let text = command.trim();
	for (let i = 0; i < 4; i++) {
		const before = text;
		text = withoutYardRun(text)
			.replace(/^(?:ba|z|da)?sh\s+-l?c\s+(['"]?)(.*)\1$/s, "$2")
			.replace(/^(?:exec|nohup|setsid|time)\s+/, "")
			.replace(/^timeout\s+(?:-\S+\s+)*\S+\s+/, "")
			.replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, "")
			.trim();
		if (text === before) break;
	}
	return text;
}

/**
 * A short name for a test command: the script it runs (`bun run e2e` is "e2e"), else the tool (`npx playwright test`
 * is "playwright", `go test ./...` is "go test"), else its first words.
 */
export function testRunLabel(command: string): string {
	const text = unwrapCommand(command);
	const script = /^(?:bun|npm|pnpm|yarn)(?:\s+--?[\w-]+(?:[= ]\S+)?)*\s+run\s+(?:--?[\w-]+\s+)*([\w:.@/-]+)/.exec(text) ?? /^(?:pnpm|yarn|make|just|task)\s+([\w:.@/-]+)/.exec(text);
	if (script) return script[1]!.slice(0, 40);
	const words = text.split(/\s+/).filter((w) => !/^(npx|bunx|pnpx|uvx|pnpm|yarn|dlx|exec|python3?|-m|poetry|uv|run|node|sh|bash|zsh|--)$/.test(w));
	const tool = (words[0] ?? text).replace(/^.*\//, "");
	if (/^(go|bun|cargo|deno|dotnet|mix|swift|node)$/.test(tool) && /^(test|--test)$/.test(words[1] ?? "")) return `${tool} test`;
	return (tool || "tests").slice(0, 40);
}

/** "45 s", "12 min", "1 h 05 min". */
export function spanText(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** How long the run took, or has taken so far. */
export const testRunTook = (run: Pick<TestRunLike, "startedAt" | "endedAt">, now: number): string => spanText((run.endedAt ? Date.parse(run.endedAt) : now) - Date.parse(run.startedAt));

/** Tests (or files, or packages) that are over. */
export const testRunFinished = (run: Pick<TestRunLike, "passed" | "failed" | "skipped">): number => run.passed + run.failed + run.skipped;

/** Whether anything is counted: a recognised tool or a progress file reported at least once. */
export const hasCounts = (run: Pick<TestRunLike, "source">): boolean => run.source !== "activity";

/**
 * The total to show: the announced one, or the estimate while the run has not gone past it. Null otherwise; with a
 * null total there is no bar and no percent.
 */
export function testRunTotal(run: Pick<TestRunLike, "total" | "totalKind" | "unit" | "passed" | "failed" | "skipped" | "source">): { total: number; estimate: boolean } | null {
	if (!hasCounts(run) || run.total === null || run.total <= 0 || run.unit !== "tests") return null;
	const estimate = run.totalKind === "estimate";
	if (testRunFinished(run) > run.total) return null;
	return { total: run.total, estimate };
}

/** Whole percent done, 0 to 100; null when the total is not known. */
export function testRunPercent(run: Parameters<typeof testRunTotal>[0]): number | null {
	const total = testRunTotal(run);
	return total ? Math.min(100, Math.floor((testRunFinished(run) / total.total) * 100)) : null;
}

const unitWord = (unit: ProgressUnit, n: number) => (unit === "tests" ? "" : ` ${unit === "files" ? (n === 1 ? "file" : "files") : n === 1 ? "package" : "packages"}`);

/** "42 of 118", "42 of about 118", "42 done", "3 files done": how far it is, without the failures. */
export function testRunCount(run: Parameters<typeof testRunTotal>[0]): string {
	const finished = testRunFinished(run);
	const total = testRunTotal(run);
	if (total) return `${finished} of ${total.estimate ? "about " : ""}${total.total}`;
	return `${finished}${unitWord(run.unit, finished)} done`;
}

/** Minutes without any report, once that is `STALLED_AFTER_MS` or more; null while it is moving, ended, or unreadable. */
export function stalledMinutes(run: Pick<TestRunLike, "state" | "lastReportAt">, now: number): number | null {
	if (run.state !== "running" || !run.lastReportAt) return null;
	const quiet = now - Date.parse(run.lastReportAt);
	return quiet >= STALLED_AFTER_MS ? Math.floor(quiet / 60_000) : null;
}

/** "No output for 4 min", or null. */
export function stalledText(run: Pick<TestRunLike, "state" | "lastReportAt">, now: number): string | null {
	const minutes = stalledMinutes(run, now);
	return minutes === null ? null : `No output for ${minutes} min`;
}

/** "Last output 20 s ago", for a run whose output says nothing countable. */
export function lastOutputText(run: Pick<TestRunLike, "lastReportAt">, now: number): string | null {
	return run.lastReportAt ? `Last output ${spanText(now - Date.parse(run.lastReportAt))} ago` : null;
}

/**
 * A running test run as one line: "e2e: 42 of 118, 2 failed, 6 min". Without counts: "e2e: running 6 min, last
 * output 20 s ago", or "e2e: running 6 min" when its output cannot be read.
 */
export function testRunLine(run: TestRunLike, now: number): string {
	const took = testRunTook(run, now);
	if (run.state !== "running") return `${run.label}: ${testRunResult(run)}`;
	const stalled = stalledText(run, now);
	if (!hasCounts(run)) {
		const last = stalled ?? lastOutputText(run, now);
		return `${run.label}: running ${took}${last ? `, ${last.charAt(0).toLowerCase()}${last.slice(1)}` : ""}`;
	}
	return `${run.label}: ${testRunCount(run)}${run.failed ? `, ${run.failed} failed` : ""}, ${took}${stalled ? `, ${stalled.charAt(0).toLowerCase()}${stalled.slice(1)}` : ""}`;
}

/**
 * How a run ended, each ending in its own words: "118 passed in 14 min", "3 of 118 failed", "Stopped after 6 min, 42
 * of 118 done", "Timed out after 30 min", "Killed for memory after 6 min". A run without counts says how it exited.
 */
export function testRunResult(run: TestRunLike, now = Date.now()): string {
	const took = testRunTook(run, now);
	const counted = hasCounts(run);
	const finished = testRunFinished(run);
	const ran = run.unit === "tests" ? Math.max(run.total ?? 0, finished) : finished;
	const far = counted ? `, ${testRunCount(run)}${testRunTotal(run) ? " done" : ""}${run.failed ? `, ${run.failed} failed` : ""}` : "";
	switch (run.state) {
		case "running":
			return `Running ${took}`;
		case "passed":
			if (!counted) return `Ended without an error after ${took}`;
			return `${run.passed}${unitWord(run.unit, run.passed)} passed in ${took}${run.skipped ? `, ${run.skipped} skipped` : ""}`;
		case "failed":
			if (!counted || run.failed === 0) return `Failed after ${took}${run.exitCode !== null ? ` (exit code ${run.exitCode})` : ""}${counted && finished ? `, ${run.passed} passed` : ""}`;
			return `${run.failed} of ${ran}${unitWord(run.unit, ran)} failed in ${took}`;
		case "stopped":
			return `Stopped after ${took}${far}${run.cause ? `: ${run.cause}` : ""}`;
		case "timed_out":
			return `Timed out after ${took}${far}`;
		case "oom":
			return `Killed for memory after ${took}${far}`;
		case "killed":
			return `Killed after ${took}${far}${run.cause ? `: ${run.cause}` : ""}`;
	}
}

/**
 * What a failed run's check on the base branch says: "All 14 fail on main too", "2 new, 12 also fail on main" ("1 also fails"),
 * "Checking on main…", "No result on main: setup: …"; "Not checked on the base branch" for a failed run nobody checked.
 * Null for a run with nothing to check.
 */
export function testRunBaseText(run: Pick<TestRunLike, "state" | "failures" | "base">): string | null {
	const b = run.base;
	if (!b) return run.state === "failed" && run.failures.length > 0 ? "Not checked on the base branch" : null;
	const at = `${b.branch}@${b.sha.slice(0, 7)}`;
	if (b.state === "checking") return `Checking on ${b.branch}…`;
	if (b.state === "no_result") return `No result on ${at}${b.why ? `: ${b.why}` : ""}`;
	if (!b.new.length) return `${b.alsoOnBase.length === 1 ? "It fails" : `All ${b.alsoOnBase.length} fail`} on ${at} too`;
	if (!b.alsoOnBase.length) return `${b.new.length} new: ${b.new.length === 1 ? "it passes" : "none fail"} on ${at}`;
	return `${b.new.length} new, ${b.alsoOnBase.length} also ${b.alsoOnBase.length === 1 ? "fails" : "fail"} on ${at}`;
}

/** The word next to a run's status colour. */
export function testRunStateWord(run: Pick<TestRunLike, "state" | "failed">): string {
	if (run.state === "running") return run.failed ? "Failed" : "Running";
	return { passed: "Passed", failed: "Failed", stopped: "Stopped", timed_out: "Timed out", oom: "Out of memory", killed: "Killed" }[run.state];
}

/** A failure as one line: `tests/a.spec.ts › math > adds`; the file alone when the name is not known yet. */
export const failureLine = (f: ProgressFailure): string => (f.file && f.name ? `${f.file} › ${f.name}` : f.file || f.name || "A test");

/**
 * Several runs as the status line names them: the oldest one still running, and "+1 more" for the others (and for
 * `others`: work running beside them that is no test run). Null when none runs.
 */
export function testRunsCaption(runs: TestRunLike[], now: number, others = 0): string | null {
	const running = runs.filter((r) => r.state === "running").sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
	const first = running[0];
	if (!first) return null;
	const more = running.length - 1 + others;
	return `${testRunLine(first, now)}${more > 0 ? `, +${more} more` : ""}`;
}

/** Any run still going has a failing test. */
export const testRunsFailing = (runs: Pick<TestRunLike, "state" | "failed">[]): boolean => runs.some((r) => r.state === "running" && r.failed > 0);

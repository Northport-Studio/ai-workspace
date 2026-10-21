/**
 * Test and typecheck output, read into a list of failures so a project's run can be compared with its base branch's.
 * One parser per format; each one returns `ok: false` with a reason when the output has no recognisable result (no
 * summary, an empty run, a killed process), never an empty list: "could not read it" must not pass for "nothing
 * fails".
 */

/** `junit`: a JUnit XML report on stdout, as `vitest run --reporter=junit` writes it. */
export const TEST_FORMATS = ["bun-test", "playwright", "tsc", "junit"] as const;
export type TestFormat = (typeof TEST_FORMATS)[number];
/**
 * What a command of `tests.run` may be read as: a test config's formats, or `progress`, the readers that follow any
 * `yard run` (`./progress.ts`), so an agent's own command run again on the base is read the way its run was.
 */
export const RUN_FORMATS = [...TEST_FORMATS, "progress"] as const;
export type RunFormat = (typeof RUN_FORMATS)[number];

export interface Failure {
	kind: "test" | "type";
	/** The test file, or the file with the type error, as the tool prints it (relative to where it ran). */
	file: string;
	/**
	 * A test's title path (`describe > name`), or a type error's `TSxxxx:<message>` without its line number, so an
	 * error whose line shifted still matches.
	 */
	name: string;
}

export type ParseResult = { ok: true; failures: Failure[] } | { ok: false; why: string };

export interface RunOutput {
	/** stdout and stderr together, in the order they were written. */
	output: string;
	/** The exit code; null when the run was stopped at its timeout. */
	exit: number | null;
}

/** The exit code of a process killed with SIGKILL, which is how the kernel ends one at its memory limit. */
export const OOM_EXIT = 137;

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s: string): string => s.replace(ANSI, "");

/** A line-oriented copy of the output: no colours, no carriage returns. */
export function outputLines(output: string): string[] {
	return stripAnsi(output).replace(/\r\n?/g, "\n").split("\n");
}

export interface Segment {
	/** The workspace package a `bun --filter` line came from (`@yard/api`), or null for plain output. */
	pkg: string | null;
	lines: string[];
	/** The `Exited with code N` that `bun --filter` printed for this package, or null. */
	exit: number | null;
}

const FILTER_EXIT = /^(\S+) (\S+): Exited with code (\d+)$/;

/**
 * Splits `bun --filter '*' <script>` output (every line prefixed `<package> <script>: `, packages interleaved) into one
 * segment per package. Output without those prefixes is one segment.
 */
export function splitFilterOutput(lines: string[]): Segment[] {
	const prefixes = new Map<string, { pkg: string; exit: number | null; lines: string[] }>();
	for (const line of lines) {
		const m = FILTER_EXIT.exec(line);
		if (m) prefixes.set(`${m[1]} ${m[2]}:`, { pkg: m[1]!, exit: Number(m[3]), lines: [] });
	}
	if (prefixes.size === 0) return [{ pkg: null, lines, exit: null }];
	for (const line of lines) {
		const colon = line.indexOf(": ");
		const key = colon < 0 ? line.endsWith(":") ? line : null : line.slice(0, colon + 1);
		const seg = key ? prefixes.get(key) : undefined;
		if (!seg) continue;
		const rest = line.slice(key!.length).replace(/^ /, "");
		if (!FILTER_EXIT.test(line)) seg.lines.push(rest);
	}
	return [...prefixes.values()].map((s) => ({ pkg: s.pkg, lines: s.lines, exit: s.exit }));
}

/** A failure's file, under the package it came from in `bun --filter` output. */
export const inPackage = (pkg: string | null, file: string): string => (pkg ? (file ? `${pkg}/${file}` : pkg) : file);

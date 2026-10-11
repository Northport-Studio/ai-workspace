/**
 * How far a test run is, read from its output while it is being written. The tool is recognised from the output
 * itself (never from a repository's config), one reader per tool; output no reader knows gives no counts, only its
 * last line. `ProgressFileReader` reads the JSON lines a run writes to `$YARD_TEST_PROGRESS` instead
 * (`docs/public/test-progress.md`). Captured output of each tool is in `__fixtures__/progress/`.
 */
import { stripAnsi } from "./types.ts";

export const TEST_TOOLS = ["playwright", "bun-test", "vitest", "jest", "pytest", "go-test", "cypress", "tap"] as const;
export type TestTool = (typeof TEST_TOOLS)[number];

/** What the counts count. Some tools only print a line per file (Jest) or per package (`go test`) until they end. */
export type ProgressUnit = "tests" | "files" | "packages";

export interface ProgressFailure {
	/** The test file (or Go package) as the tool prints it; empty when the output does not say. */
	file: string;
	/** The test's title path (`describe > name`); empty when only the file is known yet. */
	name: string;
}

export interface ProgressSnapshot {
	tool: TestTool | null;
	unit: ProgressUnit;
	passed: number;
	failed: number;
	skipped: number;
	/** The total the tool announced (Playwright's "Running N tests", pytest's "collected N items"), else null. */
	total: number | null;
	/** The test file or test title being run now. */
	current: string | null;
	/** The failures so far, the first `MAX_FAILURES` of them. */
	failures: ProgressFailure[];
	/** The last line of output that was not empty. */
	lastLine: string | null;
}

/** At most this many failures are kept by name; `failed` still counts them all. */
export const MAX_FAILURES = 50;
const MAX_LINE = 200;
/** A line longer than this is not a test tool's progress line (a bundle, a JSON report): it is cut before it is read. */
const MAX_READ_LINE = 4000;

interface Counts {
	passed: number;
	failed: number;
	skipped: number;
	total: number | null;
}

/** What one reader keeps while it reads. `extra` is the reader's own. */
interface State extends Counts {
	unit: ProgressUnit;
	current: string | null;
	failures: ProgressFailure[];
	extra: Record<string, any>;
}

interface Reader {
	tool: TestTool;
	/** The line that tells the tool apart. It is then read as any other line. */
	detect: RegExp;
	/** Reads one finished line. */
	line(s: State, line: string): void;
	/** The tool writes marks without a line end (`..F.`): a line still being written is read too, as a preview. */
	partial?: boolean;
	/** The line that starts another run in the same output (`bun --filter` over several packages). */
	restart?: RegExp;
}

const clip = (text: string, max = MAX_LINE) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const titlePath = (text: string) => text.split(/\s+[›>]\s+/).map((p) => p.trim()).filter(Boolean).join(" > ");

function fail(s: State, file: string, name: string): void {
	const known = s.failures.find((f) => f.file === file && (f.name === name || f.name === ""));
	if (known) known.name ||= name;
	else if (s.failures.length < MAX_FAILURES) s.failures.push({ file, name });
}

/** `2 failed, 1 skipped, 7 passed` (in any order, with any separator) into counts by word. */
function tally(text: string): Record<string, number> {
	const out: Record<string, number> = {};
	for (const m of text.matchAll(/(\d+)\s+([a-z][a-z ]*?)(?=\s*(?:[,|(]|\d|$))/gi)) out[m[2]!.trim().toLowerCase()] = Number(m[1]);
	return out;
}

// ---- bun test ------------------------------------------------------------------------------------

const bunTest: Reader = {
	tool: "bun-test",
	detect: /^bun test v\d/,
	restart: /^bun test v\d/,
	line(s, line) {
		let m: RegExpExecArray | null;
		if ((m = /^\((pass|fail|skip|todo)\) (.+?)(?: \[[\d.]+(?:ms|s|m)\])?$/.exec(line))) {
			if (m[1] === "pass") s.passed++;
			else if (m[1] === "fail") {
				s.failed++;
				fail(s, s.extra.file ?? "", titlePath(m[2]!));
			} else s.skipped++;
		} else if ((m = /^(\S.*\.[cm]?[jt]sx?):$/.exec(line))) s.current = s.extra.file = m[1]!;
		// The summary is the only place an agent CLI's quiet output says how many passed.
		else if ((m = /^\s*(\d+) (pass|skip|todo|fail)$/.exec(line))) {
			const n = Number(m[1]);
			if (m[2] === "pass") s.passed = n;
			else if (m[2] === "fail") s.failed = Math.max(s.failed, n);
			else if (m[2] === "skip") s.skipped = n + (s.extra.todo ?? 0);
			else s.skipped = (s.extra.skip ?? s.skipped) + (s.extra.todo = n);
			if (m[2] === "skip") s.extra.skip = n;
		} else if ((m = /^Ran (\d+) tests? across \d+ files?/.exec(line))) {
			s.total = Number(m[1]);
			s.current = null;
		}
	},
};

// ---- Playwright ----------------------------------------------------------------------------------

/** `[chromium] › tests/a.spec.ts:3:6 › math › adds` as a file and a title path (the project stays in the name). */
function playwrightTitle(text: string): ProgressFailure {
	const parts = text.replace(/\s+─+$/, "").split(" › ").map((p) => p.trim());
	const at = parts.findIndex((p) => /:\d+:\d+$/.test(p));
	if (at < 0) return { file: "", name: parts.join(" > ") };
	return { file: parts[at]!.replace(/:\d+:\d+$/, ""), name: [...parts.slice(0, at), ...parts.slice(at + 1)].join(" > ") };
}

const playwright: Reader = {
	tool: "playwright",
	detect: /^Running (\d+) tests? using \d+ workers?/,
	partial: true,
	line(s, line) {
		let m: RegExpExecArray | null;
		if ((m = /^Running (\d+) tests? using/.exec(line))) s.total = Number(m[1]);
		// The list reporter: a mark, the test's number, its title.
		else if ((m = /^\s*(✓|✔|ok|✘|✗|x|×|-)\s+(\d+)\s+(.+?)(?: \([\d.]+(?:ms|s|m)\))?$/.exec(line))) {
			const retry = / \(retry #\d+\)$/.test(m[3]!);
			const title = playwrightTitle(m[3]!.replace(/ \(retry #\d+\)$/, ""));
			const key = `${title.file} ${title.name}`;
			const before = s.extra.seen?.[key] as "passed" | "failed" | "skipped" | undefined;
			const now = m[1] === "-" ? "skipped" : /✓|✔|ok/.test(m[1]!) ? "passed" : "failed";
			(s.extra.seen ??= {})[key] = now;
			// A retry replaces what the test's first attempt counted as.
			if (before && retry) {
				s[before]--;
				if (before === "failed" && now !== "failed") s.failures = s.failures.filter((f) => f.file !== title.file || f.name !== title.name);
			}
			s[now]++;
			if (now === "failed") fail(s, title.file, title.name);
			s.current = clip(`${title.file} > ${title.name}`);
		}
		// The line reporter names the test it starts; those before it are over.
		else if ((m = /^\[(\d+)\/(\d+)\] (.+)$/.exec(line))) {
			const title = playwrightTitle(m[3]!);
			s.total = Number(m[2]);
			s.passed = Math.max(s.passed, Number(m[1]) - 1 - s.failed - s.skipped);
			s.current = clip(`${title.file} > ${title.name}`);
			s.extra.line = true;
		}
		// The dot reporter (the default under CI): a mark per test, written as they end.
		else if (!s.extra.summary && (m = /^[·F°×±T]+/.exec(line))) {
			for (const mark of m[0]) {
				if (mark === "·" || mark === "±") s.passed++;
				else if (mark === "F" || mark === "T") s.failed++;
				else if (mark === "°") s.skipped++;
			}
		}
		// A failure's heading, in the line and dot reporters as it happens and in every reporter at the end.
		else if ((m = /^\s+(\d+)\) (.+?:\d+:\d+ › .+?)(?:\s+─+)?$/.exec(line))) {
			const title = playwrightTitle(m[2]!);
			const known = s.failures.some((f) => f.file === title.file && f.name === title.name);
			fail(s, title.file, title.name);
			if (s.extra.line && !known && !s.extra.summary) {
				s.failed++;
				s.passed = Math.max(0, s.passed - 1);
			}
		} else if ((m = /^\s+(\d+) (passed|failed|skipped|flaky|did not run|interrupted)\b/.exec(line))) {
			// The summary's own counts: what was counted line by line gives way to them.
			if (!s.extra.summary) {
				s.extra.summary = true;
				s.passed = s.failed = s.skipped = 0;
				s.current = null;
			}
			const n = Number(m[1]);
			if (m[2] === "passed" || m[2] === "flaky") s.passed += n;
			else if (m[2] === "failed" || m[2] === "interrupted") s.failed += n;
			else s.skipped += n;
		}
	},
};

// ---- Vitest --------------------------------------------------------------------------------------

const vitest: Reader = {
	tool: "vitest",
	detect: /^\s*RUN\s+v\d+\.\d+/,
	line(s, line) {
		let m: RegExpExecArray | null;
		// The default reporter: a line per file with its counts, failed tests listed under it.
		if ((m = /^\s*[✓❯×↓]\s+(?:\|[^|]+\|\s+)?(\S+\.[cm]?[jt]sx?)\s+\((\d+) tests?(?: \| (\d+) failed)?(?: \| (\d+) skipped)?\)/.exec(line))) {
			const [tests, failed, skipped] = [Number(m[2]), Number(m[3] ?? 0), Number(m[4] ?? 0)];
			s.passed += tests - failed - skipped;
			s.failed += failed;
			s.skipped += skipped;
			s.current = s.extra.file = m[1]!;
		}
		// The verbose reporter: a line per test.
		else if ((m = /^\s*([✓×↓])\s+(?:\|[^|]+\|\s+)?(\S+\.[cm]?[jt]sx?) > (.+?)(?: \d+m?s)?$/.exec(line))) {
			if (m[1] === "✓") s.passed++;
			else if (m[1] === "↓") s.skipped++;
			else {
				s.failed++;
				fail(s, m[2]!, titlePath(m[3]!));
			}
			s.current = clip(`${m[2]} > ${titlePath(m[3]!)}`);
		} else if (s.extra.file && !s.extra.report && (m = /^\s{3,}×\s+(.+?)(?: \d+m?s)?$/.exec(line))) fail(s, s.extra.file, titlePath(m[1]!));
		else if (/^⎯+ Failed (Tests|Suites) \d+ ⎯+$/.test(line.trim())) s.extra.report = true;
		// The report at the end names each failure with its whole title path.
		else if ((m = /^\s*FAIL\s+(?:\|[^|]+\|\s+)?(\S+\.[cm]?[jt]sx?) > (.+)$/.exec(line))) {
			const name = titlePath(m[2]!);
			const short = s.failures.find((f) => f.file === m![1] && name.endsWith(f.name) && f.name !== name);
			if (short) short.name = name;
			else fail(s, m[1]!, name);
		} else if ((m = /^\s*Tests\s+(.+)\((\d+)\)\s*$/.exec(line))) {
			const t = tally(m[1]!);
			s.passed = t.passed ?? 0;
			s.failed = t.failed ?? 0;
			s.skipped = (t.skipped ?? 0) + (t.todo ?? 0);
			s.total = Number(m[2]);
			s.current = null;
		}
	},
};

// ---- Jest ----------------------------------------------------------------------------------------

const jest: Reader = {
	tool: "jest",
	detect: /^(PASS|FAIL)\s+\S+\.[cm]?[jt]sx?(\s|$)/,
	line(s, line) {
		let m: RegExpExecArray | null;
		const x = s.extra;
		if ((m = /^(PASS|FAIL)\s+(\S+\.[cm]?[jt]sx?)(\s|$)/.exec(line))) {
			x.files ??= { passed: 0, failed: 0 };
			x.files[m[1] === "PASS" ? "passed" : "failed"]++;
			s.current = x.file = m[2]!;
			// Without `--verbose` only whole files are reported until the summary.
			if (!x.tests) Object.assign(s, { unit: "files", passed: x.files.passed, failed: x.files.failed });
		} else if (!x.summary && (m = /^\s+(✓|✕|○|✎)\s+(?:skipped |todo )?(.+?)(?: \([\d.]+ m?s\))?$/.exec(line))) {
			if (!x.tests) {
				x.tests = true;
				Object.assign(s, { unit: "tests", passed: 0, failed: 0, skipped: 0 });
			}
			if (m[1] === "✓") s.passed++;
			else if (m[1] === "✕") s.failed++;
			else s.skipped++;
		} else if ((m = /^\s+● (.+)$/.exec(line)) && !/^Console$/.test(m[1]!)) fail(s, x.file ?? "", titlePath(m[1]!));
		else if ((m = /^Tests:\s+(.+), (\d+) total$/.exec(line))) {
			const t = tally(m[1]!);
			x.summary = x.tests = true;
			Object.assign(s, { unit: "tests", passed: t.passed ?? 0, failed: t.failed ?? 0, skipped: (t.skipped ?? 0) + (t.todo ?? 0), total: Number(m[2]), current: null });
		}
	},
};

// ---- pytest --------------------------------------------------------------------------------------

function pytestMarks(s: State, file: string, marks: string): void {
	for (const mark of marks) {
		if (mark === "." || mark === "X") s.passed++;
		else if (mark === "F" || mark === "E") {
			s.failed++;
			// The test's name comes with the summary at the end; until then the file is what is known.
			if (s.failures.length < MAX_FAILURES && !s.failures.some((f) => f.file === file && f.name === "")) s.failures.push({ file, name: "" });
		} else if (mark === "s" || mark === "x") s.skipped++;
	}
}

const pytest: Reader = {
	tool: "pytest",
	detect: /^(=+ test session starts =+|(collecting \.\.\. )?collected \d+ items?\b.*|[.FEsxX]+\s+\[\s*\d+%\])$/,
	partial: true,
	line(s, line) {
		let m: RegExpExecArray | null;
		if ((m = /^(?:collecting \.\.\. )?collected (\d+) items?(?: \/ (\d+) deselected)?(?:.*? \/ (\d+) selected)?/.exec(line))) s.total = m[3] ? Number(m[3]) : Number(m[1]) - Number(m[2] ?? 0);
		// `-v`, and with xdist: a line per test.
		else if ((m = /^(?:\[gw\d+\] \[\s*\d+%\] )?(?:(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS) )?(\S+\.py)::(\S+)(?: (PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS))?/.exec(line)) && (m[1] || m[4])) {
			const result = (m[1] ?? m[4])!;
			const name = m[3]!.split("::").join(" > ");
			if (s.extra.summary) {
				// The short summary names the failures whose file was all that was known.
				if (result !== "FAILED" && result !== "ERROR") return;
				// `-q` never said which file a mark was in.
				s.failures = s.failures.filter((f) => f.file !== "" || f.name !== "");
				fail(s, m[2]!, name);
				return;
			}
			if (result === "PASSED" || result === "XPASS") s.passed++;
			else if (result === "FAILED" || result === "ERROR") {
				s.failed++;
				fail(s, m[2]!, name);
			} else s.skipped++;
			s.current = clip(`${m[2]} > ${name}`);
		}
		// The default: the file and a mark per test, written as they end.
		else if (!s.extra.summary && (m = /^(\S+\.py) ([.FEsxX]*)(?:\s+\[\s*\d+%\])?$/.exec(line))) {
			s.current = s.extra.file = m[1]!;
			pytestMarks(s, m[1]!, m[2]!);
		} else if (!s.extra.summary && (m = /^([.FEsxX]+)(?:\s+\[\s*\d+%\])?$/.exec(line))) pytestMarks(s, s.extra.file ?? "", m[1]!);
		else if (/^=+ (FAILURES|ERRORS|short test summary info|warnings summary) =+$/.test(line)) {
			s.extra.summary = true;
			s.current = null;
		} else if ((m = /^=* ?((?:\d+ [a-z]+(?:, )?)+) in [\d.]+s(?: \([\d:]+\))? ?=*$/.exec(line))) {
			const t = tally(m[1]!);
			s.passed = (t.passed ?? 0) + (t.xpassed ?? 0);
			s.failed = (t.failed ?? 0) + (t.error ?? 0) + (t.errors ?? 0);
			s.skipped = (t.skipped ?? 0) + (t.xfailed ?? 0);
			s.current = null;
		}
	},
};

// ---- go test -------------------------------------------------------------------------------------

/** A failed subtest stands for its parent: `TestText/splits` replaces `TestText`. */
function goFail(s: State, pkg: string, name: string): void {
	const parent = s.failures.findIndex((f) => name.startsWith(`${f.name}/`) && (f.file === pkg || f.file === ""));
	if (parent >= 0) s.failures.splice(parent, 1);
	if (!s.failures.some((f) => f.name.startsWith(`${name}/`) || f.name === name)) fail(s, pkg, name);
}

const goTest: Reader = {
	tool: "go-test",
	detect: /^(=== RUN\s+\S|--- (PASS|FAIL|SKIP): \S|ok\s+\S+\s+(\d|\(cached\))|FAIL\t\S+|\?\s+\S+\s+\[no test files\]|\{"Time":"[^"]+","Action":")/,
	line(s, line) {
		let m: RegExpExecArray | null;
		const x = s.extra;
		x.packages ??= { passed: 0, failed: 0, skipped: 0 };
		const perTest = () => {
			if (x.tests) return;
			x.tests = true;
			Object.assign(s, { unit: "tests", passed: 0, failed: 0, skipped: 0 });
		};
		if (line.startsWith('{"Time":')) {
			// `go test -json`: an event per line.
			let e: { Action?: string; Package?: string; Test?: string };
			try {
				e = JSON.parse(line);
			} catch {
				return;
			}
			if (!e.Test) return;
			perTest();
			if (e.Action === "run") s.current = clip(`${e.Package ?? ""} > ${e.Test}`);
			if (e.Action === "fail") goFail(s, e.Package ?? "", e.Test);
			if (e.Test.includes("/")) return;
			if (e.Action === "pass") s.passed++;
			else if (e.Action === "fail") s.failed++;
			else if (e.Action === "skip") s.skipped++;
		} else if ((m = /^=== RUN\s+(\S+)/.exec(line))) {
			perTest();
			s.current = m[1]!;
		} else if ((m = /^(\s*)--- (PASS|FAIL|SKIP): (\S+)/.exec(line))) {
			if (m[2] === "FAIL") goFail(s, "", m[3]!);
			// Without `-v` only failures are named, so tests cannot be counted: packages are.
			if (!x.tests || m[1]) return;
			if (m[2] === "PASS") s.passed++;
			else if (m[2] === "FAIL") s.failed++;
			else s.skipped++;
		} else if ((m = /^(ok|FAIL|\?)\s+(\S+)(?:\s+(.*))?$/.exec(line))) {
			// The package's own line comes after its tests: the failures since the last one are its.
			for (const f of s.failures) if (f.file === "") f.file = m[2]!;
			if (m[1] === "FAIL" && /\[(build|setup) failed\]/.test(m[3] ?? "")) fail(s, m[2]!, (m[3] ?? "").replace(/[[\]]/g, ""));
			x.packages[m[1] === "ok" ? "passed" : m[1] === "FAIL" ? "failed" : "skipped"]++;
			s.current = m[2]!;
			if (!x.tests) Object.assign(s, { unit: "packages", ...x.packages });
		}
	},
};

// ---- Cypress -------------------------------------------------------------------------------------

const cypress: Reader = {
	tool: "cypress",
	detect: /^\s*\(Run Starting\)\s*$/,
	line(s, line) {
		let m: RegExpExecArray | null;
		const x = s.extra;
		if ((m = /^\s*Running:\s+(\S+)\s+\(\d+ of \d+\)\s*$/.exec(line))) {
			s.current = x.spec = m[1]!;
			x.inSpec = true;
			x.suites = [];
		} else if (/^\s+\d+ (passing|failing|pending)\b/.test(line) || /^\s*\(Results\)\s*$/.test(line)) x.inSpec = false;
		else if (x.inSpec && (m = /^(\s+)(?:(✓|√) (.+?)(?: \(\d+ms\))?|(\d+)\) (.+)|- (.+))$/.exec(line))) {
			// Mocha's spec reporter: two spaces per level, suites as plain titles above their tests.
			const depth = Math.max(0, m[1]!.length / 2 - 1);
			const name = [...(x.suites as string[]).slice(0, depth), (m[3] ?? m[5] ?? m[6])!.trim()].join(" > ");
			if (m[2]) s.passed++;
			else if (m[4]) {
				s.failed++;
				fail(s, x.spec, name);
			} else s.skipped++;
		} else if (x.inSpec && (m = /^(\s{2,})(\S.*)$/.exec(line)) && m[1]!.length % 2 === 0) {
			const depth = m[1]!.length / 2 - 1;
			x.suites = [...(x.suites as string[]).slice(0, depth), m[2]!.trim()];
		}
		// The table at the end: tests, passing, failing, pending, skipped over every spec.
		else if ((m = /^\s+[✔✖√×]\s+(?:All specs passed!|\d+ of \d+ failed \(\d+%\))\s+\S+\s+(\d+|-)\s+(\d+|-)\s+(\d+|-)\s+(\d+|-)\s+(\d+|-)\s*$/.exec(line))) {
			const n = (v: string) => (v === "-" ? 0 : Number(v));
			Object.assign(s, { total: n(m[1]!), passed: n(m[2]!), failed: n(m[3]!), skipped: n(m[4]!) + n(m[5]!), current: null });
		}
	},
};

// ---- TAP -----------------------------------------------------------------------------------------

const tap: Reader = {
	tool: "tap",
	detect: /^(TAP version \d+|1\.\.\d+|(not )?ok \d+\b.*)$/,
	line(s, line) {
		let m: RegExpExecArray | null;
		// Only the top level counts: a subtest's own points are indented.
		if ((m = /^1\.\.(\d+)/.exec(line))) {
			s.total = Number(m[1]);
			// A plan after the tests is the end of the run.
			if (s.passed + s.failed + s.skipped > 0) s.current = null;
		} else if ((m = /^(not )?ok\b(?:\s+\d+)?(?:\s+-)?\s*(.*?)(?:\s+#\s*(skip|todo)\b.*)?$/i.exec(line))) {
			if (m[3]) s.skipped++;
			else if (m[1]) {
				s.failed++;
				fail(s, "", m[2]!.trim());
			} else s.passed++;
		} else if ((m = /^# Subtest: (.+)$/.exec(line))) s.current = clip(m[1]!);
	},
};

const READERS: Reader[] = [bunTest, playwright, vitest, pytest, cypress, goTest, jest, tap];

/** `@yard/api test: (pass) …`: the prefix `bun --filter` (and others that run several packages) put before each line. */
const PREFIX = /^(@?[\w./-]+ [\w:.-]+: ?)/;

const emptyState = (): State => ({ unit: "tests", passed: 0, failed: 0, skipped: 0, total: null, current: null, failures: [], extra: {} });
const cloneState = (s: State): State => ({ ...s, failures: s.failures.map((f) => ({ ...f })), extra: structuredClone(s.extra) });

/**
 * Reads a test run's output as it arrives, in pieces of any size. `snapshot()` is how far the run is; before the tool
 * is recognised (and for output no reader knows) it has no counts, only the last line.
 */
export class OutputProgressReader {
	#pending = "";
	#reader: Reader | null = null;
	#prefixed = false;
	#state = emptyState();
	/** Runs that ended earlier in the same output (a new one started after them). */
	#before: Counts = { passed: 0, failed: 0, skipped: 0, total: 0 };
	#beforeFailures: ProgressFailure[] = [];
	#lastLine: string | null = null;

	get tool(): TestTool | null {
		return this.#reader?.tool ?? null;
	}

	push(chunk: string): void {
		const text = this.#pending + chunk;
		// A carriage return ends a line too: reporters that redraw a line write one per update.
		const lines = text.split(/\r\n|\n|\r/);
		this.#pending = (lines.pop() ?? "").slice(-MAX_READ_LINE);
		for (const raw of lines) this.#read(stripAnsi(raw.slice(0, MAX_READ_LINE)), this.#state);
	}

	#read(raw: string, state: State): void {
		const shown = raw.trim();
		if (shown) this.#lastLine = clip(shown);
		let line = raw.replace(/\s+$/, "");
		if (!this.#reader) {
			let found = READERS.find((r) => r.detect.test(line));
			if (!found && PREFIX.test(line)) {
				const rest = line.replace(PREFIX, "");
				found = READERS.find((r) => r.detect.test(rest));
				this.#prefixed = !!found;
			}
			if (!found) return;
			this.#reader = found;
		}
		if (this.#prefixed) line = line.replace(PREFIX, "");
		if (this.#reader.restart?.test(line) && (state.passed || state.failed || state.skipped) && state === this.#state) {
			this.#before.passed += state.passed;
			this.#before.failed += state.failed;
			this.#before.skipped += state.skipped;
			this.#before.total = this.#before.total === null || state.total === null ? null : this.#before.total + state.total;
			this.#beforeFailures.push(...state.failures);
			state = this.#state = emptyState();
		}
		this.#reader.line(state, line);
	}

	snapshot(): ProgressSnapshot {
		let s = this.#state;
		let lastLine = this.#lastLine;
		// A line still being written: read it into a copy, so it is read again whole when it ends.
		if (this.#pending.trim()) {
			const partial = stripAnsi(this.#pending);
			if (this.#reader?.partial) {
				s = cloneState(s);
				const kept = this.#lastLine;
				this.#read(partial, s);
				this.#lastLine = kept;
			}
			lastLine = clip(partial.trim());
		}
		const failures = [...this.#beforeFailures, ...s.failures].slice(0, MAX_FAILURES);
		const total = s.total === null || this.#before.total === null ? null : s.total + this.#before.total;
		return {
			tool: this.#reader?.tool ?? null,
			unit: s.unit,
			passed: Math.max(0, s.passed) + this.#before.passed,
			failed: Math.max(0, s.failed) + this.#before.failed,
			skipped: Math.max(0, s.skipped) + this.#before.skipped,
			total: total === 0 ? null : total,
			current: s.current,
			failures,
			lastLine,
		};
	}
}

/** One line of a progress file: any of these fields. See `docs/public/test-progress.md`. */
export interface ProgressFileEvent {
	total?: number;
	passed?: number;
	failed?: number;
	skipped?: number;
	current?: string | null;
	failure?: { file?: string; name?: string };
	/** One finished test, instead of the counts: its result, and its `name` and `file` when it failed. */
	result?: "passed" | "failed" | "skipped";
	name?: string;
	file?: string;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10_000_000 ? Math.floor(v) : null);

/**
 * Reads the JSON lines a run writes to `$YARD_TEST_PROGRESS`. Counts are the totals so far (not changes); a line
 * with `result` counts one test instead. Lines that are not a JSON object are skipped. `seen` turns true with the
 * first line that says something, and from then on this wins over the output.
 */
export class ProgressFileReader {
	#pending = "";
	#state = emptyState();
	seen = false;

	push(chunk: string): void {
		const lines = (this.#pending + chunk).split("\n");
		this.#pending = (lines.pop() ?? "").slice(-MAX_READ_LINE);
		for (const line of lines) this.#read(line.trim());
	}

	#read(line: string): void {
		if (!line.startsWith("{")) return;
		let e: ProgressFileEvent;
		try {
			e = JSON.parse(line) as ProgressFileEvent;
		} catch {
			return;
		}
		if (!e || typeof e !== "object") return;
		const s = this.#state;
		let said = false;
		for (const key of ["passed", "failed", "skipped", "total"] as const) {
			const n = count(e[key]);
			if (n === null) continue;
			s[key] = n;
			said = true;
		}
		if (typeof e.current === "string" || e.current === null) {
			s.current = e.current ? clip(e.current.trim()) : null;
			said = true;
		}
		const named = (f: { file?: unknown; name?: unknown }) => fail(s, typeof f.file === "string" ? clip(f.file) : "", typeof f.name === "string" ? clip(f.name) : "");
		if (e.failure && typeof e.failure === "object") {
			named(e.failure);
			said = true;
		}
		if (e.result === "passed" || e.result === "failed" || e.result === "skipped") {
			s[e.result]++;
			if (e.result === "failed") named(e);
			said = true;
		}
		// Failures that were only named count as failed too.
		if (said) s.failed = Math.max(s.failed, s.failures.length);
		this.seen ||= said;
	}

	snapshot(): Omit<ProgressSnapshot, "tool" | "lastLine"> {
		const s = this.#state;
		return { unit: "tests", passed: s.passed, failed: s.failed, skipped: s.skipped, total: s.total, current: s.current, failures: s.failures.map((f) => ({ ...f })) };
	}
}

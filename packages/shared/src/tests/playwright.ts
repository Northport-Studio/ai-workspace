import { type Failure, type ParseResult } from "./types.ts";

interface PwSpec {
	title: string;
	file: string;
	tests?: { status?: string; projectName?: string }[];
}
interface PwSuite {
	title: string;
	file?: string;
	specs?: PwSpec[];
	suites?: PwSuite[];
}
interface PwReport {
	suites?: PwSuite[];
	stats?: { expected?: number; unexpected?: number; flaky?: number; skipped?: number };
	errors?: { message?: string }[];
}

/** The JSON report in the output, between a line that is `{` and the last line that is `}`. */
function findReport(lines: string[]): PwReport | null {
	const start = lines.indexOf("{");
	const end = lines.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	try {
		const report = JSON.parse(lines.slice(start, end + 1).join("\n")) as PwReport;
		return report && typeof report === "object" && "stats" in report ? report : null;
	} catch {
		return null;
	}
}

/** The first line of an error, without the absolute paths that differ between checkouts. */
const errorName = (message: string | undefined): string =>
	(message ?? "error").split("\n")[0]!.replace(/(?:\/[^\s/'"]+)+\/([^\s/'"]+)/g, "$1").slice(0, 200);

function fromReport(report: PwReport): ParseResult {
	const s = report.stats ?? {};
	const ran = (s.expected ?? 0) + (s.unexpected ?? 0) + (s.flaky ?? 0) + (s.skipped ?? 0);
	const errors = report.errors ?? [];
	if (ran === 0) {
		return { ok: false, why: errors.length ? `playwright ran no tests: ${errorName(errors[0]!.message)}` : "no tests ran" };
	}
	const failures: Failure[] = [];
	const walk = (suite: PwSuite, path: string[], top: boolean) => {
		// A file's own suite is titled with the file name; describe blocks below it make the title path.
		const here = top ? path : [...path, suite.title];
		for (const spec of suite.specs ?? []) {
			for (const t of spec.tests ?? []) {
				// "flaky" passed on a retry: Playwright counts it as passing, and so do we.
				if (t.status !== "unexpected") continue;
				const project = t.projectName ? `[${t.projectName}] ` : "";
				failures.push({ kind: "test", file: spec.file, name: project + [...here, spec.title].join(" > ") });
			}
		}
		for (const child of suite.suites ?? []) walk(child, here, false);
	};
	for (const suite of report.suites ?? []) walk(suite, [], true);
	for (const e of errors) failures.push({ kind: "test", file: "", name: `(error) ${errorName(e.message)}` });
	return { ok: true, failures };
}

/** `  ✘  2 [chromium] › tests/notes.spec.ts:4:3 › notes › keeps a title (retry #1) (5ms)` */
const LIST_LINE = /^\s*(✓|✘|ok|x|-|°)\s+\d+\s+(.+?)$/;
const SUMMARY = /^\s+(\d+) (passed|failed|flaky|skipped|did not run|interrupted)\b/;

function fromList(lines: string[]): ParseResult {
	const last = new Map<string, { failure: Failure; failed: boolean }>();
	let summary = false;
	for (const line of lines) {
		if (SUMMARY.test(line)) summary = true;
		const m = LIST_LINE.exec(line);
		if (!m) continue;
		const rest = m[2]!.replace(/ \([\d.]+m?s\)$/, "").replace(/ \(retry #\d+\)$/, "");
		const parts = rest.split(" › ");
		let project = "";
		if (/^\[.+\]$/.test(parts[0]!)) project = `${parts.shift()} `;
		const location = parts.shift();
		if (!location || parts.length === 0) continue;
		const file = location.replace(/:\d+:\d+$/, "");
		const failure: Failure = { kind: "test", file, name: project + parts.join(" > ") };
		last.set(`${file}\0${failure.name}`, { failure, failed: m[1] === "✘" || m[1] === "x" });
	}
	if (!summary) return { ok: false, why: "no test summary in the output" };
	return { ok: true, failures: [...last.values()].filter((t) => t.failed).map((t) => t.failure) };
}

/**
 * Playwright output: the JSON reporter's report when the output holds one, else the `list` reporter's lines, where a
 * test's last result counts (a test that passed on a retry is flaky, not failing). A run that ran no tests, or one
 * without Playwright's summary, has no result.
 */
export function parsePlaywright(lines: string[]): ParseResult {
	const report = findReport(lines);
	return report ? fromReport(report) : fromList(lines);
}

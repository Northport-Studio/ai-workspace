import { type Failure, type ParseResult, type Segment, inPackage } from "./types.ts";

/** A file header bun prints before that file's results: `src/notes.test.ts:`. */
const FILE_HEADER = /^(\S[^:|]*\.[cm]?[jt]sx?):$/;
/** `(fail) describe > name [0.26ms]`; the timing is missing on some failures. */
const FAIL = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/;
const UNHANDLED = /^# Unhandled error between tests$/;
const PASS_COUNT = /^\s*(\d+) pass$/;
const FAIL_COUNT = /^\s*(\d+) fail$/;

/**
 * `bun test` output: the `(fail) <describe> > <name>` lines under the file header they appear in. An error outside any
 * test (a file that fails to load or throws at import) becomes a failure named `<file> (load error)`. A run without
 * bun's `N pass` / `N fail` summary, or one that ran no test at all, has no result.
 */
export function parseBunTest(segments: Segment[]): ParseResult {
	const failures: Failure[] = [];
	for (const seg of segments) {
		const where = seg.pkg ? `${seg.pkg}: ` : "";
		let file = "";
		let pass: number | null = null;
		let fail: number | null = null;
		const loadErrors = new Set<string>();
		for (const line of seg.lines) {
			const header = FILE_HEADER.exec(line);
			if (header) {
				file = header[1]!;
				continue;
			}
			const f = FAIL.exec(line);
			if (f) {
				failures.push({ kind: "test", file: inPackage(seg.pkg, file), name: f[1]! });
				continue;
			}
			if (UNHANDLED.test(line) && !loadErrors.has(file)) {
				loadErrors.add(file);
				failures.push({ kind: "test", file: inPackage(seg.pkg, file), name: `${file || "(no file)"} (load error)` });
				continue;
			}
			const p = PASS_COUNT.exec(line);
			if (p) pass = Number(p[1]);
			const n = FAIL_COUNT.exec(line);
			if (n) fail = Number(n[1]);
		}
		if (pass === null || fail === null) return { ok: false, why: `${where}no test summary in the output` };
		if (pass + fail === 0) return { ok: false, why: `${where}no tests ran` };
		if (seg.exit !== null && seg.exit !== 0 && seg.exit !== 1) return { ok: false, why: `${where}exited with code ${seg.exit}` };
	}
	return { ok: true, failures };
}

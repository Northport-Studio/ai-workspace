import { type Failure, type ParseResult, type Segment, inPackage } from "./types.ts";

/** `src/a.ts(1,14): error TS2322: Type …` (the plain form, and what `tsc` prints when not on a terminal). */
const PLAIN = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
/** `src/a.ts:1:14 - error TS2322: Type …` (`--pretty`). */
const PRETTY = /^(.+?):(\d+):(\d+) - error (TS\d+): (.*)$/;
/** `error TS5083: Cannot read file …`: an error without a file. */
const GLOBAL = /^error (TS\d+): (.*)$/;
const FOUND = /^Found (\d+) errors?\b/;

/**
 * `tsc --noEmit` output, plain or pretty. A type error's name is `TSxxxx:<message>` without its line. Plain `tsc`
 * prints no summary, so the exit code decides: 0 with no errors is clean, 1 or 2 with errors listed is a result, and
 * anything else (a non-zero exit with nothing parsed, a kill) has no result.
 */
export function parseTsc(segments: Segment[], exit: number | null): ParseResult {
	const failures: Failure[] = [];
	for (const seg of segments) {
		const where = seg.pkg ? `${seg.pkg}: ` : "";
		const code = seg.exit ?? exit;
		let found: number | null = null;
		let count = 0;
		for (const line of seg.lines) {
			const m = PLAIN.exec(line) ?? PRETTY.exec(line);
			if (m) {
				failures.push({ kind: "type", file: inPackage(seg.pkg, m[1]!), name: `${m[4]}:${m[5]!.trim()}` });
				count++;
				continue;
			}
			const g = GLOBAL.exec(line);
			if (g) {
				failures.push({ kind: "type", file: inPackage(seg.pkg, ""), name: `${g[1]}:${g[2]!.trim()}` });
				count++;
				continue;
			}
			const f = FOUND.exec(line);
			if (f) found = Number(f[1]);
		}
		if (code === 0 && count === 0) continue;
		if ((code === 1 || code === 2) && count > 0) continue;
		if (code === null && found !== null && found === count) continue;
		if (count === 0) return { ok: false, why: `${where}exited with code ${code ?? "unknown"} and listed no type errors` };
		return { ok: false, why: `${where}exited with code ${code ?? "unknown"}` };
	}
	return { ok: true, failures };
}

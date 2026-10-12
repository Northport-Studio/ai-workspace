import type { Failure, ParseResult } from "./types.ts";

const SUITE = /<testsuites?\b/;
const CASE = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
const ATTR = /([A-Za-z_:][\w:.-]*)="([^"]*)"/g;
const ENTITY: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const decode = (text: string): string =>
	text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] === "#") return String.fromCodePoint(name[1]?.toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1)));
		return ENTITY[name.toLowerCase()] ?? whole;
	});

function attributes(raw: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of raw.matchAll(ATTR)) out[m[1]!] = decode(m[2]!);
	return out;
}

/**
 * A JUnit XML report on stdout (`vitest run --reporter=junit`, and other tools that write one there): each
 * `<testcase>` with a `<failure>` or `<error>` is a failure, its file the `file` attribute or else `classname`, its name
 * the test's title (Vitest writes the describe path as `a > b > test`). A case named after its own file is a file that
 * failed to load. No report, or one cut off before its end, is no result.
 */
export function parseJunit(lines: string[]): ParseResult {
	const text = lines.join("\n");
	const start = text.search(SUITE);
	if (start < 0) return { ok: false, why: "no JUnit report in the output" };
	const report = text.slice(start);
	if (!/<\/testsuites?>/.test(report)) return { ok: false, why: "the JUnit report is cut off" };
	const failures: Failure[] = [];
	let cases = 0;
	for (const m of report.matchAll(CASE)) {
		cases++;
		const body = m[2] ?? "";
		if (!/<(failure|error)\b/.test(body)) continue;
		const attrs = attributes(m[1]!);
		const file = attrs.file || attrs.classname || "";
		const name = attrs.name ?? "";
		failures.push({ kind: "test", file, name: name === file ? `${file} (load error)` : name });
	}
	if (cases === 0) return { ok: false, why: "no tests ran" };
	return { ok: true, failures };
}

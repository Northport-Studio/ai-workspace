/** Builds a digest source from a fixture of whole files at base and head (`__fixtures__/*.json`), for the tests. */
import type { DigestFile, DigestSource } from "./digest.ts";
import { countOps, diffLines, splitLines } from "./lines.ts";
import type { GrepMatch } from "./reach.ts";

export interface FileFixture {
	base: Record<string, string>;
	head: Record<string, string>;
	/** Files at head that did not change, for reach and previous snapshots. */
	unchanged?: Record<string, string>;
}

export function fixtureSource(fx: FileFixture, shas = { baseSha: "a".repeat(40), headSha: "b".repeat(40) }): DigestSource {
	const files: DigestFile[] = [];
	const unchanged: Record<string, string> = { ...(fx.unchanged ?? {}) };
	for (const path of [...new Set([...Object.keys(fx.base), ...Object.keys(fx.head)])].sort()) {
		const before = fx.base[path] ?? null;
		const after = fx.head[path] ?? null;
		if (before === after) {
			if (after !== null) unchanged[path] = after;
			continue;
		}
		const { additions, deletions } = countOps(diffLines(splitLines(before ?? ""), splitLines(after ?? "")));
		files.push({ path, oldPath: null, status: before === null ? "A" : after === null ? "D" : "M", additions, deletions, binary: false, before, after });
	}
	const atHead: Record<string, string> = { ...unchanged };
	for (const f of files) if (f.after !== null) atHead[f.path] = f.after;
	return {
		...shas,
		files,
		truncated: false,
		gitattributes: atHead[".gitattributes"] ?? null,
		readAtHead: async (path) => atHead[path] ?? null,
		grep: async (words) => {
			const out: GrepMatch[] = [];
			for (const [path, text] of Object.entries(atHead)) {
				splitLines(text).forEach((line, i) => {
					if (words.some((w) => new RegExp(`(^|[^\\w$])${w.replace(/\$/g, "\\$")}($|[^\\w$])`).test(line))) out.push({ path, line: i + 1, text: line });
				});
			}
			return out;
		},
	};
}

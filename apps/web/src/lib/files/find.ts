/**
 * Go to a file by name (A13, ⌘O): the project's paths ranked against what is typed, with the matched letters of the
 * name for the finder to draw bold. Letters in order anywhere in the path count; a run of them, a match at the start
 * of the name or of a word, and the name over the folders count more. Pure.
 */

export interface FoundFile {
	path: string;
	name: string;
	dir: string;
	score: number;
	/** Matched letters of the name, [start, end) ranges. */
	matches: [number, number][];
}

const BOUNDARY = /[\s/_.\-]/;

/** Where the letters of `query` fall in `text` (in order), and a score; null when they do not all fall. */
export function fuzzy(query: string, text: string): { score: number; at: number[] } | null {
	const q = query.toLowerCase();
	const t = text.toLowerCase();
	if (!q) return { score: 0, at: [] };
	// A plain substring wins over scattered letters.
	const sub = t.indexOf(q);
	if (sub >= 0) {
		const start = sub === 0 || BOUNDARY.test(t[sub - 1]!) ? 30 : 0;
		return { score: 100 + start + q.length * 4 - t.length * 0.1, at: Array.from({ length: q.length }, (_, i) => sub + i) };
	}
	const at: number[] = [];
	let score = 0;
	let from = 0;
	for (const ch of q) {
		if (ch === " ") continue;
		const i = t.indexOf(ch, from);
		if (i < 0) return null;
		if (at.length && i === at[at.length - 1]! + 1) score += 6;
		if (i === 0 || BOUNDARY.test(t[i - 1]!)) score += 8;
		score += 1;
		at.push(i);
		from = i + 1;
	}
	return { score: score - t.length * 0.1, at };
}

/** Consecutive positions folded into [start, end) ranges. */
export function ranges(at: readonly number[]): [number, number][] {
	const out: [number, number][] = [];
	for (const i of at) {
		const last = out[out.length - 1];
		if (last && last[1] === i) last[1] = i + 1;
		else out.push([i, i + 1]);
	}
	return out;
}

/** The paths matching `query`, best first, at most `limit`; with nothing typed, the first `limit` as they are. */
export function findFiles(paths: readonly string[], query: string, limit = 50): FoundFile[] {
	const q = query.trim();
	const out: FoundFile[] = [];
	for (const path of paths) {
		const cut = path.lastIndexOf("/");
		const name = path.slice(cut + 1);
		const dir = cut >= 0 ? path.slice(0, cut) : "";
		if (!q) {
			out.push({ path, name, dir, score: 0, matches: [] });
			if (out.length >= limit) break;
			continue;
		}
		const inName = q.includes("/") ? null : fuzzy(q, name);
		if (inName) {
			out.push({ path, name, dir, score: inName.score + 50, matches: ranges(inName.at) });
			continue;
		}
		const inPath = fuzzy(q, path);
		if (inPath) {
			const nameAt = inPath.at.filter((i) => i > cut).map((i) => i - cut - 1);
			out.push({ path, name, dir, score: inPath.score, matches: ranges(nameAt) });
		}
	}
	return q ? out.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path)).slice(0, limit) : out;
}

/** One file's lines that matched a search (⌘⇧F). */
export interface SearchFileHits {
	path: string;
	name: string;
	dir: string;
	lines: { line: number; text: string; matches: [number, number][] }[];
}

/** Grep's matches grouped by file, in the order they came, with where the words fall on each line. */
export function groupMatches(matches: readonly { path: string; line: number; text: string }[], query: string, caseSensitive = false): SearchFileHits[] {
	const byPath = new Map<string, SearchFileHits>();
	const needle = caseSensitive ? query : query.toLowerCase();
	for (const m of matches) {
		let file = byPath.get(m.path);
		if (!file) {
			const cut = m.path.lastIndexOf("/");
			byPath.set(m.path, (file = { path: m.path, name: m.path.slice(cut + 1), dir: cut >= 0 ? m.path.slice(0, cut) : "", lines: [] }));
		}
		const text = m.text.length > 400 ? m.text.slice(0, 400) : m.text;
		const hay = caseSensitive ? text : text.toLowerCase();
		const found: [number, number][] = [];
		if (needle) for (let i = hay.indexOf(needle); i >= 0 && found.length < 20; i = hay.indexOf(needle, i + needle.length)) found.push([i, i + needle.length]);
		file.lines.push({ line: m.line, text, matches: found });
	}
	return [...byPath.values()];
}

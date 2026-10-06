/**
 * Finding files and text in a root: the ⌘/Ctrl+P ranking, grouping the
 * search route's hits by file, and the open-file tabs. Pure, so the
 * workbench and the explorer share it and it can be tested on its own.
 */

const basename = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/**
 * How well `query` (lower case, no spaces) matches `text` as a subsequence;
 * -1 when it does not. Consecutive letters and a match at the start count
 * more, so "index" ranks `index.ts` above `i_n_d_e_x`.
 */
export function fuzzyScore(text: string, query: string): number {
	const lower = text.toLowerCase();
	let at = 0;
	let total = 0;
	let streak = 0;
	for (const ch of query) {
		const hit = lower.indexOf(ch, at);
		if (hit < 0) return -1;
		streak = hit === at && at > 0 ? streak + 1 : 0;
		total += 10 + streak * 5 - Math.min(hit - at, 10);
		at = hit + 1;
	}
	if (lower.startsWith(query)) total += 25;
	return total;
}

/**
 * Files for the quick-open list, best first. A match in the file name is
 * worth far more than one spread across the folders, because the name is
 * what people type. An empty query keeps the order it was given.
 */
export function rankFiles(files: readonly string[], query: string, max = 50): string[] {
	const needle = query.trim().toLowerCase().replace(/\s+/g, "");
	if (!needle) return files.slice(0, max);
	const scored: { path: string; score: number }[] = [];
	for (const path of files) {
		const base = fuzzyScore(basename(path), needle);
		const full = base >= 0 ? -1 : fuzzyScore(path, needle);
		if (base < 0 && full < 0) continue;
		scored.push({ path, score: base >= 0 ? base * 2 + 40 : full });
	}
	scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
	return scored.slice(0, max).map((hit) => hit.path);
}

export interface GrepMatch {
	path: string;
	line: number;
	text: string;
}

export interface GrepGroup {
	path: string;
	hits: { line: number; text: string }[];
}

/** Hits by file, in the order the files first appear, lines ascending within each. */
export function groupMatches(matches: readonly GrepMatch[]): GrepGroup[] {
	const groups = new Map<string, GrepGroup>();
	for (const match of matches) {
		let group = groups.get(match.path);
		if (!group) {
			group = { path: match.path, hits: [] };
			groups.set(match.path, group);
		}
		group.hits.push({ line: match.line, text: match.text });
	}
	for (const group of groups.values()) group.hits.sort((a, b) => a.line - b.line);
	return [...groups.values()];
}

/**
 * A hit's line cut into what matched and what did not, for marking the
 * match. The search is a fixed-string one; the case is ignored here so a
 * line is still marked when the runner fell back to another tool. Leading
 * indentation is dropped: the list is narrow.
 */
export function splitMatch(text: string, query: string): { text: string; hit: boolean }[] {
	const line = text.replace(/^\s+/, "");
	if (!query) return [{ text: line, hit: false }];
	const lower = line.toLowerCase();
	const needle = query.toLowerCase();
	const parts: { text: string; hit: boolean }[] = [];
	let at = 0;
	for (;;) {
		const found = lower.indexOf(needle, at);
		if (found < 0) break;
		if (found > at) parts.push({ text: line.slice(at, found), hit: false });
		parts.push({ text: line.slice(found, found + needle.length), hit: true });
		at = found + needle.length;
	}
	if (at < line.length || parts.length === 0) parts.push({ text: line.slice(at), hit: false });
	return parts;
}

/** Open-file tabs with `path` in them: kept where it is, or put right after `after` (the tab on screen). */
export function addTab(tabs: readonly string[], path: string, after: string | null = null): string[] {
	if (tabs.includes(path)) return [...tabs];
	const at = after ? tabs.indexOf(after) : -1;
	return at < 0 ? [...tabs, path] : [...tabs.slice(0, at + 1), path, ...tabs.slice(at + 1)];
}

/**
 * The tabs without `path`, and which one to show next when it was the one on
 * screen: its right-hand neighbour, else the left one, else none.
 */
export function closeTab(tabs: readonly string[], path: string, active: string | null): { tabs: string[]; next: string | null } {
	const at = tabs.indexOf(path);
	if (at < 0) return { tabs: [...tabs], next: active };
	const rest = tabs.filter((tab) => tab !== path);
	if (active !== path) return { tabs: rest, next: active };
	return { tabs: rest, next: rest[Math.min(at, rest.length - 1)] ?? null };
}

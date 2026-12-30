/**
 * The data DiffView draws (F27): hunks of lines, each line `ctx`, `add` or `del` with its old and new numbers, and the
 * changed words inside a changed line. Built from two texts (`diffHunks`) or read from `git diff` output
 * (`parseUnified`). The line and word diffs are the repo's own LCS (`@yard/shared/merge`), so no diff library is added.
 */
import { diffLines, splitLines } from "../../src/merge/index.ts";

export type DiffLineKind = "ctx" | "add" | "del";

/** One row of a diff. `words` are `[start, end)` character ranges of `text` that changed (drawn as `<mark>`). */
export interface DiffViewLine {
	kind: DiffLineKind;
	/** Line number in the old file (ctx, del). */
	old?: number;
	/** Line number in the new file (ctx, add). */
	new?: number;
	text: string;
	words?: [number, number][];
	/** Pre-highlighted markup for `text` (highlight.js, escaped by the caller); used when there are no `words`. */
	html?: string;
}

export interface DiffHunk {
	/** `@@ -12,6 +12,7 @@ fn name` */
	header: string;
	lines: DiffViewLine[];
}

const strip = (line: string) => line.replace(/\r?\n$/, "");

/** `@@ -a,b +c,d @@` for a hunk's lines. */
export function hunkHeader(lines: readonly DiffViewLine[], rest = ""): string {
	const olds = lines.filter((l) => l.kind !== "add");
	const news = lines.filter((l) => l.kind !== "del");
	const oldStart = olds[0]?.old ?? Math.max(0, (lines.find((l) => l.old !== undefined)?.old ?? 1) - 1);
	const newStart = news[0]?.new ?? Math.max(0, (lines.find((l) => l.new !== undefined)?.new ?? 1) - 1);
	return `@@ -${oldStart},${olds.length} +${newStart},${news.length} @@${rest ? ` ${rest}` : ""}`;
}

/**
 * The hunks that turn `before` into `after`, with `context` unchanged lines around each change; changes closer than
 * twice the context share a hunk, as `git diff` does. Changed lines get their word ranges.
 */
export function diffHunks(before: string, after: string, context = 3): DiffHunk[] {
	const a = splitLines(before).map(strip);
	const b = splitLines(after).map(strip);
	const all: DiffViewLine[] = [];
	let ai = 0;
	let bi = 0;
	for (const change of diffLines(a, b)) {
		while (ai < change.baseStart) all.push({ kind: "ctx", old: ai + 1, new: bi + 1, text: a[ai++]! }), bi++;
		for (let k = 0; k < change.baseLen; k++) all.push({ kind: "del", old: ai + 1, text: a[ai++]! });
		for (let k = 0; k < change.sideLen; k++) all.push({ kind: "add", new: bi + 1, text: b[bi++]! });
	}
	while (ai < a.length) all.push({ kind: "ctx", old: ai + 1, new: bi + 1, text: a[ai++]! }), bi++;

	const changed = all.flatMap((l, i) => (l.kind === "ctx" ? [] : [i]));
	if (!changed.length) return [];
	const hunks: DiffHunk[] = [];
	let from = Math.max(0, changed[0]! - context);
	let to = Math.min(all.length, changed[0]! + context + 1);
	const close = () => {
		const lines = addWords(all.slice(from, to));
		hunks.push({ header: hunkHeader(lines), lines });
	};
	for (const i of changed.slice(1)) {
		if (i - context <= to) to = Math.min(all.length, i + context + 1);
		else {
			close();
			from = Math.max(0, i - context);
			to = Math.min(all.length, i + context + 1);
		}
	}
	close();
	return hunks;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@.*$/;

/** The hunks of one file's `git diff` text. File headers are dropped; `\ No newline` is not a line. */
export function parseUnified(diff: string): DiffHunk[] {
	const hunks: DiffHunk[] = [];
	let hunk: DiffHunk | null = null;
	let oldNo = 0;
	let newNo = 0;
	for (const raw of diff.replace(/\r\n?/g, "\n").split("\n")) {
		const head = HUNK.exec(raw);
		if (head) {
			if (hunk) hunks.push({ ...hunk, lines: addWords(hunk.lines) });
			hunk = { header: raw, lines: [] };
			oldNo = Number(head[1]);
			newNo = Number(head[2]);
			continue;
		}
		if (!hunk) continue;
		if (raw.startsWith("diff --git ")) {
			hunks.push({ ...hunk, lines: addWords(hunk.lines) });
			hunk = null;
		} else if (raw.startsWith("+")) hunk.lines.push({ kind: "add", new: newNo++, text: raw.slice(1) });
		else if (raw.startsWith("-")) hunk.lines.push({ kind: "del", old: oldNo++, text: raw.slice(1) });
		else if (raw.startsWith(" ")) hunk.lines.push({ kind: "ctx", old: oldNo++, new: newNo++, text: raw.slice(1) });
	}
	if (hunk) hunks.push({ ...hunk, lines: addWords(hunk.lines) });
	return hunks;
}

/** Words, runs of space, and single other characters: what a word diff compares. */
export function tokens(text: string): string[] {
	return text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
}

/** Adjacent ranges joined, so `foo bar` changed reads as one mark, not three. */
function joinRanges(ranges: [number, number][]): [number, number][] {
	const out: [number, number][] = [];
	for (const r of ranges) {
		const last = out[out.length - 1];
		if (last && last[1] === r[0]) last[1] = r[1];
		else out.push([r[0], r[1]]);
	}
	return out;
}

/** The character ranges that differ between an old and a new line: `[oldRanges, newRanges]`. */
export function wordDiff(before: string, after: string): { old: [number, number][]; new: [number, number][] } {
	const a = tokens(before);
	const b = tokens(after);
	const offA = [0];
	for (const t of a) offA.push(offA[offA.length - 1]! + t.length);
	const offB = [0];
	for (const t of b) offB.push(offB[offB.length - 1]! + t.length);
	const old: [number, number][] = [];
	const neu: [number, number][] = [];
	for (const c of diffLines(a, b)) {
		if (c.baseLen) old.push([offA[c.baseStart]!, offA[c.baseStart + c.baseLen]!]);
		if (c.sideLen) neu.push([offB[c.sideStart]!, offB[c.sideStart + c.sideLen]!]);
	}
	return { old: joinRanges(old), new: joinRanges(neu) };
}

/** A line changed so much that marking words says nothing: more than this share of it differs. */
const MOSTLY = 0.6;

/**
 * Each run of deleted lines followed by added lines is paired line by line, and each pair gets its word ranges. A pair
 * whose lines mostly differ gets none (the whole line is the change).
 */
export function addWords(lines: readonly DiffViewLine[]): DiffViewLine[] {
	const out = lines.map((l) => ({ ...l }));
	let i = 0;
	while (i < out.length) {
		if (out[i]!.kind !== "del") {
			i++;
			continue;
		}
		let d = i;
		while (d < out.length && out[d]!.kind === "del") d++;
		let e = d;
		while (e < out.length && out[e]!.kind === "add") e++;
		const pairs = Math.min(d - i, e - d);
		for (let k = 0; k < pairs; k++) {
			const del = out[i + k]!;
			const add = out[d + k]!;
			const w = wordDiff(del.text, add.text);
			const share = (r: [number, number][], len: number) => (len ? r.reduce((s, [x, y]) => s + y - x, 0) / len : 1);
			if (share(w.old, del.text.length) > MOSTLY && share(w.new, add.text.length) > MOSTLY) continue;
			if (w.old.length) del.words = w.old;
			if (w.new.length) add.words = w.new;
		}
		i = e;
	}
	return out;
}

/** A line's text cut at its word ranges: `{ text, mark }` pieces in order. */
export function wordPieces(text: string, words: readonly [number, number][] = []): { text: string; mark: boolean }[] {
	const out: { text: string; mark: boolean }[] = [];
	let at = 0;
	for (const [s, e] of words) {
		if (s > at) out.push({ text: text.slice(at, s), mark: false });
		if (e > s) out.push({ text: text.slice(s, e), mark: true });
		at = Math.max(at, e);
	}
	if (at < text.length || !out.length) out.push({ text: text.slice(at), mark: false });
	return out;
}

/** A hunk's rows with long unchanged stretches folded: `context` lines are kept next to each change. */
export type DiffRow = { type: "line"; line: DiffViewLine; index: number } | { type: "fold"; from: number; count: number };

export function foldRows(lines: readonly DiffViewLine[], context = 3, expanded = false): DiffRow[] {
	if (expanded) return lines.map((line, index) => ({ type: "line", line, index }));
	const keep = lines.map(() => false);
	lines.forEach((l, i) => {
		if (l.kind === "ctx") return;
		for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true;
	});
	const rows: DiffRow[] = [];
	let i = 0;
	while (i < lines.length) {
		if (keep[i]) {
			rows.push({ type: "line", line: lines[i]!, index: i });
			i++;
			continue;
		}
		let j = i;
		while (j < lines.length && !keep[j]) j++;
		// Folding one or two lines saves nothing: show them.
		if (j - i < 3) for (let k = i; k < j; k++) rows.push({ type: "line", line: lines[k]!, index: k });
		else rows.push({ type: "fold", from: i, count: j - i });
		i = j;
	}
	return rows;
}

/** Split mode: old on the left, new on the right; deletions and additions of one run share rows, the shorter side padded. */
export interface SplitRow {
	left: DiffViewLine | null;
	right: DiffViewLine | null;
	index: number;
}

export function splitRows(lines: readonly DiffViewLine[]): SplitRow[] {
	const rows: SplitRow[] = [];
	let i = 0;
	while (i < lines.length) {
		const line = lines[i]!;
		if (line.kind === "ctx") {
			rows.push({ left: line, right: line, index: i });
			i++;
			continue;
		}
		const dels: number[] = [];
		const adds: number[] = [];
		while (i < lines.length && lines[i]!.kind === "del") dels.push(i++);
		while (i < lines.length && lines[i]!.kind === "add") adds.push(i++);
		for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
			const d = dels[k];
			const a = adds[k];
			rows.push({ left: d === undefined ? null : lines[d]!, right: a === undefined ? null : lines[a]!, index: d ?? a! });
		}
	}
	return rows;
}

/** Lines added and removed over all hunks. */
export function diffStat(hunks: readonly DiffHunk[]): { add: number; del: number } {
	let add = 0;
	let del = 0;
	for (const h of hunks) for (const l of h.lines) l.kind === "add" ? add++ : l.kind === "del" ? del++ : 0;
	return { add, del };
}

/** The flat positions (`hunk:line`) where a change starts: `n` and `p` move between them. */
export function changeStarts(hunks: readonly DiffHunk[]): { hunk: number; line: number }[] {
	const out: { hunk: number; line: number }[] = [];
	hunks.forEach((h, hi) =>
		h.lines.forEach((l, li) => {
			if (l.kind !== "ctx" && (li === 0 || h.lines[li - 1]!.kind === "ctx")) out.push({ hunk: hi, line: li });
		}),
	);
	return out;
}

/** The next (`dir` 1) or previous (-1) change start from a position; wraps. */
export function nextChange(hunks: readonly DiffHunk[], at: { hunk: number; line: number } | null, dir: 1 | -1): { hunk: number; line: number } | null {
	const starts = changeStarts(hunks);
	if (!starts.length) return null;
	if (!at) return dir === 1 ? starts[0]! : starts[starts.length - 1]!;
	const cmp = (s: { hunk: number; line: number }) => (s.hunk - at.hunk) * 1e6 + (s.line - at.line);
	if (dir === 1) return starts.find((s) => cmp(s) > 0) ?? starts[0]!;
	return [...starts].reverse().find((s) => cmp(s) < 0) ?? starts[starts.length - 1]!;
}

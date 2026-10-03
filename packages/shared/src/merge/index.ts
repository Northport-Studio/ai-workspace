/**
 * Line-based three-way merge, the way `git merge-file` does it: what each
 * side changed against a common base is kept, changes that do not touch the
 * same lines merge silently, identical changes count once, and changes to
 * the same lines become a conflict hunk holding all three versions.
 *
 * Pure data in and out, so the runner merges with it and the review screen
 * builds a result from the same hunks (`resolveHunks`). Lines keep their
 * terminators, so joining every line gives back the exact text.
 */

/** A stretch of the result. `same`: nobody changed it. `merged`: one side (or both, identically) changed it, taken without asking. */
export type MergeHunk =
	| { kind: "same"; lines: string[] }
	| { kind: "merged"; side: "ours" | "theirs" | "both"; base: string[]; lines: string[] }
	| { kind: "conflict"; base: string[]; ours: string[]; theirs: string[] };

export interface MergeResult {
	/** No conflict hunks: `text` is the merged file. */
	clean: boolean;
	hunks: MergeHunk[];
	/** The merged text when clean; with conflicts, the text with every conflict left as it is in `ours`. */
	text: string;
	conflicts: number;
}

/** One line edit of a side against the base: `base[baseStart, baseStart+baseLen)` became `side[sideStart, sideStart+sideLen)`. */
interface Change {
	baseStart: number;
	baseLen: number;
	sideStart: number;
	sideLen: number;
}

/** Splits text into lines, each with its `\n` (the last one may have none). */
export function splitLines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** Beyond this many cells the middle of a diff is not searched line by line: it counts as one change. */
const MAX_CELLS = 4_000_000;

/**
 * The changes that turn `a` into `b`, smallest first by position. A plain
 * longest-common-subsequence over the lines that differ after the common
 * start and end are trimmed; for two huge, wholly different texts the
 * middle is one change instead.
 */
export function diffLines(a: readonly string[], b: readonly string[]): Change[] {
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const n = endA - start;
	const m = endB - start;
	if (n === 0 && m === 0) return [];
	if (n === 0 || m === 0 || n * m > MAX_CELLS) return [{ baseStart: start, baseLen: n, sideStart: start, sideLen: m }];

	// lcs[i][j]: the longest common run of a[start+i…] and b[start+j…].
	const width = m + 1;
	const lcs = new Uint32Array((n + 1) * width);
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			lcs[i * width + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1]! + 1 : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
		}
	}
	const changes: Change[] = [];
	let open: Change | null = null;
	let i = 0;
	let j = 0;
	const close = () => {
		if (open) changes.push(open);
		open = null;
	};
	while (i < n || j < m) {
		if (i < n && j < m && a[start + i] === b[start + j]) {
			close();
			i++;
			j++;
		} else if (j < m && (i === n || lcs[i * width + j + 1]! >= lcs[(i + 1) * width + j]!)) {
			open ??= { baseStart: start + i, baseLen: 0, sideStart: start + j, sideLen: 0 };
			open.sideLen++;
			j++;
		} else {
			open ??= { baseStart: start + i, baseLen: 0, sideStart: start + j, sideLen: 0 };
			open.baseLen++;
			i++;
		}
	}
	close();
	return changes;
}

/** What a side has in place of `base[from, to)`, given its changes that fall in that range. */
function sideRange(base: readonly string[], side: readonly string[], changes: Change[], from: number, to: number): string[] {
	if (changes.length === 0) return base.slice(from, to);
	const first = changes[0]!;
	const last = changes[changes.length - 1]!;
	const start = first.sideStart - (first.baseStart - from);
	const end = last.sideStart + last.sideLen + (to - (last.baseStart + last.baseLen));
	return side.slice(start, end);
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((line, i) => line === b[i]);

/** Merges `ours` and `theirs`, both edited from `base`. */
export function merge3(base: string, ours: string, theirs: string): MergeResult {
	if (ours === theirs) return { clean: true, hunks: ours ? [{ kind: "same", lines: splitLines(ours) }] : [], text: ours, conflicts: 0 };
	const b = splitLines(base);
	const o = splitLines(ours);
	const t = splitLines(theirs);
	const tagged = [...diffLines(b, o).map((c) => ({ ...c, side: "ours" as const })), ...diffLines(b, t).map((c) => ({ ...c, side: "theirs" as const }))].sort((x, y) => x.baseStart - y.baseStart || (x.side === y.side ? 0 : x.side === "ours" ? -1 : 1));

	const hunks: MergeHunk[] = [];
	const pushSame = (lines: string[]) => {
		if (lines.length === 0) return;
		const last = hunks[hunks.length - 1];
		if (last?.kind === "same") last.lines.push(...lines);
		else hunks.push({ kind: "same", lines });
	};
	let offset = 0;
	let conflicts = 0;
	for (let i = 0; i < tagged.length; ) {
		const from = tagged[i]!.baseStart;
		let to = from + tagged[i]!.baseLen;
		const region = [tagged[i]!];
		i++;
		// Changes that overlap belong to one region. Edits of neighbouring lines do not overlap and merge; an insertion
		// where the other side changed or inserted something has no order of its own, so it does.
		const touches = (next: Change) => next.baseStart < to || (next.baseStart === to && (next.baseLen === 0 || region.some((c) => c.baseLen === 0 && c.baseStart === to)));
		while (i < tagged.length && touches(tagged[i]!)) {
			to = Math.max(to, tagged[i]!.baseStart + tagged[i]!.baseLen);
			region.push(tagged[i]!);
			i++;
		}
		pushSame(b.slice(offset, from));
		const mine = region.filter((c) => c.side === "ours");
		const yours = region.filter((c) => c.side === "theirs");
		const baseLines = b.slice(from, to);
		const oursLines = sideRange(b, o, mine, from, to);
		const theirsLines = sideRange(b, t, yours, from, to);
		if (yours.length === 0) hunks.push({ kind: "merged", side: "ours", base: baseLines, lines: oursLines });
		else if (mine.length === 0) hunks.push({ kind: "merged", side: "theirs", base: baseLines, lines: theirsLines });
		else if (same(oursLines, theirsLines)) hunks.push({ kind: "merged", side: "both", base: baseLines, lines: oursLines });
		else {
			hunks.push({ kind: "conflict", base: baseLines, ours: oursLines, theirs: theirsLines });
			conflicts++;
		}
		offset = to;
	}
	pushSame(b.slice(offset));
	return { clean: conflicts === 0, hunks, conflicts, text: resolveHunks(hunks, () => "ours") };
}

/** How one conflict hunk is settled: one side, both (ours first), or text written by hand. */
export type HunkChoice = "ours" | "theirs" | "both" | { text: string };

/** The text the hunks make when each conflict is settled as `choose(index)` says (index counts conflicts only). */
export function resolveHunks(hunks: readonly MergeHunk[], choose: (conflict: number) => HunkChoice): string {
	let out = "";
	let n = 0;
	for (const hunk of hunks) {
		if (hunk.kind !== "conflict") {
			out += hunk.lines.join("");
			continue;
		}
		const choice = choose(n++);
		if (choice === "ours") out += hunk.ours.join("");
		else if (choice === "theirs") out += hunk.theirs.join("");
		else if (choice === "both") out += withNewline(hunk.ours.join("")) + hunk.theirs.join("");
		else out += choice.text;
	}
	return out;
}

/** Joining two blocks of lines must not glue the last line of one to the first of the other. */
const withNewline = (text: string) => (text && !text.endsWith("\n") ? `${text}\n` : text);

/** One line of a side shown against the base: kept, removed (only in the base) or added (only in the side). */
export interface DiffLine {
	op: "keep" | "del" | "add";
	text: string;
}

/** What a side did to a stretch of the base, line by line, for showing "what's removed, what's added". */
export function lineDiff(base: readonly string[], side: readonly string[]): DiffLine[] {
	const out: DiffLine[] = [];
	let at = 0;
	for (const change of diffLines(base, side)) {
		for (; at < change.baseStart; at++) out.push({ op: "keep", text: base[at]! });
		for (let k = 0; k < change.baseLen; k++) out.push({ op: "del", text: base[change.baseStart + k]! });
		for (let k = 0; k < change.sideLen; k++) out.push({ op: "add", text: side[change.sideStart + k]! });
		at = change.baseStart + change.baseLen;
	}
	for (; at < base.length; at++) out.push({ op: "keep", text: base[at]! });
	return out;
}

/**
 * Line diffs for the review digest: Myers' algorithm over lines, and the hunks the detail panel draws, with the
 * runs that did not change collapsed into one line that says so.
 */
import type { ReviewHunk, ReviewHunkLine } from "@yard/shared/contract";

export type LineOp = { op: "=" | "-" | "+"; a: number; b: number };

/** Edits above this many are not searched for: the middle is shown as removed and added. */
const MAX_EDITS = 2000;

/** The edit script from `a` to `b`, with common prefix and suffix trimmed first. */
export function diffLines(a: string[], b: string[]): LineOp[] {
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const ops: LineOp[] = [];
	for (let i = 0; i < start; i++) ops.push({ op: "=", a: i, b: i });
	ops.push(...middle(a, b, start, endA, start, endB));
	for (let i = 0; endA + i < a.length; i++) ops.push({ op: "=", a: endA + i, b: endB + i });
	return ops;
}

function middle(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number): LineOp[] {
	const n = a1 - a0;
	const m = b1 - b0;
	const replace = () => [...Array.from({ length: n }, (_, i) => ({ op: "-" as const, a: a0 + i, b: -1 })), ...Array.from({ length: m }, (_, j) => ({ op: "+" as const, a: -1, b: b0 + j }))];
	if (n === 0 || m === 0) return replace();
	const max = Math.min(n + m, MAX_EDITS);
	const offset = max + 1;
	const v = new Int32Array(2 * max + 3);
	const trace: Int32Array[] = [];
	let found = -1;
	for (let d = 0; d <= max && found < 0; d++) {
		trace.push(v.slice());
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1;
			let y = x - k;
			while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
				x++;
				y++;
			}
			v[offset + k] = x;
			if (x >= n && y >= m) {
				found = d;
				break;
			}
		}
	}
	if (found < 0) return replace();
	const ops: LineOp[] = [];
	let x = n;
	let y = m;
	for (let d = found; d > 0; d--) {
		const prev = trace[d]!;
		const k = x - y;
		const prevK = k === -d || (k !== d && prev[offset + k - 1]! < prev[offset + k + 1]!) ? k + 1 : k - 1;
		const prevX = prev[offset + prevK]!;
		const prevY = prevX - prevK;
		while (x > prevX && y > prevY) ops.push({ op: "=", a: a0 + --x, b: b0 + --y });
		if (x === prevX) ops.push({ op: "+", a: -1, b: b0 + --y });
		else ops.push({ op: "-", a: a0 + --x, b: -1 });
	}
	while (x > 0 && y > 0) ops.push({ op: "=", a: a0 + --x, b: b0 + --y });
	return ops.reverse();
}

export function countOps(ops: LineOp[]): { additions: number; deletions: number } {
	let additions = 0;
	let deletions = 0;
	for (const o of ops) {
		if (o.op === "+") additions++;
		else if (o.op === "-") deletions++;
	}
	return { additions, deletions };
}

export function splitLines(text: string): string[] {
	if (!text) return [];
	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	if (lines[lines.length - 1] === "") lines.pop();
	return lines;
}

const MAX_LINE = 2000;
const MAX_HUNK_LINES = 400;
/** Unchanged lines kept around an edit before the rest of a run is collapsed. */
const CONTEXT = 3;

export interface HunkOptions {
	path: string;
	header: string;
	/** Where `before` and `after` start in their files, 1-based. */
	oldStart?: number;
	newStart?: number;
	/** What a collapsed run says: "unchanged" or "moved from apps/x.ts, unchanged". */
	unchanged?: string;
	/** Line pairs that differ only by a rename: shaded instead of removed and added. */
	renamed?: (oldLine: string, newLine: string) => boolean;
}

/** The structure hunk of one change: its edits with a little context, and every longer unchanged run collapsed. */
export function buildHunk(before: string[], after: string[], options: HunkOptions): ReviewHunk {
	const ops = diffLines(before, after);
	const oldStart = options.oldStart ?? 1;
	const newStart = options.newStart ?? 1;
	const lines: ReviewHunkLine[] = [];
	const clip = (s: string) => (s.length > MAX_LINE ? `${s.slice(0, MAX_LINE - 1)}…` : s);
	const changed = ops.map((o) => o.op !== "=");
	const near = (i: number) => {
		for (let j = Math.max(0, i - CONTEXT); j <= Math.min(ops.length - 1, i + CONTEXT); j++) if (changed[j]) return true;
		return false;
	};
	let run = 0;
	const flushRun = () => {
		if (run > 0) lines.push({ kind: "collapsed", text: `${run} line${run === 1 ? "" : "s"} ${options.unchanged ?? "unchanged"}`, oldLine: null, newLine: null });
		run = 0;
	};
	for (let i = 0; i < ops.length; i++) {
		const o = ops[i]!;
		if (o.op === "=") {
			if (!near(i)) {
				run++;
				continue;
			}
			flushRun();
			lines.push({ kind: "context", text: clip(after[o.b]!), oldLine: oldStart + o.a, newLine: newStart + o.b });
			continue;
		}
		flushRun();
		// A removed line followed by its added twin that differs only by a rename is one shaded line.
		if (o.op === "-" && options.renamed) {
			const next = ops.slice(i + 1).find((n) => n.op !== "-");
			const pairIndex = next && next.op === "+" ? ops.indexOf(next) : -1;
			if (pairIndex > 0 && pairIndex === i + 1 && options.renamed(before[o.a]!, after[next!.b]!)) {
				lines.push({ kind: "rename", text: clip(after[next!.b]!), oldLine: oldStart + o.a, newLine: newStart + next!.b });
				i++;
				continue;
			}
		}
		if (o.op === "-") lines.push({ kind: "del", text: clip(before[o.a]!), oldLine: oldStart + o.a, newLine: null });
		else lines.push({ kind: "add", text: clip(after[o.b]!), oldLine: null, newLine: newStart + o.b });
	}
	flushRun();
	const omitted = Math.max(0, lines.length - MAX_HUNK_LINES);
	return { path: options.path, header: options.header, lines: lines.slice(0, MAX_HUNK_LINES), omitted };
}

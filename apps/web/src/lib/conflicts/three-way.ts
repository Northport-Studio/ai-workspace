/**
 * Conflict mode (A23): one three-way view for every conflict Yard shows, ours / base / theirs per clash. A saved file's
 * conflict (`ConflictReview`, hunks from `merge3`) and a merge's conflict markers in a worktree (`ManualMerge`, hunks
 * read from the file) are both read into `ThreeWayHunk`s here, so `ThreeWay.svelte` lays out either the same way.
 * Pure: the take and resolve state stays with the two systems; this only reads and steps through it.
 */
import type { ConflictChoice, ConflictPart } from "@yard/shared/ui/diff/conflict-markers.ts";
import type { HunkChoice } from "@yard/shared/merge";

/** One stretch of the file. `base` is null when the file does not say where both started (a merge without diff3). */
export type ThreeWayHunk =
	| { kind: "same"; lines: string[] }
	| { kind: "merged"; from: string; lines: string[] }
	| { kind: "conflict"; index: number; base: string[] | null; ours: string[]; theirs: string[] };

export type ThreeWayConflict = Extract<ThreeWayHunk, { kind: "conflict" }>;

/** How one clash is settled on screen: a side, both, written by hand, or not yet. */
export type ThreeWayPick = "ours" | "theirs" | "both" | "custom" | null;

/** A file in the list on the left. */
export interface ThreeWayFile {
	id: string;
	name: string;
	/** Its path, or where it is (`project/path`). */
	sub: string;
	tone: "ok" | "danger" | "info";
	/** `2 conflicts`, `Resolved`, `Not saved`. */
	state: string;
}

const split = (text: string): string[] => (text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : []);
const trimmed = (lines: readonly string[]): string[] => lines.map((line) => line.replace(/\r?\n$/, ""));

/** A saved file's review hunks (lines with their endings, from `merge3`). `fromName` names the side a merged stretch came from. */
export function fromReview(
	hunks: readonly ({ kind: "same"; lines: string[] } | { kind: "merged"; side: "ours" | "theirs" | "both"; lines: string[] } | { kind: "conflict"; index: number; base: string[]; ours: string[]; theirs: string[] })[],
	fromName: (side: "ours" | "theirs" | "both") => string,
): ThreeWayHunk[] {
	return hunks.map((hunk): ThreeWayHunk => {
		if (hunk.kind === "conflict") return { kind: "conflict", index: hunk.index, base: trimmed(hunk.base), ours: trimmed(hunk.ours), theirs: trimmed(hunk.theirs) };
		if (hunk.kind === "merged") return { kind: "merged", from: fromName(hunk.side), lines: trimmed(hunk.lines) };
		return { kind: "same", lines: trimmed(hunk.lines) };
	});
}

/** A file with git's conflict markers, in parts (`parseConflicts`). */
export function fromParts(parts: readonly ConflictPart[]): ThreeWayHunk[] {
	return parts.map((part): ThreeWayHunk => (part.kind === "conflict" ? { kind: "conflict", index: part.index, base: part.base === null ? null : split(part.base), ours: split(part.ours), theirs: split(part.theirs) } : { kind: "same", lines: split(part.text) }));
}

export const conflictsOf = (hunks: readonly ThreeWayHunk[]): ThreeWayConflict[] => hunks.filter((hunk): hunk is ThreeWayConflict => hunk.kind === "conflict");

/** A review's choice as the view picks it. */
export function pickOfChoice(choice: HunkChoice | ConflictChoice | null | undefined): ThreeWayPick {
	if (choice === null || choice === undefined) return null;
	if (typeof choice === "object") return "custom";
	return choice === "both-theirs-first" ? "both" : choice;
}

/** What a pick puts in the result for one clash, as lines (for the phone card's preview). */
export function takenLines(hunk: ThreeWayConflict, pick: ThreeWayPick, text = ""): string[] | null {
	if (pick === "ours") return hunk.ours;
	if (pick === "theirs") return hunk.theirs;
	if (pick === "both") return [...hunk.ours, ...hunk.theirs];
	if (pick === "custom") return split(text);
	return null;
}

/** How far along a file is: clashes decided, of how many. */
export function progress(picks: readonly ThreeWayPick[]): { decided: number; total: number; done: boolean } {
	const decided = picks.filter((pick) => pick !== null).length;
	return { decided, total: picks.length, done: picks.length > 0 && decided === picks.length };
}

/** The card one step on from `at` (phone: one clash at a time), kept inside the list. */
export function stepCard(at: number, total: number, dir: 1 | -1): number {
	if (total <= 0) return 0;
	return Math.min(Math.max(at + dir, 0), total - 1);
}

/** After a clash is taken: the next one still open after it, else the first open one, else where it was. */
export function nextOpen(picks: readonly ThreeWayPick[], at: number): number {
	for (let i = at + 1; i < picks.length; i++) if (picks[i] === null) return i;
	const first = picks.findIndex((pick) => pick === null);
	return first >= 0 ? first : Math.min(Math.max(at, 0), Math.max(picks.length - 1, 0));
}

/** "Took ours" and so on, for a clash's status. */
export const PICKED: Record<Exclude<ThreeWayPick, null>, string> = { ours: "Took ours", theirs: "Took theirs", both: "Took both", custom: "Edited" };

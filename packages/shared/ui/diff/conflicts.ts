/**
 * The ConflictEditor's data (F27): a file with git's conflict markers read into three texts (ours, theirs, the result)
 * and, per conflict, the lines it covers in each. Accepting a side rewrites the conflict's lines in the result and
 * shifts the ranges after it. Pure, so the editor stays stateless and the host keeps the model.
 */
import { parseConflicts } from "./conflict-markers.ts";

/** `[start, end)`: 0-based line numbers, end not included. */
export type LineRange = [number, number];

export interface ConflictRegion {
	id: string;
	oursRange: LineRange;
	theirsRange: LineRange;
	resultRange: LineRange;
	resolved?: boolean;
}

export type AcceptSide = "ours" | "theirs" | "both";

export interface ConflictModel {
	path: string;
	ours: string;
	theirs: string;
	base?: string;
	/** The file as it will be saved: unresolved conflicts still hold their markers. */
	result: string;
	conflicts: ConflictRegion[];
	oursLabel?: string;
	theirsLabel?: string;
}

const lineCount = (text: string) => (text ? (text.match(/\n/g)?.length ?? 0) + (text.endsWith("\n") ? 0 : 1) : 0);
/** The file's lines without their endings, as the panes draw them. */
export const textLines = (text: string): string[] => (text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : []);

/** Reads a file with conflict markers. Each conflict's id is `c<index>`. */
export function conflictModel(path: string, text: string): ConflictModel {
	const parts = parseConflicts(text);
	let ours = "";
	let theirs = "";
	let base = "";
	let hasBase = false;
	let o = 0;
	let t = 0;
	let r = 0;
	let oursLabel: string | undefined;
	let theirsLabel: string | undefined;
	const conflicts: ConflictRegion[] = [];
	for (const part of parts) {
		if (part.kind === "text") {
			const n = lineCount(part.text);
			ours += part.text;
			theirs += part.text;
			base += part.text;
			o += n;
			t += n;
			r += n;
			continue;
		}
		const on = lineCount(part.ours);
		const tn = lineCount(part.theirs);
		const rn = lineCount(part.raw);
		conflicts.push({ id: `c${part.index}`, oursRange: [o, o + on], theirsRange: [t, t + tn], resultRange: [r, r + rn] });
		ours += part.ours;
		theirs += part.theirs;
		if (part.base !== null) {
			hasBase = true;
			base += part.base;
		}
		oursLabel ??= part.oursLabel || undefined;
		theirsLabel ??= part.theirsLabel || undefined;
		o += on;
		t += tn;
		r += rn;
	}
	return { path, ours, theirs, base: hasBase ? base : undefined, result: text, conflicts, oursLabel, theirsLabel };
}

/** The lines of `text` in `range`, with their endings. */
function sliceLines(text: string, [start, end]: LineRange): string {
	const all = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	return all.slice(start, end).join("");
}

const withNewline = (text: string) => (text && !text.endsWith("\n") ? `${text}\n` : text);

/** What accepting `side` puts in the result for one conflict. */
export function acceptedText(model: ConflictModel, region: ConflictRegion, side: AcceptSide): string {
	const ours = sliceLines(model.ours, region.oursRange);
	const theirs = sliceLines(model.theirs, region.theirsRange);
	if (side === "ours") return ours;
	if (side === "theirs") return theirs;
	return withNewline(ours) + theirs;
}

/** The model with conflict `id` settled by `side`: its result lines replaced, later result ranges moved. */
export function acceptConflict(model: ConflictModel, id: string, side: AcceptSide): ConflictModel {
	const at = model.conflicts.findIndex((c) => c.id === id);
	if (at < 0) return model;
	const region = model.conflicts[at]!;
	const all = model.result.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	const [start, end] = region.resultRange;
	let text = acceptedText(model, region, side);
	// The last line of the file had no ending: keep it that way when the conflict closed the file.
	if (end >= all.length && !model.result.endsWith("\n") && text.endsWith("\n")) text = text.slice(0, -1);
	const tailNeedsBreak = end < all.length && text && !text.endsWith("\n");
	if (tailNeedsBreak) text += "\n";
	const result = all.slice(0, start).join("") + text + all.slice(end).join("");
	const shift = lineCount(text) - (end - start);
	const conflicts = model.conflicts.map((c, i): ConflictRegion => {
		if (i === at) return { ...c, resultRange: [start, start + lineCount(text)], resolved: true };
		if (i > at) return { ...c, resultRange: [c.resultRange[0] + shift, c.resultRange[1] + shift] };
		return c;
	});
	return { ...model, result, conflicts };
}

/** Every conflict settled: the result has no markers left from them. */
export const allResolved = (conflicts: readonly ConflictRegion[]): boolean => conflicts.every((c) => c.resolved);

/** How many are settled, for "1 of 2 resolved". */
export const resolvedCount = (conflicts: readonly ConflictRegion[]): number => conflicts.filter((c) => c.resolved).length;

/** The next (1) or previous (-1) open conflict after `id`, wrapping; null when none is open. */
export function nextConflict(conflicts: readonly ConflictRegion[], id: string | null, dir: 1 | -1): string | null {
	const open = conflicts.filter((c) => !c.resolved);
	if (!open.length) return null;
	const n = conflicts.length;
	const found = id ? conflicts.findIndex((c) => c.id === id) : -1;
	// With nothing focused, start just outside the list so the first step lands on the first (or last) one.
	const at = found >= 0 ? found : dir === 1 ? n - 1 : 0;
	for (let k = 1; k <= n; k++) {
		const c = conflicts[(((at + dir * k) % n) + n) % n]!;
		if (!c.resolved) return c.id;
	}
	return null;
}

/** Which conflict, if any, a 0-based line of a pane belongs to. */
export function regionAt(conflicts: readonly ConflictRegion[], pane: "ours" | "theirs" | "result", line: number): ConflictRegion | undefined {
	const key = pane === "ours" ? "oursRange" : pane === "theirs" ? "theirsRange" : "resultRange";
	return conflicts.find((c) => line >= c[key][0] && line < c[key][1]);
}

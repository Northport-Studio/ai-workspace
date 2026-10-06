/**
 * Snapping a dragged or resized block to the blocks around it.
 *
 * Each block offers three lines per axis: its two edges and its centre. A
 * moving box snaps when one of its own lines comes within `threshold` of
 * one of another block's, on each axis separately; the lines it then shares
 * with others are returned as guides to draw. Without a block line in reach,
 * `grid` (when given) snaps the box's top-left corner to the grid instead.
 *
 * Everything is in canvas px; the caller turns the screen-px threshold into
 * canvas px for the zoom it is at.
 */
import type { Rect } from "./geometry.ts";

/** How close (screen px) a line must come to another before it snaps. */
export const SNAP_PX = 6;
/** The dotted grid drawn on the canvas, in canvas px. */
export const GRID_PX = 20;

/** A line to draw: on the `x` axis a vertical line at `x = at` from `from` to `to` (y); on `y` a horizontal one. */
export interface SnapGuide {
	axis: "x" | "y";
	at: number;
	from: number;
	to: number;
}

/** The sides of a box a resize moves: `w`/`e` on the x axis, `n`/`s` on y (`"se"` moves the right and the bottom edge). */
export type SnapHandle = string;

type Axis = "x" | "y";

const start = (r: Rect, axis: Axis) => (axis === "x" ? r.x : r.y);
const size = (r: Rect, axis: Axis) => (axis === "x" ? r.w : r.h);
/** The edges and centre of a box on one axis. */
const lines = (r: Rect, axis: Axis): number[] => [start(r, axis), start(r, axis) + size(r, axis) / 2, start(r, axis) + size(r, axis)];

/** Lines closer than this are the same line (rounding). */
const SAME = 0.5;

/** The smallest shift that puts one of `own` on one of `others`' lines, if there is one within `threshold`. */
function nearest(own: number[], targets: number[], threshold: number): number | null {
	let best: number | null = null;
	for (const line of own) {
		for (const target of targets) {
			const shift = target - line;
			if (Math.abs(shift) <= threshold && (best === null || Math.abs(shift) < Math.abs(best))) best = shift;
		}
	}
	return best;
}

/** The guides of `box` on `axis`: each of its `own` lines another box shares, drawn across both. */
function guidesFor(box: Rect, own: number[], others: readonly Rect[], axis: Axis): SnapGuide[] {
	const cross: Axis = axis === "x" ? "y" : "x";
	const out: SnapGuide[] = [];
	for (const at of own) {
		let from = start(box, cross);
		let to = from + size(box, cross);
		let shared = false;
		for (const other of others) {
			if (!lines(other, axis).some((line) => Math.abs(line - at) < SAME)) continue;
			shared = true;
			from = Math.min(from, start(other, cross));
			to = Math.max(to, start(other, cross) + size(other, cross));
		}
		if (shared && !out.some((guide) => Math.abs(guide.at - at) < SAME)) out.push({ axis, at, from, to });
	}
	return out;
}

const toGrid = (value: number, grid: number) => Math.round(value / grid) * grid;

/**
 * Moving `box` (where the pointer would put it): the shift that snaps it and the guides to draw.
 * `grid` snaps its top-left corner on an axis no block line snapped.
 */
export function snapMove(box: Rect, others: readonly Rect[], threshold: number, grid?: number): { dx: number; dy: number; guides: SnapGuide[] } {
	const shift = { x: 0, y: 0 };
	for (const axis of ["x", "y"] as const) {
		const targets = others.flatMap((other) => lines(other, axis));
		const found = nearest(lines(box, axis), targets, threshold);
		if (found !== null) shift[axis] = found;
		else if (grid) shift[axis] = toGrid(start(box, axis), grid) - start(box, axis);
	}
	const moved = { ...box, x: box.x + shift.x, y: box.y + shift.y };
	return { dx: shift.x, dy: shift.y, guides: [...guidesFor(moved, lines(moved, "x"), others, "x"), ...guidesFor(moved, lines(moved, "y"), others, "y")] };
}

/**
 * Resizing `box` (as the pointer would make it) by the sides in `handle`: the box with each moving side
 * snapped to a line of another block (or, with `grid`, to the grid), and the guides to draw. Sides that do
 * not move stay where they are; a side never snaps past `min` from its opposite side.
 */
export function snapResize(box: Rect, handle: SnapHandle, others: readonly Rect[], threshold: number, grid?: number, min?: { w: number; h: number }): { rect: Rect; guides: SnapGuide[] } {
	const rect = { ...box };
	const guides: SnapGuide[] = [];
	const sides: { axis: Axis; far: boolean }[] = [];
	if (handle.includes("w")) sides.push({ axis: "x", far: false });
	if (handle.includes("e")) sides.push({ axis: "x", far: true });
	if (handle.includes("n")) sides.push({ axis: "y", far: false });
	if (handle.includes("s")) sides.push({ axis: "y", far: true });
	for (const { axis, far } of sides) {
		const lo = start(rect, axis);
		const hi = lo + size(rect, axis);
		const edge = far ? hi : lo;
		const targets = others.flatMap((other) => lines(other, axis));
		const found = nearest([edge], targets, threshold);
		const shift = found ?? (grid ? toGrid(edge, grid) - edge : 0);
		const least = min ? (axis === "x" ? min.w : min.h) : 0;
		const next = far ? Math.max(lo + least, hi + shift) : Math.min(hi - least, lo + shift);
		if (axis === "x") {
			if (far) rect.w = next - rect.x;
			else ((rect.w = hi - next), (rect.x = next));
		} else if (far) rect.h = next - rect.y;
		else ((rect.h = hi - next), (rect.y = next));
		guides.push(...guidesFor(rect, [next], others, axis));
	}
	return { rect, guides };
}

/** The box around several boxes. */
export function bounds(rects: readonly Rect[]): Rect | null {
	if (rects.length === 0) return null;
	const x = Math.min(...rects.map((r) => r.x));
	const y = Math.min(...rects.map((r) => r.y));
	const right = Math.max(...rects.map((r) => r.x + r.w));
	const bottom = Math.max(...rects.map((r) => r.y + r.h));
	return { x, y, w: right - x, h: bottom - y };
}

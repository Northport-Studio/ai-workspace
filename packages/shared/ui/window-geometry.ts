/**
 * Geometry for dialogs that behave like windows: they open centred, can be
 * dragged by their header and resized from any edge or corner, and never
 * leave the screen by more than half. Coordinates are for `position: fixed`.
 */
export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const EDGES: Edge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/** Room kept around a window that opens at its default size. */
const MARGIN = 24;

/** A window of the given size centred in the viewport, shrunk to fit it. */
export function centered(width: number, height: number, vw: number, vh: number): Rect {
	const w = Math.max(0, Math.min(width, vw - 2 * MARGIN));
	const h = Math.max(0, Math.min(height, vh - 2 * MARGIN));
	return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w, h };
}

/**
 * A window centred in the viewport as far as `area` (a part of the page, such as a canvas under the page's head) allows:
 * shrunk and moved the least it takes to stay inset from the area's edges.
 */
export function centeredIn(width: number, height: number, vw: number, vh: number, area: Rect): Rect {
	const fit = (size: number, start: number, length: number, centre: number): [number, number] => {
		const s = Math.max(0, Math.min(size, length - 2 * MARGIN));
		const lo = start + MARGIN;
		const hi = start + length - MARGIN - s;
		return [Math.round(Math.max(lo, Math.min(centre - s / 2, hi))), s];
	};
	const [x, w] = fit(width, area.x, area.w, vw / 2);
	const [y, h] = fit(height, area.y, area.h, vh / 2);
	return { x, y, w, h };
}

/**
 * Keeps at least half of the window on screen, sideways and downwards. The
 * top edge never goes above the viewport, so the header (the only place to
 * drag it back from) is always reachable.
 */
export function clampRect(rect: Rect, vw: number, vh: number): Rect {
	const x = Math.min(Math.max(rect.x, -rect.w / 2), vw - rect.w / 2);
	const y = Math.min(Math.max(rect.y, 0), vh - rect.h / 2);
	return { ...rect, x: Math.round(x), y: Math.round(y) };
}

/** `start` moved by the pointer delta. */
export function moveRect(start: Rect, dx: number, dy: number, vw: number, vh: number): Rect {
	return clampRect({ ...start, x: start.x + dx, y: start.y + dy }, vw, vh);
}

/** `start` resized from `edge` by the pointer delta, never below the minimum size; the opposite edge stays put. */
export function resizeRect(start: Rect, edge: Edge, dx: number, dy: number, min: { w: number; h: number }, vw: number, vh: number): Rect {
	let { x, y, w, h } = start;
	if (edge.includes("e")) w = Math.max(min.w, start.w + dx);
	if (edge.includes("s")) h = Math.max(min.h, start.h + dy);
	if (edge.includes("w")) {
		w = Math.max(min.w, start.w - dx);
		x = start.x + start.w - w;
	}
	if (edge.includes("n")) {
		// The top edge stops at the top of the viewport.
		const top = Math.max(0, Math.min(start.y + dy, start.y + start.h - min.h));
		h = start.y + start.h - top;
		y = top;
	}
	return clampRect({ x, y, w, h }, vw, vh);
}

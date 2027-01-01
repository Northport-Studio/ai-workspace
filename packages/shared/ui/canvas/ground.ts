/**
 * Geometry for Pane's canvas ground (A49): where a connector runs between two blocks, and how the minimap scales the
 * board into its corner. Pure, so the shapes are tested without a browser.
 */

/** A block's box in canvas px. */
export interface GroundBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** What the screen shows: the canvas point at its top-left corner is `-x / zoom`, as the board's transform has it. */
export interface GroundViewport {
	x: number;
	y: number;
	zoom: number;
}

type Side = "left" | "right" | "top" | "bottom";

const centre = (b: GroundBox) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The side of `from` that faces `to`: the axis with the larger gap between the centres wins. */
export function facing(from: GroundBox, to: GroundBox): Side {
	const a = centre(from);
	const b = centre(to);
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
	return dy >= 0 ? "bottom" : "top";
}

const opposite: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** The middle of a box's side. */
export function anchor(b: GroundBox, side: Side): { x: number; y: number } {
	if (side === "left") return { x: b.x, y: b.y + b.h / 2 };
	if (side === "right") return { x: b.x + b.w, y: b.y + b.h / 2 };
	if (side === "top") return { x: b.x + b.w / 2, y: b.y };
	return { x: b.x + b.w / 2, y: b.y + b.h };
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * An SVG path from one block to another: it leaves the side of `from` that faces `to`, enters the side of `to` that
 * faces back, and bends as a cubic curve whose handles run straight out of each side (half the gap, at least 24px).
 */
export function connectorPath(from: GroundBox, to: GroundBox): { d: string; end: { x: number; y: number; side: Side } } {
	const out = facing(from, to);
	const into = opposite[out];
	const a = anchor(from, out);
	const b = anchor(to, into);
	const horizontal = out === "left" || out === "right";
	const pull = Math.max(24, (horizontal ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y)) / 2);
	const sign = out === "right" || out === "bottom" ? 1 : -1;
	const c1 = horizontal ? { x: a.x + sign * pull, y: a.y } : { x: a.x, y: a.y + sign * pull };
	const c2 = horizontal ? { x: b.x - sign * pull, y: b.y } : { x: b.x, y: b.y - sign * pull };
	const d = `M${round(a.x)} ${round(a.y)} C${round(c1.x)} ${round(c1.y)} ${round(c2.x)} ${round(c2.y)} ${round(b.x)} ${round(b.y)}`;
	return { d, end: { x: round(b.x), y: round(b.y), side: into } };
}

/** A small arrow head at a connector's end, pointing into the side it enters. */
export function arrowHead(end: { x: number; y: number; side: Side }, size = 6): string {
	const { x, y, side } = end;
	const s = size;
	if (side === "left") return `M${x} ${y} L${x - s} ${y - s / 2} L${x - s} ${y + s / 2} Z`;
	if (side === "right") return `M${x} ${y} L${x + s} ${y - s / 2} L${x + s} ${y + s / 2} Z`;
	if (side === "top") return `M${x} ${y} L${x - s / 2} ${y - s} L${x + s / 2} ${y - s} Z`;
	return `M${x} ${y} L${x - s / 2} ${y + s} L${x + s / 2} ${y + s} Z`;
}

/** The box around every block (and the view, when given), so the minimap shows both. Null for an empty board. */
export function bounds(boxes: GroundBox[], view?: GroundBox): GroundBox | null {
	const all = view ? [...boxes, view] : boxes;
	if (!all.length) return null;
	const x = Math.min(...all.map((b) => b.x));
	const y = Math.min(...all.map((b) => b.y));
	const r = Math.max(...all.map((b) => b.x + b.w));
	const btm = Math.max(...all.map((b) => b.y + b.h));
	return { x, y, w: r - x, h: btm - y };
}

/** The part of the board on screen, in canvas px. */
export function viewBox(viewport: GroundViewport, size: { w: number; h: number }): GroundBox {
	const z = viewport.zoom || 1;
	return { x: -viewport.x / z, y: -viewport.y / z, w: size.w / z, h: size.h / z };
}

export interface MinimapLayout {
	/** Each block, in minimap px. */
	blocks: GroundBox[];
	/** The view, in minimap px. */
	view: GroundBox | null;
	/** Minimap px per canvas px. */
	scale: number;
	/** The canvas point at the minimap's top-left corner. */
	origin: { x: number; y: number };
}

/** Scales the blocks and the view into a `width` x `height` corner, keeping the aspect and centring what is left. */
export function minimapLayout(boxes: GroundBox[], view: GroundBox | null, width: number, height: number, pad = 6): MinimapLayout {
	const all = bounds(boxes, view ?? undefined);
	if (!all || all.w <= 0 || all.h <= 0) return { blocks: [], view: null, scale: 1, origin: { x: 0, y: 0 } };
	const scale = Math.min((width - pad * 2) / all.w, (height - pad * 2) / all.h);
	const ox = all.x - (width / scale - all.w) / 2;
	const oy = all.y - (height / scale - all.h) / 2;
	const place = (b: GroundBox): GroundBox => ({ x: round((b.x - ox) * scale), y: round((b.y - oy) * scale), w: round(Math.max(1, b.w * scale)), h: round(Math.max(1, b.h * scale)) });
	return { blocks: boxes.map(place), view: view ? place(view) : null, scale, origin: { x: ox, y: oy } };
}

/** A press on the minimap (minimap px) as the viewport that centres the board on that point. */
export function minimapPan(layout: MinimapLayout, at: { x: number; y: number }, zoom: number, size: { w: number; h: number }): GroundViewport {
	const cx = layout.origin.x + at.x / layout.scale;
	const cy = layout.origin.y + at.y / layout.scale;
	return { x: round(size.w / 2 - cx * zoom), y: round(size.h / 2 - cy * zoom), zoom };
}

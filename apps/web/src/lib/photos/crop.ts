/**
 * The crop tool's maths (A41, §2.5). The photo is turned in quarter turns first, then straightened (a few degrees,
 * the picture scaled up so no corner shows), then cropped: the crop is a rectangle in fractions of what the quarter
 * turns leave (the "frame"), the same order the runner applies (`photos.edit`). Pure: no DOM, no state.
 */
import type { PhotoEdit } from "@yard/shared/contract";

export interface CropRect {
	x: number;
	y: number;
	w: number;
	h: number;
}
export type QuarterTurn = 0 | 90 | 180 | 270;
export type AspectId = "free" | "16:9" | "4:5" | "1:1" | "original";
export type CropHandle = "nw" | "ne" | "sw" | "se" | "move";

export const FULL: CropRect = { x: 0, y: 0, w: 1, h: 1 };
/** The smallest crop, as a fraction of the frame's side. */
export const MIN_SIDE = 0.05;
export const STRAIGHTEN_MAX = 45;

export const ASPECTS: { id: AspectId; label: string }[] = [
	{ id: "free", label: "Free" },
	{ id: "16:9", label: "16:9" },
	{ id: "4:5", label: "4:5" },
	{ id: "1:1", label: "1:1" },
	{ id: "original", label: "Original" },
];

/** Width over height of an aspect preset; null for Free. `original` is the photo's own shape (before any turn). */
export function aspectRatio(id: AspectId, original: { width: number; height: number }): number | null {
	switch (id) {
		case "16:9":
			return 16 / 9;
		case "4:5":
			return 4 / 5;
		case "1:1":
			return 1;
		case "original":
			return original.height > 0 ? original.width / original.height : 1;
		default:
			return null;
	}
}

/** The size after quarter turns: 90° and 270° swap the sides. */
export function turnedSize(width: number, height: number, rotate: QuarterTurn): { width: number; height: number } {
	return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

export const nextTurn = (rotate: QuarterTurn): QuarterTurn => (((rotate + 90) % 360) as QuarterTurn);

/** How much a W×H picture turned by `deg` shrinks so an upright W×H rectangle fits in it (1 when straight). */
export function straightenScale(width: number, height: number, deg: number): number {
	const t = (Math.abs(deg) * Math.PI) / 180;
	if (!t || width <= 0 || height <= 0) return 1;
	const c = Math.cos(t);
	const s = Math.sin(t);
	return Math.min(width / (width * c + height * s), height / (width * s + height * c));
}

/** The size of the canvas a W×H picture turned by `deg` needs. */
export function rotatedCanvas(width: number, height: number, deg: number): { width: number; height: number } {
	const t = (Math.abs(deg) * Math.PI) / 180;
	const c = Math.cos(t);
	const s = Math.sin(t);
	return { width: width * c + height * s, height: width * s + height * c };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Keeps a rectangle inside the frame and at least `MIN_SIDE` on each side. */
export function clampRect(r: CropRect): CropRect {
	const w = clamp(r.w, MIN_SIDE, 1);
	const h = clamp(r.h, MIN_SIDE, 1);
	return { x: clamp(r.x, 0, 1 - w), y: clamp(r.y, 0, 1 - h), w, h };
}

/**
 * The largest rectangle of `ratio` (width over height, in pixels) inside `r`, centred on it. `frame` is the frame's
 * size in pixels, so fractions of a wide frame are not taken for square.
 */
export function fitAspect(r: CropRect, ratio: number | null, frame: { width: number; height: number }): CropRect {
	if (!ratio || frame.width <= 0 || frame.height <= 0) return r;
	let pw = r.w * frame.width;
	let ph = r.h * frame.height;
	if (pw / ph > ratio) pw = ph * ratio;
	else ph = pw / ratio;
	const w = pw / frame.width;
	const h = ph / frame.height;
	return clampRect({ x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h });
}

/**
 * A handle dragged by `dx`/`dy` (fractions of the frame): a corner moves its two sides (and, with a `ratio`, the
 * height follows the width); `move` slides the rectangle. The result stays in the frame.
 */
export function dragCrop(r: CropRect, handle: CropHandle, dx: number, dy: number, ratio: number | null, frame: { width: number; height: number }): CropRect {
	if (handle === "move") return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
	const west = handle === "nw" || handle === "sw";
	const north = handle === "nw" || handle === "ne";
	// The corner that stays put.
	const ax = west ? r.x + r.w : r.x;
	const ay = north ? r.y + r.h : r.y;
	let w = clamp(r.w + (west ? -dx : dx), MIN_SIDE, west ? ax : 1 - ax);
	let h = clamp(r.h + (north ? -dy : dy), MIN_SIDE, north ? ay : 1 - ay);
	if (ratio && frame.width > 0 && frame.height > 0) {
		const k = ratio * (frame.height / frame.width); // w over h in fractions
		h = w / k;
		const room = north ? ay : 1 - ay;
		if (h > room) {
			h = room;
			w = h * k;
		}
		if (h < MIN_SIDE) {
			h = MIN_SIDE;
			w = h * k;
		}
	}
	return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-4;
export const isFull = (r: CropRect) => same(r.x, 0) && same(r.y, 0) && same(r.w, 1) && same(r.h, 1);

/** The edit to send, or null when nothing changed. Fractions are rounded to four places. */
export function editOf(state: { crop: CropRect; rotate: QuarterTurn; straighten: number }, saveAs: "copy" | "replace"): PhotoEdit | null {
	const straighten = Math.round(clamp(state.straighten, -STRAIGHTEN_MAX, STRAIGHTEN_MAX) * 10) / 10;
	if (isFull(state.crop) && state.rotate === 0 && straighten === 0) return null;
	const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
	const c = clampRect(state.crop);
	return { crop: isFull(c) ? null : { x: r4(c.x), y: r4(c.y), w: r4(c.w), h: r4(c.h) }, rotate: state.rotate, straighten, save_as: saveAs };
}

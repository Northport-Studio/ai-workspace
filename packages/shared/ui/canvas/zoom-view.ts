/** The most a picture is zoomed past its fitted size. */
export const ZOOM_MAX = 8;

/**
 * Where the picture sits in its frame. `scale` 1 is the fitted size, where the picture's shorter side fills the frame
 * (a tall screen fills its width, a wide one its height); `x` and `y` are its top left corner, in frame pixels.
 */
export interface ZoomView {
	scale: number;
	x: number;
	y: number;
}

/** Where the picture is drawn in its frame now, in frame pixels: its top left corner (`x`, `y`) and its size at the current zoom (`w` by `h`); the frame's own size (`fw` by `fh`). */
export interface ZoomPlace {
	x: number;
	y: number;
	w: number;
	h: number;
	fw: number;
	fh: number;
	scale: number;
}

/** The frame (`w` by `h`) and the picture's own size (`pw` by `ph`), all in pixels. */
export interface ZoomBox {
	w: number;
	h: number;
	pw: number;
	ph: number;
	/** Canvas mode: the whole picture fits (a very tall one fits its width), it zooms far out and moves anywhere in the frame. */
	free?: boolean;
}

/** In canvas mode: the gap kept round a fitted picture, how far zoomed out, how much of the picture stays in the frame, and the proportion past which a picture is "extreme". */
export const FREE_PAD = 16;
export const FREE_MIN = 0.1;
export const FREE_KEEP = 64;
export const EXTREME = 2.2;

const ready = (box: ZoomBox) => box.w > 0 && box.h > 0 && box.pw > 0 && box.ph > 0;

/** The size, in frame pixels, of the picture at `scale` 1: it covers the frame, its longer side overflowing. */
export function fittedSize(box: ZoomBox): { w: number; h: number } {
	if (!ready(box)) return { w: box.w, h: box.h };
	if (box.free) {
		const aw = Math.max(1, box.w - FREE_PAD * 2);
		const ah = Math.max(1, box.h - FREE_PAD * 2);
		// A very tall picture fits its width and is moved down; anything else shows whole.
		const base = box.ph / box.pw > EXTREME ? aw / box.pw : Math.min(aw / box.pw, ah / box.ph);
		return { w: box.pw * base, h: box.ph * base };
	}
	const base = Math.max(box.w / box.pw, box.h / box.ph);
	return { w: box.pw * base, h: box.ph * base };
}

/** The most a picture is zoomed: further in canvas mode, where the fitted size can be small. */
export const zoomMax = (box: ZoomBox): number => (box.free ? 24 : ZOOM_MAX);

/** The smallest scale: the whole picture in the frame. */
export function minScale(box: ZoomBox): number {
	if (!ready(box)) return 1;
	if (box.free) return FREE_MIN;
	const { w, h } = fittedSize(box);
	return Math.min(1, box.w / w, box.h / h);
}

/** Along one axis: an overflowing picture never leaves a gap at an edge, a smaller one is centred. */
function place(at: number, frame: number, size: number, free?: boolean): number {
	if (free) {
		const keep = Math.min(FREE_KEEP, size, frame);
		return Math.min(frame - keep, Math.max(keep - size, at));
	}
	return size <= frame ? (frame - size) / 2 : Math.min(0, Math.max(frame - size, at));
}

/** Keeps the scale within its bounds and the picture over its frame. */
export function clampView(view: ZoomView, box: ZoomBox): ZoomView {
	const scale = Math.min(zoomMax(box), Math.max(minScale(box), view.scale));
	const size = fittedSize(box);
	return { scale, x: place(view.x, box.w, size.w * scale, box.free), y: place(view.y, box.h, size.h * scale, box.free) };
}

/** The view a picture opens with: fitted on its shorter side and centred. */
export function fittedView(box: ZoomBox): ZoomView {
	const size = fittedSize(box);
	const tall = box.free && box.pw > 0 && box.ph / box.pw > EXTREME && size.h > box.h;
	return clampView({ scale: 1, x: (box.w - size.w) / 2, y: tall ? FREE_PAD : (box.h - size.h) / 2 }, box);
}

/** Zooms to `scale` so that the point (`px`, `py`) of the frame stays where it is. */
export function zoomAt(view: ZoomView, scale: number, px: number, py: number, box: ZoomBox): ZoomView {
	const next = Math.min(zoomMax(box), Math.max(minScale(box), scale));
	const ratio = next / view.scale;
	return clampView({ scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, box);
}

/** Whether the picture overflows its frame, and so can be moved, along each axis. */
export function movable(view: ZoomView, box: ZoomBox): { x: boolean; y: boolean } {
	if (box.free) return { x: true, y: true };
	const size = fittedSize(box);
	return { x: size.w * view.scale > box.w + 0.5, y: size.h * view.scale > box.h + 0.5 };
}

/** Whether the view is the one the picture opens with. */
export function isFitted(view: ZoomView, box: ZoomBox): boolean {
	const fit = fittedView(box);
	return Math.abs(view.scale - fit.scale) < 0.001 && Math.abs(view.x - fit.x) < 0.5 && Math.abs(view.y - fit.y) < 0.5;
}

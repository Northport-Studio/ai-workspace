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
}

const ready = (box: ZoomBox) => box.w > 0 && box.h > 0 && box.pw > 0 && box.ph > 0;

/** The size, in frame pixels, of the picture at `scale` 1: it covers the frame, its longer side overflowing. */
export function fittedSize(box: ZoomBox): { w: number; h: number } {
	if (!ready(box)) return { w: box.w, h: box.h };
	const base = Math.max(box.w / box.pw, box.h / box.ph);
	return { w: box.pw * base, h: box.ph * base };
}

/** The smallest scale: the whole picture in the frame. */
export function minScale(box: ZoomBox): number {
	if (!ready(box)) return 1;
	const { w, h } = fittedSize(box);
	return Math.min(1, box.w / w, box.h / h);
}

/** Along one axis: an overflowing picture never leaves a gap at an edge, a smaller one is centred. */
function place(at: number, frame: number, size: number): number {
	return size <= frame ? (frame - size) / 2 : Math.min(0, Math.max(frame - size, at));
}

/** Keeps the scale within its bounds and the picture over its frame. */
export function clampView(view: ZoomView, box: ZoomBox): ZoomView {
	const scale = Math.min(ZOOM_MAX, Math.max(minScale(box), view.scale));
	const size = fittedSize(box);
	return { scale, x: place(view.x, box.w, size.w * scale), y: place(view.y, box.h, size.h * scale) };
}

/** The view a picture opens with: fitted on its shorter side and centred. */
export function fittedView(box: ZoomBox): ZoomView {
	const size = fittedSize(box);
	return clampView({ scale: 1, x: (box.w - size.w) / 2, y: (box.h - size.h) / 2 }, box);
}

/** Zooms to `scale` so that the point (`px`, `py`) of the frame stays where it is. */
export function zoomAt(view: ZoomView, scale: number, px: number, py: number, box: ZoomBox): ZoomView {
	const next = Math.min(ZOOM_MAX, Math.max(minScale(box), scale));
	const ratio = next / view.scale;
	return clampView({ scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, box);
}

/** Whether the picture overflows its frame, and so can be moved, along each axis. */
export function movable(view: ZoomView, box: ZoomBox): { x: boolean; y: boolean } {
	const size = fittedSize(box);
	return { x: size.w * view.scale > box.w + 0.5, y: size.h * view.scale > box.h + 0.5 };
}

/** Whether the view is the one the picture opens with. */
export function isFitted(view: ZoomView, box: ZoomBox): boolean {
	const fit = fittedView(box);
	return Math.abs(view.scale - fit.scale) < 0.001 && Math.abs(view.x - fit.x) < 0.5 && Math.abs(view.y - fit.y) < 0.5;
}

/**
 * Where a prototype's screen sits on its stage: fitted when it opens, zoomed at a point, moved anywhere. The sums are
 * the shared `zoom-view.ts` (canvas mode: the picture may be moved past the frame's edges, a corner of it always stays
 * in reach); this keeps the view, and the zoom as a share of the picture's own size (100% is one pixel for one).
 */
import { clampView, fittedSize, fittedView, zoomAt, type ZoomBox, type ZoomView } from "@yard/shared/ui/canvas/zoom-view.ts";

/** One press of + or −. */
export const ZOOM_STEP = 1.25;
/** Room kept between a place that is brought into view and the stage's edge. */
const REVEAL_PAD = 48;

/** A place on the picture, as fractions of it: a point, or the area from that corner. */
export interface StageArea {
	x: number;
	y: number;
	w?: number;
	h?: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Four decimals keep a place on a 10 000 px page. */
const fraction = (v: number) => Math.round(clamp(v) * 10_000) / 10_000;

export class StageView {
	/** The stage (`w` by `h`) and the picture's own size (`pw` by `ph`), in pixels. */
	box = $state.raw<ZoomBox>({ w: 0, h: 0, pw: 0, ph: 0, free: true });
	view = $state.raw<ZoomView>({ scale: 1, x: 0, y: 0 });
	/** Zoomed or moved since it was fitted: a stage that changes size then keeps the place instead of fitting again. */
	#touched = false;

	/** Where the picture is drawn, in the stage's pixels. */
	readonly place = $derived.by(() => {
		const size = fittedSize(this.box);
		return { x: this.view.x, y: this.view.y, w: size.w * this.view.scale, h: size.h * this.view.scale };
	});
	/** Stage pixels for one picture pixel: 1 is the picture's own size. */
	readonly zoom = $derived(this.box.pw > 0 ? this.place.w / this.box.pw : 1);
	readonly percent = $derived(Math.round(this.zoom * 100));

	setFrame(w: number, h: number): void {
		const was = this.box;
		if (was.w === w && was.h === h) return;
		const zoom = this.zoom;
		this.box = { ...was, w, h };
		if (!this.#touched || !was.w || !was.h) return this.fit();
		// The same zoom, round the same middle.
		const next = this.#scaleOf(zoom);
		this.view = clampView({ scale: next, x: this.view.x + (w - was.w) / 2, y: this.view.y + (h - was.h) / 2 }, this.box);
	}

	/** Another picture: fitted, or (`keep`, the same screen in another round at the same size) where the last one was. */
	setPicture(pw: number, ph: number, keep = false): void {
		const same = this.box.pw === pw && this.box.ph === ph;
		this.box = { ...this.box, pw, ph };
		if (!(keep && same)) this.fit();
	}

	/** The whole picture (a very tall page: its width, from its top), never larger than its own size. */
	fit(): void {
		this.#touched = false;
		const view = fittedView(this.box);
		const size = fittedSize(this.box);
		this.view = size.w > this.box.pw && this.box.pw > 0 ? zoomAt(view, this.box.pw / size.w, this.box.w / 2, this.box.h / 2, this.box) : view;
	}

	/** To `zoom` (1: the picture's own size), the point (`px`, `py`) of the stage staying where it is; its middle by default. */
	zoomTo(zoom: number, px = this.box.w / 2, py = this.box.h / 2): void {
		this.#touched = true;
		this.view = zoomAt(this.view, this.#scaleOf(zoom), px, py, this.box);
	}

	zoomBy(factor: number, px?: number, py?: number): void {
		this.zoomTo(this.zoom * factor, px, py);
	}

	panBy(dx: number, dy: number): void {
		this.#touched = true;
		this.view = clampView({ ...this.view, x: this.view.x + dx, y: this.view.y + dy }, this.box);
	}

	/** A double click: to the picture's own size at the point (twice that when it is shown so already), or back to fitted. */
	toggle(px: number, py: number): void {
		if (this.#touched) return this.fit();
		this.zoomTo(this.zoom > 0.95 ? 2 : 1, px, py);
	}

	/** Moves as little as needed for a place of the picture to be on the stage. */
	reveal(area: StageArea): void {
		const { x, y, w, h } = this.place;
		const into = (from: number, to: number, size: number) => {
			if (to - from > size - 2 * REVEAL_PAD || from < REVEAL_PAD) return REVEAL_PAD - from;
			return to > size - REVEAL_PAD ? size - REVEAL_PAD - to : 0;
		};
		const dx = into(x + area.x * w, x + (area.x + (area.w ?? 0)) * w, this.box.w);
		const dy = into(y + area.y * h, y + (area.y + (area.h ?? 0)) * h, this.box.h);
		const inside = (from: number, to: number, size: number) => from >= 0 && to <= size;
		const seen = inside(x + area.x * w, x + (area.x + (area.w ?? 0)) * w, this.box.w) && inside(y + area.y * h, y + (area.y + (area.h ?? 0)) * h, this.box.h);
		if (!seen && (dx || dy)) this.panBy(dx, dy);
	}

	/**
	 * What was pressed at (`x0`, `y0`) and let go at (`x1`, `y1`) of the stage marks on the picture: the area between
	 * them, cut to the picture, or the point for a press that did not move. Null when it is beside the picture.
	 */
	areaOf(x0: number, y0: number, x1: number, y1: number, dragged: boolean): StageArea | null {
		const { x, y, w, h } = this.place;
		if (w <= 0 || h <= 0) return null;
		const [l, r] = [(Math.min(x0, x1) - x) / w, (Math.max(x0, x1) - x) / w];
		const [t, b] = [(Math.min(y0, y1) - y) / h, (Math.max(y0, y1) - y) / h];
		if (r < 0 || l > 1 || b < 0 || t > 1) return null;
		if (!dragged) return { x: fraction(l), y: fraction(t) };
		const at = { x: fraction(l), y: fraction(t) };
		const size = { w: fraction(clamp(r) - at.x), h: fraction(clamp(b) - at.y) };
		return size.w > 0 && size.h > 0 ? { ...at, ...size } : at;
	}

	#scaleOf(zoom: number): number {
		const size = fittedSize(this.box);
		return size.w > 0 && this.box.pw > 0 ? (zoom * this.box.pw) / size.w : 1;
	}
}

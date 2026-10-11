/**
 * The pan and zoom of a small, read-only view of a board (a project's "Add from workspace"): fitted to the blocks once
 * it has a size, dragged to pan, the wheel or the buttons to zoom.
 */
import { clampZoom, zoomAbout, type Rect, type Viewport } from "#lib/canvas/geometry.ts";

const FIT_PAD = 24;
/** Pointer travel before a press is a pan rather than a click. */
const DRAG_THRESHOLD = 4;

export class MiniBoard {
	viewport = $state<Viewport>({ x: 0, y: 0, zoom: 1 });
	size = $state({ w: 0, h: 0 });
	/** A pan is under way: the click that ends it picks nothing. */
	panned = $state(false);

	#fitted = false;
	#press: { id: number; x: number; y: number; origin: Viewport } | null = null;

	/** Fits the blocks once, when the view first has a size and something to show. */
	settle(rects: Rect[]): void {
		if (this.#fitted || this.size.w === 0 || rects.length === 0) return;
		this.#fitted = true;
		this.fit(rects);
	}

	/** Another board is shown: it is fitted anew once its blocks are there. */
	refit(): void {
		this.#fitted = false;
	}

	/** Every block in view, never past 100%. */
	fit(rects: Rect[]): void {
		const { w, h } = this.size;
		if (rects.length === 0 || w === 0 || h === 0) return;
		const x0 = Math.min(...rects.map((r) => r.x));
		const y0 = Math.min(...rects.map((r) => r.y));
		const x1 = Math.max(...rects.map((r) => r.x + r.w));
		const y1 = Math.max(...rects.map((r) => r.y + r.h));
		const zoom = clampZoom(Math.min(1, (w - FIT_PAD * 2) / Math.max(1, x1 - x0), (h - FIT_PAD * 2) / Math.max(1, y1 - y0)));
		this.viewport = { zoom, x: (w - (x1 - x0) * zoom) / 2 - x0 * zoom, y: (h - (y1 - y0) * zoom) / 2 - y0 * zoom };
	}

	zoomBy(factor: number): void {
		this.viewport = zoomAbout(this.viewport, clampZoom(this.viewport.zoom * factor), { x: this.size.w / 2, y: this.size.h / 2 });
	}

	readonly wheel = (event: WheelEvent): void => {
		event.preventDefault();
		const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const at = { x: event.clientX - area.left, y: event.clientY - area.top };
		if (event.ctrlKey || event.metaKey) this.viewport = zoomAbout(this.viewport, clampZoom(this.viewport.zoom * Math.exp(-event.deltaY / 300)), at);
		else this.viewport = { ...this.viewport, x: this.viewport.x - event.deltaX, y: this.viewport.y - event.deltaY };
	};

	readonly down = (event: PointerEvent): void => {
		if (event.button !== 0) return;
		this.#press = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: this.viewport };
		this.panned = false;
	};

	readonly move = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || press.id !== event.pointerId) return;
		const dx = event.clientX - press.x;
		const dy = event.clientY - press.y;
		if (!this.panned && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
		this.panned = true;
		this.viewport = { ...press.origin, x: press.origin.x + dx, y: press.origin.y + dy };
	};

	readonly up = (): void => {
		this.#press = null;
	};
}

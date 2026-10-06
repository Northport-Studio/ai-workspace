/**
 * A group's window: the group as a canvas of its own, full size and editable. Its blocks sit at their places in the
 * group's space (`CanvasState.groupLayout`); they move by dragging, leave the group when dragged out of the window
 * (the take-out question of the canvas follows), and blocks dragged in from the canvas join it (`CanvasState.groupDrop`).
 */
import type { GroupRect } from "@yard/shared/canvas";
import type { CanvasState } from "./canvas.svelte.ts";
import { clampZoom, contains, toCanvas, toScreen, zoomAbout, ZOOM_STEPS, type Point, type Rect, type Viewport } from "./geometry.ts";

/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
/** A press here belongs to what is under it and never moves the block. */
const NO_DRAG = "[data-nodrag], input, textarea, select, [contenteditable='true'], [contenteditable='']";
/** Room around the blocks when the window fits them, in screen px. */
const FIT_PAD = 32;

type Press =
	| { kind: "block"; pointerId: number; id: string; start: Point; moved: boolean; out: boolean }
	| { kind: "pan"; pointerId: number; start: Point; origin: Viewport; moved: boolean };

export class GroupView {
	viewport = $state<Viewport>({ x: 0, y: 0, zoom: 1 });
	/** The block being moved inside the window, and by how much (group px). */
	drag = $state<{ id: string; dx: number; dy: number } | null>(null);
	size = $state({ w: 0, h: 0 });

	#press: Press | null = null;
	#groupId: string | null = null;
	#fitted = false;
	#area: HTMLElement | null = null;
	/** The canvas's pannable area, to turn page positions into canvas ones. */
	#surface: () => HTMLElement | null = () => null;

	constructor(readonly canvas: CanvasState) {}

	/** The window shows this group now. Another group than before is fitted again. */
	show(groupId: string, area: HTMLElement, surface: () => HTMLElement | null): void {
		if (this.#groupId !== groupId) {
			this.#groupId = groupId;
			this.#fitted = false;
			this.drag = null;
		}
		this.#area = area;
		this.#surface = surface;
	}

	get groupId(): string | null {
		return this.#groupId;
	}

	/** Where a block is drawn in the window, the move in progress included. */
	rectOf(id: string, base: GroupRect): Rect {
		const drag = this.drag?.id === id ? this.drag : null;
		return { x: base.x + (drag?.dx ?? 0), y: base.y + (drag?.dy ?? 0), w: base.w, h: base.h };
	}

	/** Fits the window to the blocks once, when it first has a size and something to show. */
	settle(layout: Map<string, GroupRect>): void {
		if (this.#fitted || this.size.w === 0 || this.size.h === 0) return;
		this.#fitted = true;
		this.fit(layout);
	}

	/** Shows every block, never zoomed in past 100%. */
	fit(layout: Map<string, GroupRect>): void {
		const rects = [...layout.values()];
		const { w, h } = this.size;
		if (rects.length === 0 || w === 0 || h === 0) {
			this.viewport = { x: FIT_PAD, y: FIT_PAD, zoom: 1 };
			return;
		}
		const x0 = Math.min(...rects.map((r) => r.x));
		const y0 = Math.min(...rects.map((r) => r.y));
		const x1 = Math.max(...rects.map((r) => r.x + r.w));
		const y1 = Math.max(...rects.map((r) => r.y + r.h));
		const zoom = clampZoom(Math.min(1, (w - FIT_PAD * 2) / (x1 - x0), (h - FIT_PAD * 2) / (y1 - y0)));
		this.viewport = { zoom, x: (w - (x1 - x0) * zoom) / 2 - x0 * zoom, y: (h - (y1 - y0) * zoom) / 2 - y0 * zoom };
	}

	zoomIn(): void {
		const next = ZOOM_STEPS.find((step) => step > this.viewport.zoom + 0.001) ?? this.viewport.zoom;
		this.viewport = zoomAbout(this.viewport, next, { x: this.size.w / 2, y: this.size.h / 2 });
	}

	zoomOut(): void {
		const next = [...ZOOM_STEPS].reverse().find((step) => step < this.viewport.zoom - 0.001) ?? this.viewport.zoom;
		this.viewport = zoomAbout(this.viewport, next, { x: this.size.w / 2, y: this.size.h / 2 });
	}

	/** A page position inside the window's canvas area, or null outside it. */
	#local(client: Point): Point | null {
		const box = this.#area?.getBoundingClientRect();
		if (!box) return null;
		const point = { x: client.x - box.left, y: client.y - box.top };
		return contains({ x: 0, y: 0, w: box.width, h: box.height }, point) ? point : null;
	}

	/** A page position as a point on the canvas outside the window. */
	#outer(client: Point): Point | null {
		const box = this.#surface()?.getBoundingClientRect();
		return box ? this.canvas.toCanvas({ x: client.x - box.left, y: client.y - box.top }) : null;
	}

	/**
	 * For blocks dragged on the canvas: whether `pointer` (canvas px) lies over this window, and where that is in the
	 * group's space. Their top-left corner goes a little up and left of the pointer, as a block held by its label row.
	 */
	hit = (pointer: Point): Point | null => {
		const box = this.#surface()?.getBoundingClientRect();
		if (!box) return null;
		const screen = toScreen(this.canvas.viewport, pointer);
		const local = this.#local({ x: screen.x + box.left, y: screen.y + box.top });
		if (!local) return null;
		const at = toCanvas(this.viewport, local);
		return { x: Math.round(at.x - 24), y: Math.round(at.y - 16) };
	};

	// ── Pointer ────────────────────────────────────────────────────────────

	down = (event: PointerEvent): void => {
		if (event.button !== 0 || this.#press || !this.#area) return;
		const target = event.target instanceof Element ? event.target : null;
		if (!target || !this.#area.contains(target)) return;
		// The window's own canvas: the canvas behind it (whose root holds the window on a narrow screen) must not act on it too.
		event.stopPropagation();
		const start = { x: event.clientX, y: event.clientY };
		const frame = target.closest<HTMLElement>("[data-bid]");
		if (frame && this.#area.contains(frame)) {
			const field = target.closest(NO_DRAG);
			if (field && frame.contains(field)) return;
			const id = frame.dataset.bid!;
			this.#press = { kind: "block", pointerId: event.pointerId, id, start, moved: false, out: false };
			if (!target.closest("button, a[href], [role='button']")) event.preventDefault();
		} else {
			this.#press = { kind: "pan", pointerId: event.pointerId, start, origin: this.viewport, moved: false };
		}
		window.addEventListener("pointermove", this.#move);
		window.addEventListener("pointerup", this.#up);
		window.addEventListener("pointercancel", this.#cancel);
	};

	#move = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || event.pointerId !== press.pointerId) return;
		const dx = event.clientX - press.start.x;
		const dy = event.clientY - press.start.y;
		if (!press.moved) {
			if (Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
			if (press.kind === "block" && this.canvas.readOnly) {
				this.canvas.refused();
				return this.#end();
			}
			press.moved = true;
		}
		if (press.kind === "pan") {
			this.viewport = { ...press.origin, x: press.origin.x + dx, y: press.origin.y + dy };
			return;
		}
		const client = { x: event.clientX, y: event.clientY };
		const out = !this.#local(client);
		if (out && !press.out) {
			// Out of the window: it is being taken out of the group, onto the canvas or into another group.
			if (!this.canvas.beginExtract(press.id)) return this.#end();
			press.out = true;
		} else if (!out && press.out) {
			this.canvas.endExtract(false);
			press.out = false;
		}
		if (press.out) {
			const at = this.#outer(client);
			if (at) this.canvas.extractTo(at);
			this.drag = null;
		} else {
			const zoom = this.viewport.zoom;
			this.drag = { id: press.id, dx: dx / zoom, dy: dy / zoom };
		}
	};

	#up = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || event.pointerId !== press.pointerId) return;
		if (press.kind === "block") {
			if (!press.moved) {
				// A click picks the block: the side of the window shows it.
				this.canvas.expandedChildId = press.id;
			} else if (press.out) {
				const at = this.#outer({ x: event.clientX, y: event.clientY });
				if (at) this.canvas.extractTo(at);
				// Asks first, as a block pulled out of a group on the canvas does.
				this.canvas.endExtract(true);
				swallowClick();
			} else {
				const drag = this.drag;
				const base = this.#groupId ? this.canvas.groupLayout(this.#groupId).get(press.id) : undefined;
				if (drag && base && this.#groupId && (drag.dx !== 0 || drag.dy !== 0)) this.canvas.moveInGroup(this.#groupId, press.id, Math.round(base.x + drag.dx), Math.round(base.y + drag.dy));
				swallowClick();
			}
		}
		this.#end();
	};

	#cancel = (): void => {
		if (this.#press?.kind === "block" && this.#press.out) this.canvas.endExtract(false);
		this.#end();
	};

	#end(): void {
		this.#press = null;
		this.drag = null;
		window.removeEventListener("pointermove", this.#move);
		window.removeEventListener("pointerup", this.#up);
		window.removeEventListener("pointercancel", this.#cancel);
	}

	/** The wheel pans the window's canvas; with Ctrl or Cmd (a trackpad pinch too) it zooms. */
	wheel = (event: WheelEvent): void => {
		const box = this.#area?.getBoundingClientRect();
		if (!box) return;
		event.preventDefault();
		event.stopPropagation();
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.size.h : 1;
		if (event.ctrlKey || event.metaKey) {
			const about = { x: event.clientX - box.left, y: event.clientY - box.top };
			this.viewport = zoomAbout(this.viewport, this.viewport.zoom * Math.exp(-event.deltaY * unit * 0.01), about);
		} else {
			this.viewport = { ...this.viewport, x: this.viewport.x - event.deltaX * unit, y: this.viewport.y - event.deltaY * unit };
		}
	};

	dispose(): void {
		if (this.#press?.kind === "block" && this.#press.out) this.canvas.endExtract(false);
		this.#end();
	}
}

/** A drag that began on a button must not also press it. */
function swallowClick(): void {
	const stop = (click: MouseEvent) => {
		click.stopPropagation();
		click.preventDefault();
	};
	window.addEventListener("click", stop, { capture: true, once: true });
	setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

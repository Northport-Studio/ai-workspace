/**
 * Dragging a file row out of the sidebar onto the canvas, with pointer
 * events: press, move past a few pixels (on touch: hold first, so a swipe
 * still scrolls the list), a chip follows the pointer, the canvas under it
 * lights up, and letting go there puts the file on the canvas at that point
 * through the canvas's own file-drop hook (`host.dropFile`). HTML5 drag and
 * drop is not used: Firefox and Safari do not start one from a `<button>`,
 * and touch never does. A press that does not move stays a click (it opens
 * the file); Escape cancels a drag.
 */
import { mount, unmount } from "svelte";
import { FileDragGhost } from "@yard/shared/ui";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { FileRef } from "./drag.ts";

/** How far the pointer moves before a press becomes a drag (px). */
const THRESHOLD = 5;
/** How long a finger rests on a row before it picks the row up (ms). */
const TOUCH_HOLD_MS = 320;

export interface RowDragTarget {
	/** The canvas the tree sits beside: a project's slug, or null for the workspace's. */
	canvas: string | null;
	/** The canvas of that key when it is open in this tab. */
	live: () => CanvasState | null;
	/** The drag began: a sidebar that lies over the canvas gets out of the way. */
	onbegin?: () => void;
	/** The file was dropped on the canvas. */
	ondropped?: () => void;
	/** Why the canvas cannot take it, said on the chip over a read-only canvas. */
	blockedReason?: () => string | null;
}

export interface RowGhost {
	x: number;
	y: number;
	name: string;
	/** Over the canvas. */
	over: boolean;
	/** The canvas under the pointer cannot take it (read-only). */
	blocked: boolean;
}

interface Press {
	pointerId: number;
	touch: boolean;
	startX: number;
	startY: number;
	x: number;
	y: number;
	ref: FileRef;
	name: string;
	target: RowDragTarget;
	/** Touch only: the finger has rested long enough. */
	held: boolean;
	timer: ReturnType<typeof setTimeout> | null;
	dragging: boolean;
}

class RowDrag {
	/** The chip under the pointer while a row is being dragged. */
	ghost = $state.raw<RowGhost | null>(null);
	/**
	 * What the chip shows. It is mounted on the page itself, not inside the tree: on a phone the sidebar closes
	 * when the drag begins, and the chip has to stay.
	 */
	readonly #chip = $state({ x: 0, y: 0, name: "", over: false, hint: "", tone: "default" as "default" | "blocked" });
	#mounted: ReturnType<typeof mount> | null = null;

	#press: Press | null = null;
	/** The canvas lit up as the drop target. */
	#lit: CanvasState | null = null;

	/** A row was pressed. Call from the row's `pointerdown`. */
	press(event: PointerEvent, ref: FileRef, target: RowDragTarget): void {
		if (this.#press || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
		const touch = event.pointerType === "touch";
		const press: Press = {
			pointerId: event.pointerId,
			touch,
			startX: event.clientX,
			startY: event.clientY,
			x: event.clientX,
			y: event.clientY,
			ref,
			name: ref.path.split("/").pop() || ref.path,
			target,
			held: !touch,
			timer: null,
			dragging: false,
		};
		this.#press = press;
		if (touch) {
			press.timer = setTimeout(() => {
				press.timer = null;
				if (this.#press !== press) return;
				press.held = true;
				// Picked up where the finger rests: a drag from here on, not a scroll.
				this.#begin(press);
			}, TOUCH_HOLD_MS);
		}
		window.addEventListener("pointermove", this.#onMove, true);
		window.addEventListener("pointerup", this.#onUp, true);
		window.addEventListener("pointercancel", this.#onCancel, true);
		window.addEventListener("keydown", this.#onKey, true);
		window.addEventListener("selectstart", this.#onSelect, true);
		window.addEventListener("dragstart", this.#onSelect, true);
		window.addEventListener("contextmenu", this.#onContextMenu, true);
		window.addEventListener("touchmove", this.#onTouchMove, { capture: true, passive: false });
		window.addEventListener("blur", this.#onCancel);
	}

	#begin(press: Press): void {
		if (press.dragging) return;
		press.dragging = true;
		document.documentElement.dataset.fileRowDrag = "";
		// The text under a mouse that is held down would otherwise be selected as it moves.
		window.getSelection()?.removeAllRanges();
		press.target.onbegin?.();
		this.#update(press);
	}

	readonly #onMove = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || event.pointerId !== press.pointerId) return;
		press.x = event.clientX;
		press.y = event.clientY;
		const far = Math.hypot(press.x - press.startX, press.y - press.startY) > THRESHOLD;
		if (!press.dragging) {
			if (!far) return;
			// A finger that moves before it has rested is scrolling the list.
			if (!press.held) return this.#end();
			this.#begin(press);
		}
		event.preventDefault();
		this.#update(press);
	};

	/** Moves the chip and lights up the canvas under the pointer. */
	#update(press: Press): void {
		const canvas = this.#canvasAt(press);
		const live = canvas ? press.target.live() : null;
		if (this.#lit && this.#lit !== live) this.#lit.filesOver = false;
		this.#lit = live;
		if (live) live.filesOver = !live.readOnly;
		const blocked = !!live && live.readOnly;
		this.ghost = { x: press.x, y: press.y, name: press.name, over: !!live, blocked };
		Object.assign(this.#chip, {
			x: press.x,
			y: press.y,
			name: press.name,
			over: !!live,
			tone: blocked ? "blocked" : "default",
			hint: blocked ? (press.target.blockedReason?.() ?? "The canvas is read-only") : live ? "Release to add it to the canvas" : "Drop it on the canvas",
		});
		this.#mounted ??= mount(FileDragGhost, { target: document.body, props: this.#chip });
	}

	/** The canvas surface under the pointer, if it is the one the tree belongs beside. */
	#canvasAt(press: Press): HTMLElement | null {
		const hit = document.elementFromPoint(press.x, press.y);
		const canvas = hit?.closest<HTMLElement>("[data-canvas]") ?? null;
		if (!canvas || !press.target.live()) return null;
		return canvas;
	}

	readonly #onUp = (event: PointerEvent): void => {
		const press = this.#press;
		if (!press || event.pointerId !== press.pointerId) return;
		if (!press.dragging) return this.#end();
		event.preventDefault();
		press.x = event.clientX;
		press.y = event.clientY;
		const element = this.#canvasAt(press);
		const live = element ? press.target.live() : null;
		// The press that ended a drag is not also a click on the row.
		swallowClick();
		this.#end();
		if (!element || !live) return;
		if (live.readOnly) return live.refused();
		const surface = element.querySelector<HTMLElement>("[data-canvas-surface]") ?? element;
		const box = surface.getBoundingClientRect();
		const at = live.toCanvas({ x: press.x - box.left, y: press.y - box.top });
		const drop = live.host.dropFile;
		if (!drop) return;
		drop(JSON.stringify(press.ref), at);
		press.target.ondropped?.();
	};

	readonly #onCancel = (): void => {
		if (this.#press?.dragging) swallowClick();
		this.#end();
	};

	readonly #onKey = (event: KeyboardEvent): void => {
		if (event.key !== "Escape" || !this.#press) return;
		if (this.#press.dragging) {
			event.preventDefault();
			event.stopPropagation();
		}
		this.#end();
	};

	readonly #onSelect = (event: Event): void => {
		if (this.#press?.held) event.preventDefault();
	};

	/** A long press on a phone opens the context menu; once the row is picked up, it does not. */
	readonly #onContextMenu = (event: Event): void => {
		if (this.#press?.touch && this.#press.held) {
			event.preventDefault();
			event.stopPropagation();
		}
	};

	/** While a finger drags a row, the page under it does not scroll. */
	readonly #onTouchMove = (event: TouchEvent): void => {
		if (this.#press?.touch && this.#press.held) event.preventDefault();
	};

	#end(): void {
		const press = this.#press;
		if (press?.timer) clearTimeout(press.timer);
		this.#press = null;
		if (this.#lit) this.#lit.filesOver = false;
		this.#lit = null;
		this.ghost = null;
		if (this.#mounted) void unmount(this.#mounted);
		this.#mounted = null;
		delete document.documentElement.dataset.fileRowDrag;
		window.removeEventListener("pointermove", this.#onMove, true);
		window.removeEventListener("pointerup", this.#onUp, true);
		window.removeEventListener("pointercancel", this.#onCancel, true);
		window.removeEventListener("keydown", this.#onKey, true);
		window.removeEventListener("selectstart", this.#onSelect, true);
		window.removeEventListener("dragstart", this.#onSelect, true);
		window.removeEventListener("contextmenu", this.#onContextMenu, true);
		window.removeEventListener("touchmove", this.#onTouchMove, true);
		window.removeEventListener("blur", this.#onCancel);
	}
}

/** Stops the click that follows the end of a drag (the browser sends it to the row the press began on). */
function swallowClick(): void {
	const stop = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		window.removeEventListener("click", stop, true);
	};
	window.addEventListener("click", stop, true);
	setTimeout(() => window.removeEventListener("click", stop, true), 120);
}

export const rowDrag = new RowDrag();

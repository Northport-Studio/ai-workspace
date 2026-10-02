/**
 * Pointer, wheel, keyboard, paste and file-drop handling for a canvas.
 * `canvasGestures` is a Svelte action for the canvas root; the element
 * marked `data-canvas-surface` inside it is the pannable area.
 */
import type { ResizeCorner } from "@horus/shared/ui";
import type { CanvasState } from "./canvas.svelte.ts";
import { rectFromPoints, intersects, type Point, type Rect, type Viewport } from "./geometry.ts";

/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
const INTERACTIVE = "[data-nodrag], input, textarea, select, button, a[href], [contenteditable='true']";

type Gesture =
	| { kind: "pan"; pointerId: number; start: Point; origin: Point; moved: boolean }
	| { kind: "marquee"; pointerId: number; start: Point; base: ReadonlySet<string>; moved: boolean }
	| { kind: "drag"; pointerId: number; start: Point; blockId: string; ids: string[]; wasSingle: boolean; shift: boolean; moved: boolean }
	| { kind: "pinch"; distance: number; middle: Point; viewport: Viewport };

/** True when keystrokes on `target` are text input and must not act on the canvas. */
export function isTyping(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return true;
	if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
	return target instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "range", "file"].includes(target.type);
}

const modalOpen = () => document.querySelector("[aria-modal='true']") !== null;

export function canvasGestures(root: HTMLElement, canvas: CanvasState) {
	const surface = root.querySelector<HTMLElement>("[data-canvas-surface]") ?? root;
	let gesture: Gesture | null = null;
	let frame = 0;
	let pending: (() => void) | null = null;
	const touches = new Map<number, Point>();

	/** Position relative to the canvas area, in screen px. */
	const local = (event: { clientX: number; clientY: number }): Point => {
		const box = surface.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	};

	/** Runs the latest move once per animation frame. */
	const perFrame = (run: () => void) => {
		pending = run;
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			const task = pending;
			pending = null;
			task?.();
		});
	};
	const flushFrame = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		const task = pending;
		pending = null;
		task?.();
	};

	const capture = (pointerId: number) => {
		try {
			surface.setPointerCapture(pointerId);
		} catch {
			// The pointer is already gone.
		}
	};
	const release = (pointerId: number) => {
		if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId);
	};

	const focusCanvas = () => {
		const active = document.activeElement;
		if (active instanceof HTMLElement && active !== root && active !== document.body) active.blur();
		root.focus({ preventScroll: true });
	};

	function begin(next: Gesture) {
		gesture = next;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	}

	function end() {
		if (gesture && gesture.kind !== "pinch") release(gesture.pointerId);
		gesture = null;
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
	}

	function abort() {
		flushFrame();
		if (gesture?.kind === "drag") canvas.endDrag(false);
		if (gesture?.kind === "marquee") canvas.marquee = null;
		end();
	}

	function startPinch() {
		const [a, b] = [...touches.values()];
		if (!a || !b) return;
		abort();
		gesture = { kind: "pinch", distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, viewport: canvas.viewport };
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	}

	function onDown(event: PointerEvent) {
		if (event.pointerType === "touch") {
			touches.set(event.pointerId, local(event));
			if (touches.size === 2) return startPinch();
		}
		if (gesture) return;
		const target = event.target instanceof Element ? event.target : null;
		const blockId = target?.closest<HTMLElement>("[data-bid]")?.dataset.bid ?? null;
		const interactive = !!target?.closest(INTERACTIVE);
		const start = local(event);

		if (event.button === 1 || canvas.mode === "hand" || canvas.spaceHeld) {
			// Middle button would otherwise start the browser's autoscroll.
			if (event.button === 1) event.preventDefault();
			else if (event.button !== 0 || interactive) return;
			begin({ kind: "pan", pointerId: event.pointerId, start, origin: { x: canvas.viewport.x, y: canvas.viewport.y }, moved: false });
			return;
		}
		if (event.button !== 0) return;

		if (!blockId) {
			focusCanvas();
			canvas.stopEditing();
			if (!event.shiftKey) canvas.select([]);
			begin({ kind: "marquee", pointerId: event.pointerId, start, base: canvas.selection, moved: false });
			return;
		}

		const wasSingle = canvas.selection.size === 1 && canvas.selection.has(blockId);
		if (canvas.editingId && canvas.editingId !== blockId) canvas.stopEditing();
		if (event.shiftKey) canvas.toggle(blockId);
		else if (!canvas.selection.has(blockId)) canvas.select([blockId]);
		// Controls, editors and a note that is being edited keep the press for themselves.
		if (interactive || canvas.editingId === blockId) return;
		focusCanvas();
		const ids = canvas.selection.has(blockId) ? [...canvas.selection].filter((id) => !canvas.byId.get(id)?.parent) : [blockId];
		begin({ kind: "drag", pointerId: event.pointerId, start, blockId, ids, wasSingle, shift: event.shiftKey, moved: false });
	}

	function onMove(event: PointerEvent) {
		const g = gesture;
		if (!g) return;
		if (g.kind === "pinch") {
			if (!touches.has(event.pointerId)) return;
			touches.set(event.pointerId, local(event));
			const [a, b] = [...touches.values()];
			if (!a || !b) return;
			const scale = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / g.distance;
			const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			perFrame(() => {
				canvas.viewport = g.viewport;
				canvas.zoomAt(g.middle, scale);
				canvas.panBy(middle.x - g.middle.x, middle.y - g.middle.y);
			});
			return;
		}
		if (event.pointerId !== g.pointerId) return;
		const at = local(event);
		const dx = at.x - g.start.x;
		const dy = at.y - g.start.y;
		if (!g.moved) {
			if (Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
			g.moved = true;
			capture(g.pointerId);
			if (g.kind === "drag") {
				if (canvas.readOnly) return abort();
				canvas.beginDrag(g.ids);
			}
		}
		if (g.kind === "pan") {
			perFrame(() => canvas.panTo(g.origin.x + dx, g.origin.y + dy));
		} else if (g.kind === "marquee") {
			perFrame(() => {
				const rect = rectFromPoints(g.start, at);
				canvas.marquee = rect;
				const zoom = canvas.viewport.zoom;
				const origin = canvas.toCanvas(rect);
				const area: Rect = { x: origin.x, y: origin.y, w: rect.w / zoom, h: rect.h / zoom };
				const hits = canvas.topLevel.filter((block) => intersects(canvas.rectOf(block), area)).map((block) => block.id);
				canvas.select([...g.base, ...hits]);
			});
		} else {
			perFrame(() => {
				const zoom = canvas.viewport.zoom;
				canvas.dragTo(dx / zoom, dy / zoom, canvas.toCanvas(at));
			});
		}
	}

	function onUp(event: PointerEvent) {
		touches.delete(event.pointerId);
		const g = gesture;
		if (!g) return;
		if (g.kind === "pinch") return end();
		if (event.pointerId !== g.pointerId) return;
		flushFrame();
		if (g.kind === "marquee") {
			canvas.marquee = null;
		} else if (g.kind === "drag") {
			if (g.moved) {
				canvas.endDrag(true);
			} else if (!g.shift) {
				// A plain click on a note that was already the only selection starts editing it;
				// a plain click inside a multi-selection narrows it to that block.
				if (g.wasSingle && canvas.byId.get(g.blockId)?.type === "note") canvas.startEditing(g.blockId, { x: event.clientX, y: event.clientY });
				else if (canvas.selection.size > 1) canvas.select([g.blockId]);
			}
		}
		end();
	}

	function onCancel(event: PointerEvent) {
		touches.delete(event.pointerId);
		abort();
	}

	function onTouchEnd(event: PointerEvent) {
		touches.delete(event.pointerId);
	}

	function onWheel(event: WheelEvent) {
		event.preventDefault();
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.size.h : 1;
		if (event.ctrlKey || event.metaKey) {
			// Trackpad pinches arrive as ctrl+wheel with small deltas.
			canvas.zoomAt(local(event), Math.exp(-event.deltaY * unit * 0.01));
		} else if (event.shiftKey && event.deltaX === 0) {
			canvas.panBy(-event.deltaY * unit, 0);
		} else {
			canvas.panBy(-event.deltaX * unit, -event.deltaY * unit);
		}
	}

	function onPointerTrack(event: PointerEvent) {
		if (event.pointerType === "touch") return;
		canvas.pointerAt(canvas.toCanvas(local(event)));
	}
	const onPointerLeave = () => canvas.pointerAt(null);

	/** The canvas takes keys when focus is inside it or nowhere in particular. */
	const hasFocus = () => {
		const active = document.activeElement;
		return !active || active === document.body || root.contains(active);
	};

	function onKeyDown(event: KeyboardEvent) {
		if (modalOpen()) return;
		if (event.key === "Escape") {
			// Before the `defaultPrevented` check: a focused editor claims Escape for itself, and it must still get out.
			if (canvas.expandedId) {
				canvas.collapse();
				focusCanvas();
			} else if (canvas.editingId) {
				canvas.stopEditing();
				focusCanvas();
			} else if (hasFocus()) canvas.select([]);
			return;
		}
		if (event.defaultPrevented || canvas.expandedId || isTyping(event.target) || !hasFocus()) return;
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		const step = event.shiftKey ? 10 : 1;
		const done = () => event.preventDefault();

		if (mod) {
			if (event.altKey) return;
			if (key === "a") return done(), canvas.selectAll();
			if (key === "z") return done(), event.shiftKey ? canvas.redo() : canvas.undo();
			if (key === "y" && event.ctrlKey) return done(), canvas.redo();
			return;
		}
		if (event.altKey) return;
		switch (key) {
			case "v":
				return canvas.setMode("select");
			case "h":
				return canvas.setMode("hand");
			case " ":
				// Space on a focused button presses it; anywhere else it pans while held.
				if (event.target instanceof HTMLButtonElement) return;
				canvas.spaceHeld = true;
				return done();
			case "Delete":
			case "Backspace":
				if (canvas.selection.size === 0) return;
				return done(), canvas.deleteSelection();
			case "ArrowLeft":
				return done(), canvas.nudge(-step, 0);
			case "ArrowRight":
				return done(), canvas.nudge(step, 0);
			case "ArrowUp":
				return done(), canvas.nudge(0, -step);
			case "ArrowDown":
				return done(), canvas.nudge(0, step);
		}
	}

	function onKeyUp(event: KeyboardEvent) {
		if (event.key === " ") canvas.spaceHeld = false;
	}
	const onBlur = () => {
		canvas.spaceHeld = false;
	};

	function onPaste(event: ClipboardEvent) {
		if (modalOpen() || canvas.expandedId || isTyping(document.activeElement) || !hasFocus() || canvas.readOnly) return;
		const data = event.clipboardData;
		if (!data) return;
		const files = [...data.files];
		const text = data.getData("text/plain");
		if (files.length === 0 && !text.trim()) return;
		event.preventDefault();
		if (files.length) void canvas.addFiles(files);
		else canvas.pasteText(text);
	}

	const carriesFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");

	function onDragOver(event: DragEvent) {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "copy";
		canvas.filesOver = !canvas.readOnly;
	}

	function onDragLeave(event: DragEvent) {
		if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
		canvas.filesOver = false;
	}

	function onDrop(event: DragEvent) {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		canvas.filesOver = false;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) void canvas.addFiles(files, canvas.toCanvas(local(event)));
	}

	surface.addEventListener("pointerdown", onDown);
	surface.addEventListener("pointerup", onTouchEnd);
	surface.addEventListener("pointercancel", onTouchEnd);
	surface.addEventListener("pointermove", onPointerTrack);
	surface.addEventListener("pointerleave", onPointerLeave);
	surface.addEventListener("wheel", onWheel, { passive: false });
	root.addEventListener("dragenter", onDragOver);
	root.addEventListener("dragover", onDragOver);
	root.addEventListener("dragleave", onDragLeave);
	root.addEventListener("drop", onDrop);
	window.addEventListener("keydown", onKeyDown);
	window.addEventListener("keyup", onKeyUp);
	window.addEventListener("blur", onBlur);
	window.addEventListener("paste", onPaste);

	return {
		destroy() {
			abort();
			surface.removeEventListener("pointerdown", onDown);
			surface.removeEventListener("pointerup", onTouchEnd);
			surface.removeEventListener("pointercancel", onTouchEnd);
			surface.removeEventListener("pointermove", onPointerTrack);
			surface.removeEventListener("pointerleave", onPointerLeave);
			surface.removeEventListener("wheel", onWheel);
			root.removeEventListener("dragenter", onDragOver);
			root.removeEventListener("dragover", onDragOver);
			root.removeEventListener("dragleave", onDragLeave);
			root.removeEventListener("drop", onDrop);
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("keyup", onKeyUp);
			window.removeEventListener("blur", onBlur);
			window.removeEventListener("paste", onPaste);
		},
	};
}

/**
 * Starts resizing a block from one of its corner grips. The box follows the
 * pointer; the new size is written to the document on release.
 */
export function startResize(canvas: CanvasState, blockId: string, corner: ResizeCorner, event: PointerEvent): void {
	if (event.button !== 0) return;
	const origin = canvas.beginResize(blockId);
	if (!origin) return;
	event.preventDefault();
	const grip = event.currentTarget instanceof Element ? event.currentTarget : null;
	try {
		grip?.setPointerCapture(event.pointerId);
	} catch {
		// The pointer is already gone.
	}
	const start = { x: event.clientX, y: event.clientY };

	const onMove = (move: PointerEvent) => {
		if (move.pointerId !== event.pointerId) return;
		const zoom = canvas.viewport.zoom;
		const dx = (move.clientX - start.x) / zoom;
		const dy = (move.clientY - start.y) / zoom;
		const west = corner === "nw" || corner === "sw";
		const north = corner === "nw" || corner === "ne";
		canvas.resizeTo({
			x: west ? origin.x + dx : origin.x,
			y: north ? origin.y + dy : origin.y,
			w: west ? origin.w - dx : origin.w + dx,
			h: north ? origin.h - dy : origin.h + dy,
		});
	};
	const finish = (commit: boolean) => (up: PointerEvent) => {
		if (up.pointerId !== event.pointerId) return;
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
		canvas.endResize(commit);
	};
	const onUp = finish(true);
	const onCancel = finish(false);
	window.addEventListener("pointermove", onMove);
	window.addEventListener("pointerup", onUp);
	window.addEventListener("pointercancel", onCancel);
}

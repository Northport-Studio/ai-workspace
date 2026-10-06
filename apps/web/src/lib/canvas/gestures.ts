/**
 * Pointer, wheel, keyboard, paste and file-drop handling for a canvas.
 * `canvasGestures` is a Svelte action for the canvas root; the element
 * marked `data-canvas-surface` inside it is the pannable area.
 */
import type { ResizeGrip } from "@yard/shared/ui";
import { normalizeUrl, type CanvasState } from "./canvas.svelte.ts";
import { rectFromPoints, intersects, type Point, type Rect, type Viewport } from "./geometry.ts";

/** Blocks on the clipboard: what one canvas copies and another (or the same) pastes. */
export const BLOCKS_TYPE = "application/x-yard-blocks";

/** The grouping key as this machine writes it. */
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const GROUP_KEYS = MAC ? "⌘G" : "Ctrl G";
/** Undo and Redo as this machine writes them, for the toolbar's tooltips. */
export const UNDO_KEYS = MAC ? "⌘Z" : "Ctrl Z";
export const REDO_KEYS = MAC ? "⇧⌘Z" : "Ctrl Shift Z";

/** The expanded block's pane beside the canvas (inside the canvas root): it has its own keys and its own drops. */
export const EXPAND_PANE = "[data-expand-pane]";

/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
/** A press here belongs to what is under it (a field, text being edited, a floating bar) and never moves the block. */
const NO_DRAG = "[data-nodrag], input, textarea, select, [contenteditable='true'], [contenteditable='']";
/** Controls a block can still be grabbed by: a press that travels moves the block, and the control is not pressed. */
const PRESSABLE = "button, a[href], [role='button']";
/**
 * A project's row outside the canvas (the sidebar) that takes dragged blocks: its value is the project's container
 * id, and letting the blocks go on it links them into that project. The row only carries the attribute; while
 * blocks that it would take hover it, the canvas also puts `data-project-drop-over` on it, which the row styles.
 */
const PROJECT_DROP = "data-project-drop";
const PROJECT_DROP_OVER = "data-project-drop-over";

type Gesture =
	| { kind: "pan"; pointerId: number; start: Point; origin: Point; moved: boolean }
	| { kind: "marquee"; pointerId: number; start: Point; base: ReadonlySet<string>; moved: boolean }
	| { kind: "drag"; pointerId: number; start: Point; blockId: string; ids: string[]; shift: boolean; fromControl: boolean; moved: boolean }
	/** A tile is being pulled out of a group. */
	| { kind: "extract"; pointerId: number; start: Point; childId: string; moved: boolean }
	| { kind: "pinch"; distance: number; middle: Point; viewport: Viewport };

/** The press landed on a scrollbar of the element under it, not on its content. */
function onScrollbar(event: PointerEvent): boolean {
	const el = event.target;
	if (!(el instanceof HTMLElement) || event.pointerType === "touch") return false;
	if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) return false;
	const box = el.getBoundingClientRect();
	// Measured in the element's own (unzoomed) pixels.
	const scale = box.width / el.offsetWidth || 1;
	const x = (event.clientX - box.left) / scale - el.clientLeft;
	const y = (event.clientY - box.top) / scale - el.clientTop;
	return x >= el.clientWidth || y >= el.clientHeight;
}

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
		// Until the press ends, pages shown in link blocks stay covered: the pointer must keep reaching the canvas.
		canvas.pressing = true;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	}

	function end() {
		if (gesture && gesture.kind !== "pinch") release(gesture.pointerId);
		gesture = null;
		canvas.pressing = false;
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
	}

	/** The project row the dragged blocks are over, marked so it shows. */
	let hovered: Element | null = null;
	function hover(row: Element | null) {
		if (row === hovered) return;
		hovered?.removeAttribute(PROJECT_DROP_OVER);
		hovered = row;
		hovered?.setAttribute(PROJECT_DROP_OVER, "");
	}
	/** The project row under the pointer, when it is outside the canvas. The pointer is captured, so the element is looked up by position. */
	function projectRowAt(event: PointerEvent): Element | null {
		const under = document.elementFromPoint(event.clientX, event.clientY);
		return under && !root.contains(under) ? under.closest(`[${PROJECT_DROP}]`) : null;
	}

	function abort() {
		flushFrame();
		hover(null);
		if (gesture?.kind === "drag") canvas.endDrag(false);
		if (gesture?.kind === "extract") canvas.endExtract(false);
		if (gesture?.kind === "marquee") canvas.marquee = null;
		end();
	}

	function startPinch() {
		const [a, b] = [...touches.values()];
		if (!a || !b) return;
		abort();
		canvas.pressing = true;
		gesture = { kind: "pinch", distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, viewport: canvas.viewport };
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	}

	/** A drag that began on a button or a link must not also press it. */
	function swallowClick() {
		const stop = (click: MouseEvent) => {
			click.stopPropagation();
			click.preventDefault();
		};
		window.addEventListener("click", stop, { capture: true, once: true });
		// The click, if one comes, is dispatched with the pointerup; nothing later is swallowed.
		setTimeout(() => window.removeEventListener("click", stop, true), 0);
	}

	function onDown(event: PointerEvent) {
		if (event.pointerType === "touch") {
			touches.set(event.pointerId, local(event));
			if (touches.size === 2) return startPinch();
		}
		if (gesture) return;
		const target = event.target instanceof Element ? event.target : null;
		const blockId = target?.closest<HTMLElement>("[data-bid]")?.dataset.bid ?? null;
		const noDrag = !!target?.closest(NO_DRAG) || onScrollbar(event);
		const control = !!target?.closest(PRESSABLE);
		const start = local(event);

		if (event.button === 1 || canvas.mode === "hand" || canvas.spaceHeld) {
			// Middle button would otherwise start the browser's autoscroll.
			if (event.button === 1) event.preventDefault();
			else if (event.button !== 0 || noDrag || control) return;
			begin({ kind: "pan", pointerId: event.pointerId, start, origin: { x: canvas.viewport.x, y: canvas.viewport.y }, moved: false });
			return;
		}
		if (event.button !== 0) return;

		if (!blockId) {
			focusCanvas();
			if (!event.shiftKey) canvas.select([]);
			begin({ kind: "marquee", pointerId: event.pointerId, start, base: canvas.selection, moved: false });
			return;
		}

		if (event.shiftKey) canvas.toggle(blockId);
		else if (!canvas.selection.has(blockId)) canvas.select([blockId]);
		// Fields and floating bars keep the press for themselves. Everything else on a block is a handle: its
		// label row, its body (a note's text included: it is written in the pane beside the canvas), its buttons.
		if (noDrag) return;
		const childId = target?.closest<HTMLElement>("[data-child]")?.dataset.child;
		if (childId) {
			// A tile inside a group: a press that travels pulls it out; one that does not is a click on the tile.
			begin({ kind: "extract", pointerId: event.pointerId, start, childId, moved: false });
			return;
		}
		if (!control) {
			// The press is ours: no text selection, no browser drag of an image or a link, no focus left in a field.
			event.preventDefault();
			focusCanvas();
		}
		const ids = canvas.selection.has(blockId) ? [...canvas.selection].filter((id) => !canvas.byId.get(id)?.parent) : [blockId];
		begin({ kind: "drag", pointerId: event.pointerId, start, blockId, ids, shift: event.shiftKey, fromControl: control, moved: false });
	}

	/**
	 * A right-click on the canvas opens its menu (Add…, Upload, Organize…, Undo, Redo, Select all, Fit). Fields and links
	 * keep the browser's. The point is kept in canvas px too, for what the menu adds there.
	 */
	function onContextMenu(event: MouseEvent) {
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest("input, textarea, a[href], [contenteditable='true']")) return;
		event.preventDefault();
		abort();
		const point = local(event);
		canvas.canvasMenu = point;
		canvas.addAt = canvas.toCanvas(point);
	}

	/** The browser's own drag (of a link, an image, selected text) would cancel the pointer mid-gesture. */
	function onNativeDrag(event: DragEvent) {
		if (event.target instanceof Element && event.target.closest(NO_DRAG)) return;
		event.preventDefault();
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
				if (canvas.readOnly) {
					// Said, not just ignored: a block that will not move while the runner is offline looks broken.
					canvas.refused();
					return abort();
				}
				canvas.beginDrag(g.ids);
			} else if (g.kind === "extract" && !canvas.beginExtract(g.childId)) return abort();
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
		} else if (g.kind === "extract") {
			perFrame(() => canvas.extractTo(canvas.toCanvas(at)));
		} else {
			// Off the canvas, over a project's row in the sidebar: letting go there links the blocks into that project.
			const row = projectRowAt(event);
			perFrame(() => {
				const zoom = canvas.viewport.zoom;
				canvas.dragTo(dx / zoom, dy / zoom, canvas.toCanvas(at), row?.getAttribute(PROJECT_DROP) || null, event.altKey);
				// Only a row the canvas would link into lights up (not one of a project that is gone, nor while read-only).
				hover(canvas.projectDropId ? row : null);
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
		} else if (g.kind === "extract") {
			if (g.moved) {
				canvas.endExtract(true);
				swallowClick();
			}
		} else if (g.kind === "drag") {
			hover(null);
			if (g.moved) {
				// What Alt is at the moment of letting go decides whether a note takes the blocks.
				canvas.dragInto(event.altKey);
				canvas.endDrag(true);
				swallowClick();
			} else if (!g.shift && !g.fromControl && canvas.selection.size > 1) {
				// A plain click inside a multi-selection narrows it to that block. A click on a selected note only
				// selects it: it is written in the pane a double-click (or Enter) opens.
				canvas.select([g.blockId]);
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

	/**
	 * Whether the wheel belongs to a scrolling area inside the block under it. Only a selected block
	 * scrolls: over anything else the wheel pans the canvas, so moving across it is never interrupted.
	 */
	function scrollsInBlock(event: WheelEvent): boolean {
		const target = event.target instanceof Element ? event.target : null;
		const frame = target?.closest<HTMLElement>("[data-bid]");
		const id = frame?.dataset.bid;
		if (!frame || !id || !canvas.selection.has(id)) return false;
		const vertical = Math.abs(event.deltaY) >= Math.abs(event.deltaX);
		for (let el: Element | null = target; el && el !== frame; el = el.parentElement) {
			if (!(el instanceof HTMLElement)) continue;
			const room = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
			if (room <= 1) continue;
			const style = getComputedStyle(el);
			if (/auto|scroll/.test(vertical ? style.overflowY : style.overflowX)) return true;
		}
		return false;
	}

	function onWheel(event: WheelEvent) {
		// A pinch always zooms the canvas; a plain wheel over a selected block's scrolling text scrolls that.
		if (!event.ctrlKey && !event.metaKey && scrollsInBlock(event)) return;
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

	/**
	 * The canvas takes keys when focus is inside it or nowhere in particular. Not while it is in the expanded
	 * block's pane: the keys there are the pane's (its note's own Undo, its buttons).
	 */
	const hasFocus = () => {
		const active = document.activeElement;
		if (active?.closest(EXPAND_PANE)) return false;
		return !active || active === document.body || root.contains(active);
	};

	/** Alt pressed or let go while blocks are dragged: a note under them takes them, or no longer does. */
	function altDuringDrag(event: KeyboardEvent): boolean {
		if (event.key !== "Alt" || gesture?.kind !== "drag" || !gesture.moved) return false;
		// Not the browser's: Alt on its own would open the window's menu bar.
		event.preventDefault();
		flushFrame();
		canvas.dragInto(event.type === "keydown");
		return true;
	}

	function onKeyDown(event: KeyboardEvent) {
		if (altDuringDrag(event)) return;
		if (modalOpen()) return;
		if (event.key === "Escape") {
			// Before the `defaultPrevented` check: a focused editor claims Escape for itself, and it must still get out.
			if (canvas.expandedId) {
				canvas.collapse();
				focusCanvas();
			} else if (hasFocus()) canvas.select([]);
			return;
		}
		// The expanded block's pane sits beside the canvas: the canvas keeps its keys while focus is on the canvas.
		if (event.defaultPrevented || isTyping(event.target) || !hasFocus()) return;
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		const step = event.shiftKey ? 10 : 1;
		const done = () => event.preventDefault();

		if (mod) {
			if (event.altKey) return;
			if (key === "a") return done(), canvas.selectAll();
			if (key === "z") return done(), event.shiftKey ? canvas.redo() : canvas.undo();
			if (key === "y" && event.ctrlKey) return done(), canvas.redo();
			// Group, and with Shift ungroup. (The browser's own Ctrl+G is "find next".)
			if (key === "g") return done(), event.shiftKey ? canvas.ungroupSelection() : canvas.groupSelection();
			return;
		}
		if (event.altKey) return;
		// By the physical key: Shift+1 is "!" on one layout and something else on the next.
		if (event.shiftKey && event.code === "Digit1") return done(), canvas.fit();
		if (event.shiftKey && event.code === "Digit2") return done(), canvas.goToNearest();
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
			case "Enter": {
				// The one selected block opens: a note in the pane to write in, a group, a picture, a repository.
				const block = canvas.singleSelection;
				if (!block || block.parent || event.target instanceof HTMLButtonElement) return;
				return done(), block.type === "link" || block.type === "file" ? canvas.expand(block.id) : canvas.activate(block.id);
			}
			case "Delete":
			case "Backspace":
				if (canvas.selection.size === 0) return;
				return done(), canvas.askDelete();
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
		if (altDuringDrag(event)) return;
		if (event.key === " ") canvas.spaceHeld = false;
	}
	const onBlur = () => {
		canvas.spaceHeld = false;
		// The key may be let go in another window: it no longer counts as held.
		canvas.dragInto(false);
	};

	/** Ctrl/Cmd+C and X on the canvas: the selected blocks go on the clipboard as blocks and as text. */
	function onCopy(event: ClipboardEvent, cut = false) {
		if (modalOpen() || isTyping(document.activeElement) || !hasFocus() || !event.clipboardData) return;
		// Text selected on the page (a note's preview, a title) is copied as the browser does it.
		if (!document.getSelection()?.isCollapsed) return;
		const payload = canvas.copyPayload();
		if (!payload) return;
		event.preventDefault();
		event.clipboardData.setData(BLOCKS_TYPE, payload.json);
		event.clipboardData.setData("text/plain", payload.text);
		if (cut) {
			if (canvas.readOnly) return canvas.refused();
			canvas.deleteSelection();
		}
	}
	const onCut = (event: ClipboardEvent) => onCopy(event, true);

	function onPaste(event: ClipboardEvent) {
		if (modalOpen() || isTyping(document.activeElement) || !hasFocus()) return;
		if (canvas.readOnly) return canvas.refused();
		const data = event.clipboardData;
		if (!data) return;
		const blocks = data.getData(BLOCKS_TYPE);
		if (blocks && canvas.pasteBlocks(blocks)) return event.preventDefault();
		const files = [...data.files];
		const text = data.getData("text/plain");
		if (files.length === 0 && !text.trim()) return;
		event.preventDefault();
		if (files.length) void canvas.addFiles(files);
		else canvas.pasteText(text);
	}

	const carriesFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");

	/** A row dragged out of one of the page's file trees. */
	const carriesFileRow = (event: DragEvent) => !!canvas.host.fileDragType && !!canvas.host.dropFile && [...(event.dataTransfer?.types ?? [])].includes(canvas.host.fileDragType);

	/**
	 * A web address dragged in from somewhere else (a browser's address bar, a link on another page). A drag that
	 * began on this page is not one: its links are the app's own.
	 */
	let ownDrag = false;
	const onOwnDragStart = () => {
		ownDrag = true;
	};
	const onOwnDragEnd = () => {
		ownDrag = false;
	};
	const carriesUrl = (event: DragEvent) => !ownDrag && !carriesFiles(event) && !carriesFileRow(event) && [...(event.dataTransfer?.types ?? [])].includes("text/uri-list");
	/** Text fields and note editors take what is dropped on them themselves. */
	const overEditable = (event: DragEvent) => event.target instanceof Element && !!event.target.closest("input, textarea, [contenteditable='true']");
	/** The expanded block's pane: its editors take what they take; nothing dropped there lands on the canvas. */
	const overPane = (event: DragEvent) => event.target instanceof Element && !!event.target.closest(EXPAND_PANE);

	function onDragOver(event: DragEvent) {
		if (overPane(event)) {
			canvas.filesOver = false;
			// Not the browser's either (it would open a dropped file in place of the app).
			if (!overEditable(event) && !event.defaultPrevented) {
				event.preventDefault();
				if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			}
			return;
		}
		if (carriesUrl(event)) {
			if (overEditable(event)) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "link";
			return;
		}
		if (!carriesFiles(event) && !carriesFileRow(event)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "copy";
		canvas.filesOver = !canvas.readOnly;
	}

	function onDragLeave(event: DragEvent) {
		if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
		canvas.filesOver = false;
	}

	function onDrop(event: DragEvent) {
		if (overPane(event)) {
			canvas.filesOver = false;
			if (!overEditable(event)) event.preventDefault();
			return;
		}
		if (carriesFileRow(event)) {
			event.preventDefault();
			canvas.filesOver = false;
			const payload = event.dataTransfer?.getData(canvas.host.fileDragType!) ?? "";
			if (payload && !canvas.readOnly) canvas.host.dropFile?.(payload, canvas.toCanvas(local(event)));
			return;
		}
		if (carriesUrl(event)) {
			if (event.defaultPrevented || overEditable(event)) return;
			event.preventDefault();
			if (canvas.readOnly) return canvas.refused();
			// A list of addresses, one per line, with `#` comments: the first is the one that was dragged.
			const dropped = (event.dataTransfer?.getData("text/uri-list") ?? "").split(/\r?\n/).find((line) => line.trim() && !line.startsWith("#"));
			// Not a web address (a `file:` or `mailto:` link): nothing is made of it.
			if (dropped && normalizeUrl(dropped)) canvas.addLink(dropped, undefined, canvas.toCanvas(local(event)));
			return;
		}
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
	surface.addEventListener("dragstart", onNativeDrag);
	surface.addEventListener("contextmenu", onContextMenu);
	root.addEventListener("dragenter", onDragOver);
	root.addEventListener("dragover", onDragOver);
	root.addEventListener("dragleave", onDragLeave);
	root.addEventListener("drop", onDrop);
	window.addEventListener("dragstart", onOwnDragStart, true);
	window.addEventListener("dragend", onOwnDragEnd, true);
	window.addEventListener("keydown", onKeyDown);
	window.addEventListener("keyup", onKeyUp);
	window.addEventListener("blur", onBlur);
	window.addEventListener("paste", onPaste);
	window.addEventListener("copy", onCopy);
	window.addEventListener("cut", onCut);

	return {
		destroy() {
			abort();
			surface.removeEventListener("pointerdown", onDown);
			surface.removeEventListener("pointerup", onTouchEnd);
			surface.removeEventListener("pointercancel", onTouchEnd);
			surface.removeEventListener("pointermove", onPointerTrack);
			surface.removeEventListener("pointerleave", onPointerLeave);
			surface.removeEventListener("wheel", onWheel);
			surface.removeEventListener("dragstart", onNativeDrag);
			surface.removeEventListener("contextmenu", onContextMenu);
			root.removeEventListener("dragenter", onDragOver);
			root.removeEventListener("dragover", onDragOver);
			root.removeEventListener("dragleave", onDragLeave);
			root.removeEventListener("drop", onDrop);
			window.removeEventListener("dragstart", onOwnDragStart, true);
			window.removeEventListener("dragend", onOwnDragEnd, true);
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("keyup", onKeyUp);
			window.removeEventListener("blur", onBlur);
			window.removeEventListener("paste", onPaste);
			window.removeEventListener("copy", onCopy);
			window.removeEventListener("cut", onCut);
		},
	};
}

/**
 * Starts resizing a block from a corner grip or an edge. The box follows the
 * pointer; the new size is written to the document on release. A press that
 * does not travel changes nothing, so a double-click can reset the size.
 */
export function startResize(canvas: CanvasState, blockId: string, handle: ResizeGrip, event: PointerEvent): void {
	if (event.button !== 0) return;
	if (!canvas.beginResize(blockId, handle)) return;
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
		canvas.resizeBy((move.clientX - start.x) / zoom, (move.clientY - start.y) / zoom);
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

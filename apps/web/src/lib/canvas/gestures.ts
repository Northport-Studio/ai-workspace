/**
 * Pointer, wheel, keyboard, paste and file-drop handling for a canvas.
 * `canvasGestures` is a Svelte action for the canvas root; the element
 * marked `data-canvas-surface` inside it is the pannable area.
 */
import { carriesItems as pasteCarriesItems, dragKinds, ITEM_DRAG_TYPE, itemOfWorkRef, readDrop, type ResizeGrip, type WorkRef } from "@yard/shared/ui";
import { normalizeUrl, type CanvasState } from "./canvas.svelte.ts";
import { framesAround } from "./frames.ts";
import { formatKeys, hotkeys, isTyping, KEYS, type Hotkey } from "#lib/hotkeys.svelte.ts";
import { rectFromPoints, intersects, type Point, type Rect, type Viewport } from "./geometry.ts";
import { MIN_SIZE } from "@yard/shared/canvas";
import { canvasSettings, snapGuides } from "./aids.svelte.ts";
import { bounds, GRID_PX, SNAP_PX, snapMove, snapResize } from "./snap.ts";

/** Blocks on the clipboard: what one canvas copies and another (or the same) pastes. */
export const BLOCKS_TYPE = "application/x-yard-blocks";

/** Undo and Redo as this machine writes them, for tooltips and menus. */
export const UNDO_KEYS = formatKeys(KEYS.undo);
export const REDO_KEYS = formatKeys(KEYS.redo);

/** The expanded block's pane beside the canvas (inside the canvas root): it has its own keys and its own drops. */
export const EXPAND_PANE = "[data-expand-pane]";

/** The most one Ctrl+wheel event zooms by: a mouse notch (100px or 3 lines) is about 15%, not the 2.7× its delta would give. */
export const WHEEL_ZOOM_STEP = 1.15;

/**
 * How much a Ctrl+wheel event of `deltaY` pixels zooms. Trackpad pinches arrive as many small deltas (a few px each)
 * and keep their smooth exponential feel; a mouse wheel's large notches are capped at `WHEEL_ZOOM_STEP` each way.
 */
export function wheelZoomFactor(deltaY: number): number {
	const factor = Math.exp(-deltaY * 0.01);
	return Math.min(WHEEL_ZOOM_STEP, Math.max(1 / WHEEL_ZOOM_STEP, factor));
}

/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
/** A finger wobbles more than a mouse: its travel before a touch becomes a pan or a drag (and stops being a long press). */
const TOUCH_THRESHOLD = 8;
/** Holding a finger still this long is a long press: a marquee on empty canvas, a block's menu on a block. */
export const LONG_PRESS_MS = 500;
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
/**
 * The work composer outside the canvas (the dock, Home's): letting dragged blocks go on it adds them to its context
 * and leaves them where they were. It hears `workrefover` (detail: whether blocks hover it) and `workrefdrop` (detail:
 * the blocks as `WorkRef`s, without their tab: the composer knows the one on screen).
 */
const WORK_DROP = "data-work-drop";
/** The chat composers (the sidebar's, a doc's reply box) hear the same two events. */
const CHAT_DROP = "data-chat-drop";

type Gesture =
	/** A finger on a block's scrolling body (`data-scroll`): up and down scroll it; across, it becomes a pan (or a drag of the selected block). */
	| { kind: "scroll"; pointerId: number; start: Point; el: HTMLElement; top: number; blockId: string; moved: boolean; vertical: boolean | null }
	/** `tap`: a finger's pan, which is a tap on that block (or on empty canvas, null) when it does not travel. */
	| { kind: "pan"; pointerId: number; start: Point; origin: Point; moved: boolean; tap?: { blockId: string | null } }
	| { kind: "marquee"; pointerId: number; start: Point; base: ReadonlySet<string>; moved: boolean }
	| { kind: "drag"; pointerId: number; start: Point; blockId: string; ids: string[]; shift: boolean; fromControl: boolean; moved: boolean }
	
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

export { isTyping };

const modalOpen = () => document.querySelector("[aria-modal='true']") !== null;

/**
 * The canvas takes keys when focus is inside it or nowhere in particular. Not while it is in the expanded
 * block's pane: the keys there are the pane's (its note's own Undo, its buttons).
 */
export function canvasHasFocus(root: HTMLElement): boolean {
	const active = document.activeElement;
	if (active?.closest(EXPAND_PANE)) return false;
	return !active || active === document.body || root.contains(active);
}

/** What a dragged or resized block snaps to: the other blocks on screen, in canvas px. */
function snapTargets(canvas: CanvasState, skip: ReadonlySet<string>): Rect[] {
	const view = canvas.view;
	// What moves along (the members of a frame that moves) is not something to line up with either.
	return canvas.visible
		.filter((block) => !skip.has(block.id) && !(block.parent && framesAround(canvas.byId, block.id).some((id) => skip.has(id))))
		.map((block) => canvas.rectOf(block))
		.filter((rect) => intersects(rect, view));
}

/** How a move or a resize snaps right now, or null when it does not (snapping is off, or Alt is held). */
function snapping(canvas: CanvasState, alt: boolean): { threshold: number; grid?: number; blocks: boolean } | null {
	const settings = canvasSettings();
	if (alt || (!settings.snap && !settings.gridSnap)) return null;
	return { threshold: SNAP_PX / canvas.viewport.zoom, grid: settings.gridSnap ? GRID_PX : undefined, blocks: settings.snap };
}

/** Whether something from `target` up to `root` can still scroll sideways the way `dx` goes. */
export function scrollsSideways(target: EventTarget | null, root: Element, dx: number): boolean {
	for (let el = target instanceof Element ? target : null; el; el = el === root ? null : el.parentElement) {
		if (!(el instanceof HTMLElement) || el.scrollWidth - el.clientWidth <= 1) continue;
		if (!/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
		// `scrollLeft` is negative in a right-to-left box.
		const at = Math.abs(el.scrollLeft);
		const forward = getComputedStyle(el).direction === "rtl" ? dx < 0 : dx > 0;
		if (forward ? at < el.scrollWidth - el.clientWidth - 1 : at > 1) return true;
	}
	return false;
}

/** Canvases on the page: while there is one, the page itself does not swipe to Back and Forward. */
let held = 0;

/**
 * `overscroll-behavior-x` on the page, for the swipes the wheel handlers never see as theirs (a gesture
 * that begins up and down in a block's text and turns sideways). Returns what lets go of it.
 */
function holdOverscroll(): () => void {
	const style = document.documentElement.style;
	if (held++ === 0) style.setProperty("overscroll-behavior-x", "none");
	return () => {
		if (--held === 0) style.removeProperty("overscroll-behavior-x");
	};
}

export function canvasGestures(root: HTMLElement, canvas: CanvasState) {
	const surface = root.querySelector<HTMLElement>("[data-canvas-surface]") ?? root;
	let gesture: Gesture | null = null;
	let frame = 0;
	let pending: (() => void) | null = null;
	const touches = new Map<number, Point>();
	const guides = snapGuides(canvas);
	/** A drag's snapping: the box around the dragged blocks where it started, and the blocks it can line up with. */
	let dragSnap: { box: Rect; others: Rect[] } | null = null;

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

	/** The long press waiting to fire, while a finger holds still. */
	let hold = 0;
	const stopHold = () => {
		clearTimeout(hold);
		hold = 0;
	};
	/** The last press came from a finger: Android's own long press then sends a `contextmenu`, which is not ours. */
	let lastTouch = false;

	/** Starts the long-press clock for a finger's press: empty canvas starts a marquee, a block opens its menu. */
	function holdFor(event: PointerEvent, blockId: string | null) {
		stopHold();
		const pointerId = event.pointerId;
		const frameEl = blockId ? (event.target as Element).closest<HTMLElement>("[data-bid]") : null;
		hold = window.setTimeout(() => {
			hold = 0;
			const g = gesture;
			if (!g || g.kind === "pinch" || g.pointerId !== pointerId || g.moved) return;
			navigator.vibrate?.(10);
			if (!blockId) {
				// Empty canvas: what the finger draws from here on is a marquee.
				canvas.select([]);
				gesture = { kind: "marquee", pointerId, start: g.start, base: canvas.selection, moved: false };
				return;
			}
			// A block: its menu, as a right-click (iOS sends no contextmenu).
			abort();
			canvas.select([blockId]);
			if (frameEl) canvas.runAction(blockId, "more", frameEl);
			// The finger lifting is not a click on what is under it.
			window.addEventListener("pointerup", () => swallowClick(), { capture: true, once: true });
		}, LONG_PRESS_MS);
	}

	function begin(next: Gesture) {
		gesture = next;
		// Until the press ends, pages shown in link blocks stay covered: the pointer must keep reaching the canvas.
		canvas.pressing = true;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	}

	function end() {
		stopHold();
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
	/** The work composer the dragged blocks are over, told so it shows. */
	let workOver: Element | null = null;
	function hoverWork(target: Element | null) {
		if (target === workOver) return;
		workOver?.dispatchEvent(new CustomEvent("workrefover", { detail: false }));
		workOver = target;
		workOver?.dispatchEvent(new CustomEvent("workrefover", { detail: true }));
	}
	/** The work composer under the pointer: the dock over the page, or the board's own bar, which sits inside the canvas. */
	function workAt(event: PointerEvent): Element | null {
		const under = document.elementFromPoint(event.clientX, event.clientY);
		const drop = under?.closest(`[${WORK_DROP}],[${CHAT_DROP}]`) ?? null;
		// The canvas's own work bar lies over the canvas's foot: with Alt held the blocks go where the pointer puts them,
		// under it too, as they go free of the snap.
		return drop && event.altKey && root.contains(drop) ? null : drop;
	}
	/** The blocks being dragged, as the work composer's context. */
	function draggedRefs(): WorkRef[] {
		return canvas.refsOf([...(canvas.drag?.ids ?? [])]);
	}

	/** The project row under the pointer, when it is outside the canvas. The pointer is captured, so the element is looked up by position. */
	function projectRowAt(event: PointerEvent): Element | null {
		const under = document.elementFromPoint(event.clientX, event.clientY);
		return under && !root.contains(under) ? under.closest(`[${PROJECT_DROP}]`) : null;
	}

	function abort() {
		flushFrame();
		hover(null);
		hoverWork(null);
		dragSnap = null;
		guides.clear();
		if (gesture?.kind === "drag") canvas.endDrag(false);
		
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
		// A frame's action bar is drawn apart from the frame (over everything): a press on it is a press on the frame.
		const blockId = target?.closest<HTMLElement>("[data-bid]")?.dataset.bid ?? target?.closest<HTMLElement>("[data-frame-bar]")?.dataset.frameBar ?? null;
		const noDrag = !!target?.closest(NO_DRAG) || onScrollbar(event);
		const control = !!target?.closest(PRESSABLE);
		const start = local(event);
		lastTouch = event.pointerType === "touch";

		// A finger on text longer than its block: it scrolls the text, as on any page.
		const scroller = event.pointerType === "touch" && blockId && !noDrag ? target?.closest<HTMLElement>("[data-scroll]") : null;
		if (scroller && scroller.scrollHeight > scroller.clientHeight + 1 && event.button === 0 && canvas.mode !== "hand") {
			begin({ kind: "scroll", pointerId: event.pointerId, start, el: scroller, top: scroller.scrollTop, blockId: blockId!, moved: false, vertical: null });
			holdFor(event, blockId);
			return;
		}

		// A finger in Select mode: one finger pans (a drag on a selected block moves it), a tap selects, a long press
		// starts a marquee on empty canvas or opens a block's menu. A mouse and a pen keep the marquee on a drag.
		if (event.pointerType === "touch" && event.button === 0 && canvas.mode !== "hand" && !noDrag && !(blockId && canvas.selection.has(blockId))) {
			if (!blockId) focusCanvas();
			begin({ kind: "pan", pointerId: event.pointerId, start, origin: { x: canvas.viewport.x, y: canvas.viewport.y }, moved: false, tap: { blockId } });
			holdFor(event, blockId);
			return;
		}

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
		
		if (!control) {
			// The press is ours: no text selection, no browser drag of an image or a link, no focus left in a field.
			event.preventDefault();
			focusCanvas();
		}
		const ids = canvas.selection.has(blockId) ? [...canvas.selection] : [blockId];
		begin({ kind: "drag", pointerId: event.pointerId, start, blockId, ids, shift: event.shiftKey, fromControl: control, moved: false });
		// A finger held still on a selected block opens its menu.
		if (event.pointerType === "touch") holdFor(event, blockId);
	}

	/**
	 * A right-click on a block selects it and opens its menu at the pointer, with what its "…" offers. Anywhere else it
	 * opens the canvas's menu (Add…, Upload, Organize…, Undo, Redo, Select all, Fit). Fields and links keep the
	 * browser's. The point is kept in canvas px too, for what the canvas menu adds there.
	 */
	function onContextMenu(event: MouseEvent) {
		// A finger's long press is handled by the press itself (`holdFor`); Android's contextmenu for it is not.
		if (lastTouch) return void event.preventDefault();
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest("input, textarea, a[href], [contenteditable='true']")) return;
		event.preventDefault();
		abort();
		const point = local(event);
		const blockId = target?.closest<HTMLElement>("[data-bid]")?.dataset.bid ?? target?.closest<HTMLElement>("[data-frame-bar]")?.dataset.frameBar;
		if (blockId && canvas.openBlockMenuAt(blockId, point)) return;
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
		if (g.kind === "scroll") {
			if (g.vertical === null) {
				if (Math.abs(dx) + Math.abs(dy) < TOUCH_THRESHOLD) return;
				stopHold();
				g.vertical = Math.abs(dy) >= Math.abs(dx);
				if (!g.vertical) {
					// Across: what a finger does elsewhere on the block, from where it went down.
					const selected = canvas.selection.has(g.blockId);
					gesture = selected
						? { kind: "drag", pointerId: g.pointerId, start: g.start, blockId: g.blockId, ids: [...canvas.selection], shift: false, fromControl: false, moved: false }
						: { kind: "pan", pointerId: g.pointerId, start: g.start, origin: { x: canvas.viewport.x, y: canvas.viewport.y }, moved: false, tap: { blockId: g.blockId } };
					return onMove(event);
				}
				g.moved = true;
				capture(g.pointerId);
			}
			g.el.scrollTop = g.top - dy;
			return;
		}
		if (!g.moved) {
			if (Math.abs(dx) + Math.abs(dy) < (event.pointerType === "touch" ? TOUCH_THRESHOLD : DRAG_THRESHOLD)) return;
			g.moved = true;
			stopHold();
			capture(g.pointerId);
			if (g.kind === "drag") {
				if (canvas.readOnly) {
					// Said, not just ignored: a block that will not move while the runner is offline looks broken.
					canvas.refused();
					return abort();
				}
				canvas.beginDrag(g.ids);
				const box = bounds(g.ids.map((id) => canvas.byId.get(id)).filter((block) => !!block).map((block) => canvas.rectOf(block)));
				dragSnap = box ? { box, others: snapTargets(canvas, new Set(g.ids)) } : null;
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
			// Off the canvas, over a project's row in the sidebar: letting go there links the blocks into that project.
			const row = projectRowAt(event);
			hoverWork(workAt(event));
			const alt = event.altKey;
			perFrame(() => {
				const zoom = canvas.viewport.zoom;
				// Lined up with the blocks around it (or the grid) when it comes close; Alt (which aims at a note instead), or the pointer
				// off the canvas, lets it go free.
				let mx = dx / zoom;
				let my = dy / zoom;
				const snap = dragSnap && !row ? snapping(canvas, alt) : null;
				if (snap && dragSnap) {
					const moved = { ...dragSnap.box, x: dragSnap.box.x + mx, y: dragSnap.box.y + my };
					const found = snapMove(moved, snap.blocks ? dragSnap.others : [], snap.threshold, snap.grid);
					mx += found.dx;
					my += found.dy;
					guides.set(found.guides);
				} else guides.clear();
				canvas.dragTo(mx, my, canvas.toCanvas(at), row?.getAttribute(PROJECT_DROP) || null, alt);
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
		if (g.kind === "scroll") {
			// A tap on the text selects its block; a scroll is not a click on what is under it.
			if (!g.moved) canvas.select([g.blockId]);
			else swallowClick();
		} else if (g.kind === "pan" && g.tap && !g.moved) {
			// A tap: on a block it selects it, on empty canvas it clears the selection.
			canvas.select(g.tap.blockId ? [g.tap.blockId] : []);
			if (g.tap.blockId) canvas.pressed(g.tap.blockId);
		} else if (g.kind === "pan" && g.tap) {
			// A finger that panned from a button on a block did not press it.
			swallowClick();
		} else if (g.kind === "marquee") {
			canvas.marquee = null;
		} else if (g.kind === "drag") {
			hover(null);
			dragSnap = null;
			guides.clear();
			const work = g.moved ? workAt(event) : null;
			hoverWork(null);
			if (work) {
				// Let go on the work composer: the blocks are its context, and they stay where they were.
				work.dispatchEvent(new CustomEvent("workrefdrop", { detail: draggedRefs() }));
				canvas.endDrag(false);
				swallowClick();
			} else if (g.moved) {
				// What Alt is at the moment of letting go decides whether a note takes the blocks.
				canvas.dragInto(event.altKey);
				canvas.endDrag(true);
				swallowClick();
			} else if (!g.shift && !g.fromControl) {
				// A plain click inside a multi-selection narrows it to that block. A click on a selected note only
				// selects it: it is written in the pane a double-click (or Enter) opens.
				if (canvas.selection.size > 1) canvas.select([g.blockId]);
				// A spec opens with one click; a block pressed while a spec waits for one to link is linked.
				canvas.pressed(g.blockId);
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
			canvas.zoomAt(local(event), wheelZoomFactor(event.deltaY * unit));
		} else if (event.shiftKey && event.deltaX === 0) {
			canvas.panBy(-event.deltaY * unit, 0);
		} else {
			canvas.panBy(-event.deltaX * unit, -event.deltaY * unit);
		}
	}

	/**
	 * A sideways swipe on a trackpad that nothing takes is the browser's Back and Forward. On the canvas it is
	 * a pan, so anywhere in the canvas (its toolbar, a bar or a pill over it, a block scrolled to its end) a
	 * sideways wheel either scrolls what is under it or goes nowhere: it never leaves the page.
	 */
	function onWheelAway(event: WheelEvent) {
		if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
		// Shift turns an up-and-down wheel sideways. A swipe more up and down than sideways is the browser's to scroll.
		const dx = event.deltaX || (event.shiftKey ? event.deltaY : 0);
		if (dx === 0 || (!event.shiftKey && Math.abs(dx) < Math.abs(event.deltaY))) return;
		if (!scrollsSideways(event.target, root, dx)) event.preventDefault();
	}

	function onPointerTrack(event: PointerEvent) {
		if (event.pointerType === "touch") return;
		canvas.pointerAt(canvas.toCanvas(local(event)));
	}
	const onPointerLeave = () => canvas.pointerAt(null);

	const hasFocus = () => canvasHasFocus(root);

	/** Alt pressed or let go while blocks are dragged: a note under them takes them, or no longer does. */
	function altDuringDrag(event: KeyboardEvent): boolean {
		if (event.key !== "Alt" || gesture?.kind !== "drag" || !gesture.moved) return false;
		// Not the browser's: Alt on its own would open the window's menu bar.
		event.preventDefault();
		flushFrame();
		canvas.dragInto(event.type === "keydown");
		return true;
	}
	const onKeyDown = (event: KeyboardEvent) => void altDuringDrag(event);

	/** The canvas's keys. The toolbar's (Add, Note, Upload, …) are registered beside the toolbar (`toolbar.svelte.ts`). */
	const ours = () => hasFocus();
	const nudge = (dx: number, dy: number) => (event: KeyboardEvent) => canvas.nudge(event.shiftKey ? dx * 10 : dx, event.shiftKey ? dy * 10 : dy);
	const keys: Hotkey[] = [
		{
			keys: KEYS.deselect,
			label: "Close the open block, or clear the selection",
			group: "Canvas",
			// A focused editor claims Escape for itself, and it must still get out.
			whileTyping: true,
			run: () => {
				// "Link a block" is cancelled first, then the open spec closes, as an expanded block does.
				if (canvas.specs.linkingFor) canvas.specs.linkingFor = null;
				else if (canvas.specs.openId) {
					canvas.specs.close();
					focusCanvas();
				} else if (canvas.prototypes.openId) {
					canvas.prototypes.close();
					focusCanvas();
				} else if (canvas.expandedId) {
					canvas.collapse();
					focusCanvas();
				} else if (hasFocus()) canvas.select([]);
				// Escape is only looked at, never taken: menus and editors keep theirs.
				return false;
			},
		},
		{ keys: KEYS.selectAll, label: "Select all", group: "Canvas", when: ours, run: () => canvas.selectAll() },
		{ keys: KEYS.undo, label: "Undo", group: "Canvas", when: ours, run: () => canvas.undo() },
		{ keys: KEYS.redo, label: "Redo", group: "Canvas", when: ours, run: () => canvas.redo() },
		{ keys: "Mod+Y", label: "Redo", group: "Canvas", hidden: true, when: (event) => event.ctrlKey && ours(), run: () => canvas.redo() },
		// The browser's own Ctrl+G is "find next".
		{ keys: KEYS.select, label: "Select mode", group: "Canvas", when: ours, run: () => canvas.setMode("select") },
		{ keys: KEYS.hand, label: "Hand mode", group: "Canvas", when: ours, run: () => canvas.setMode("hand") },
		{ keys: KEYS.fit, label: "Fit everything in view", group: "Canvas", when: ours, run: () => canvas.fit() },
		{ keys: KEYS.nearest, label: "Go to the nearest block", group: "Canvas", when: ours, run: () => canvas.goToNearest() },
		{
			keys: KEYS.pan,
			label: "Hold to pan",
			group: "Canvas",
			when: ours,
			// Space on a focused button presses it; anywhere else it pans while held.
			run: (event) => (event.target instanceof HTMLButtonElement ? false : void (canvas.spaceHeld = true)),
		},
		{
			keys: KEYS.open,
			label: "Open the selected block",
			group: "Canvas",
			when: ours,
			run: (event) => {
				// The one selected block opens: a note in the pane to write in, a group, a picture, a repository.
				const block = canvas.singleSelection;
				if (!block || event.target instanceof HTMLButtonElement) return false;
				if (block.type === "link" || block.type === "file") canvas.expand(block.id);
				else canvas.activate(block.id);
			},
		},
		{
			keys: [KEYS.delete, "Backspace"],
			label: "Delete the selection",
			group: "Canvas",
			when: () => ours() && canvas.selection.size > 0,
			run: () => canvas.askDelete(),
		},
		{ keys: ["ArrowLeft", "Shift+ArrowLeft"], label: "Nudge (Shift: 10px)", group: "Canvas", when: ours, run: nudge(-1, 0) },
		{ keys: ["ArrowRight", "Shift+ArrowRight"], label: "Nudge right", group: "Canvas", hidden: true, when: ours, run: nudge(1, 0) },
		{ keys: ["ArrowUp", "Shift+ArrowUp"], label: "Nudge up", group: "Canvas", hidden: true, when: ours, run: nudge(0, -1) },
		{ keys: ["ArrowDown", "Shift+ArrowDown"], label: "Nudge down", group: "Canvas", hidden: true, when: ours, run: nudge(0, 1) },
	];
	const unregister = hotkeys.register(keys);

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
		// The blocks as things too: pasted into a chat, a doc or a task they are what dragging them there makes.
		const things = canvas.selectedBlocks
			.filter((block) => !block.parent)
			.map((block) => itemOfWorkRef({ kind: "block", id: block.id, label: canvas.titleOf(block) || block.type, sheetId: canvas.blockChats.sheetId ?? null, blockType: block.type }));
		if (things.length) event.clipboardData.setData(ITEM_DRAG_TYPE, JSON.stringify(things));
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
		// A thing copied elsewhere in the app (a sidebar row, a tab): what dropping it in the middle makes.
		if (pasteCarriesItems(data)) {
			const items = readDrop(data).filter((item) => !item.file);
			const rect = surface.getBoundingClientRect();
			if (items.length && canvas.addDropped(items, canvas.toCanvas({ x: rect.width / 2, y: rect.height / 2 }))) return event.preventDefault();
		}
		const files = [...data.files];
		const text = data.getData("text/plain");
		if (files.length === 0 && !text.trim()) return;
		event.preventDefault();
		if (files.length) void canvas.addFiles(files);
		else canvas.pasteText(text);
	}

	const carriesFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");

	/** Something of the app dragged in: a sidebar row, a Files row, a chat tab (`setItemDrag`). */
	const carriesItems = (event: DragEvent) => dragKinds([...(event.dataTransfer?.types ?? [])]).items;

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
	const carriesUrl = (event: DragEvent) => !ownDrag && !carriesFiles(event) && !carriesItems(event) && [...(event.dataTransfer?.types ?? [])].includes("text/uri-list");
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
		if (carriesItems(event)) {
			if (overEditable(event)) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "copy";
			return;
		}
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
		if (overPane(event)) {
			canvas.filesOver = false;
			if (!overEditable(event)) event.preventDefault();
			return;
		}
		if (carriesItems(event)) {
			if (event.defaultPrevented || overEditable(event)) return;
			event.preventDefault();
			canvas.filesOver = false;
			// Uploads of the OS travel with the drag too: those are files, added below as any file is.
			const items = readDrop(event.dataTransfer).filter((item) => !item.file);
			if (items.length) canvas.addDropped(items, canvas.toCanvas(local(event)));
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
	root.addEventListener("wheel", onWheelAway, { passive: false });
	const releaseOverscroll = holdOverscroll();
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
			root.removeEventListener("wheel", onWheelAway);
			releaseOverscroll();
			surface.removeEventListener("dragstart", onNativeDrag);
			surface.removeEventListener("contextmenu", onContextMenu);
			root.removeEventListener("dragenter", onDragOver);
			root.removeEventListener("dragover", onDragOver);
			root.removeEventListener("dragleave", onDragLeave);
			root.removeEventListener("drop", onDrop);
			window.removeEventListener("dragstart", onOwnDragStart, true);
			window.removeEventListener("dragend", onOwnDragEnd, true);
			unregister();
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
	const guides = snapGuides(canvas);
	const others = snapTargets(canvas, new Set([blockId]));
	const block = canvas.byId.get(blockId);

	const onMove = (move: PointerEvent) => {
		if (move.pointerId !== event.pointerId) return;
		const zoom = canvas.viewport.zoom;
		canvas.resizeBy((move.clientX - start.x) / zoom, (move.clientY - start.y) / zoom);
		// The sides being pulled line up with the blocks around (or the grid) when they come close; Alt lets them go free.
		const current = canvas.resizing;
		const snap = current && block ? snapping(canvas, move.altKey) : null;
		if (!current || !snap || !block) return guides.clear();
		const found = snapResize(current, handle, snap.blocks ? others : [], snap.threshold, snap.grid, MIN_SIZE[block.type]);
		canvas.resizing = { ...found.rect, id: current.id, auto: current.auto };
		guides.set(found.guides);
	};
	const finish = (commit: boolean) => (up: PointerEvent) => {
		if (up.pointerId !== event.pointerId) return;
		guides.clear();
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

/**
 * Resizing a block from its grips, and the snapping a move or a resize shares: what a block lines up with
 * (`snapTargets`) and whether it snaps right now (`snapping`).
 */
import type { ResizeGrip } from "@yard/shared/ui";
import { MIN_SIZE } from "@yard/shared/canvas";
import type { CanvasState } from "./canvas.svelte.ts";
import { framesAround } from "./frames.ts";
import { intersects, type Rect } from "./geometry.ts";
import { canvasSettings, snapGuides } from "./aids.svelte.ts";
import { GRID_PX, SNAP_PX, snapResize } from "./snap.ts";

/** What a dragged or resized block snaps to: the other blocks on screen, in canvas px. */
export function snapTargets(canvas: CanvasState, skip: ReadonlySet<string>): Rect[] {
	const view = canvas.view;
	// What moves along (the members of a frame that moves) is not something to line up with either.
	return canvas.visible
		.filter((block) => !skip.has(block.id) && !(block.parent && framesAround(canvas.byId, block.id).some((id) => skip.has(id))))
		.map((block) => canvas.rectOf(block))
		.filter((rect) => intersects(rect, view));
}

/** How a move or a resize snaps right now, or null when it does not (snapping is off, or Alt is held). */
export function snapping(canvas: CanvasState, alt: boolean): { threshold: number; grid?: number; blocks: boolean } | null {
	const settings = canvasSettings();
	if (alt || (!settings.snap && !settings.gridSnap)) return null;
	return { threshold: SNAP_PX / canvas.viewport.zoom, grid: settings.gridSnap ? GRID_PX : undefined, blocks: settings.snap };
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

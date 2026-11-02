/**
 * The canvas's drawing aids: the settings the toolbar's settings popover
 * edits (grid, snapping, merge distance), saved with the account's
 * preferences, and the snap guides a drag or a resize is showing right now.
 */
/** How the sheet helps with placing: the dotted grid, snapping to blocks and to the grid, how near a note offers to take a block. */
export interface CanvasSettingsValue {
	grid: boolean;
	snap: boolean;
	gridSnap: boolean;
	mergeReach: number;
}
import { MERGE_REACH_PX } from "#lib/editor/block-dnd.svelte.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import type { SnapGuide } from "./snap.ts";

export const CANVAS_DEFAULTS: CanvasSettingsValue = { grid: true, snap: true, gridSnap: false, mergeReach: MERGE_REACH_PX };

/** The canvas settings as they are now: the account's, with the defaults for what it has not set. */
export function canvasSettings(): CanvasSettingsValue {
	return { ...CANVAS_DEFAULTS, ...preferences.value.canvas };
}

/** Changes canvas settings here at once and on the account shortly after. */
export function setCanvasSettings(change: Partial<CanvasSettingsValue>): void {
	preferences.update({ canvas: change });
}

/** The guides one canvas draws while a block is dragged or resized, in canvas px. */
export class SnapGuides {
	guides = $state.raw<SnapGuide[]>([]);

	set(guides: SnapGuide[]): void {
		// Unchanged guides (the common case, frame after frame) cause no redraw.
		if (guides.length === 0 && this.guides.length === 0) return;
		this.guides = guides;
	}

	clear(): void {
		this.set([]);
	}
}

const shown = new WeakMap<CanvasState, SnapGuides>();

/** The snap guides of `canvas`. */
export function snapGuides(canvas: CanvasState): SnapGuides {
	let guides = shown.get(canvas);
	if (!guides) {
		guides = new SnapGuides();
		shown.set(canvas, guides);
	}
	return guides;
}

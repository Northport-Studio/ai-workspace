/**
 * "Show on canvas": the block asked for is remembered until its project's canvas is on screen with that block in it,
 * then selected there and brought into view, once. The canvas page tries again whenever its canvas changes (it
 * syncs, its blocks arrive), so a request made from another page lands when the canvas opens. One request for the
 * whole tab (`canvasFocus`): the page that asked goes, with its project's context, before the canvas page comes.
 */

/** What the canvas lends for this: whether it can show a block now, and showing it (select + pan into view). */
export interface FocusTarget {
	/** The canvas is synced and has this block. */
	canFocus(blockId: string): boolean;
	focus(blockId: string): void;
}

export class CanvasFocus {
	/** The block waiting to be shown, and the project whose canvas it is on; null when nothing is asked for. */
	request = $state.raw<{ project: string; blockId: string } | null>(null);

	/** Remembers the block; shows it at once when `target` (that project's canvas) can. True when it was shown. */
	ask(project: string, blockId: string, target: FocusTarget | null = null): boolean {
		this.request = { project, blockId };
		return this.apply(project, target);
	}

	/** Shows the waiting block on `target`, the canvas of `project`, if it can now, and forgets it. True when it was shown. */
	apply(project: string, target: FocusTarget | null): boolean {
		const req = this.request;
		if (!req || req.project !== project || !target || !target.canFocus(req.blockId)) return false;
		this.request = null;
		target.focus(req.blockId);
		return true;
	}

	clear(): void {
		this.request = null;
	}
}

/** The tab's one "Show on canvas" request. */
export const canvasFocus = new CanvasFocus();

/*
 * "Delete canvas?": asked from a canvas row's ⋯ menu (`session.canvasDelete`), confirmed by `SessionDialogs.svelte`.
 * Plain logic over the few session members it needs, so it is tested without a session.
 */
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export type CanvasDeleteSession = Pick<WorkspaceSession, "canvasDelete" | "toast"> & { sheets: { remove(id: string): Promise<void> } | null };

export const CANVAS_DELETE_BODY = "It is deleted for everyone, with every block on it.";

export interface CanvasDeleteAsk {
	title: string;
	body: string;
	confirmLabel: string;
}

export class CanvasDeleteConfirm {
	/** The delete is on its way: the confirm button spins. */
	removing = $state(false); // ui-state: the confirm's busy spinner
	readonly #session: () => CanvasDeleteSession;

	constructor(session: () => CanvasDeleteSession) {
		this.#session = session;
	}

	/** What the confirm asks, or null when no canvas is being deleted. */
	get current(): CanvasDeleteAsk | null {
		const canvas = this.#session().canvasDelete;
		return canvas ? { title: `Delete "${canvas.title}"?`, body: CANVAS_DELETE_BODY, confirmLabel: "Delete canvas" } : null;
	}

	cancel = (): void => {
		this.#session().canvasDelete = null;
	};

	confirm = async (): Promise<void> => {
		const session = this.#session();
		const canvas = session.canvasDelete;
		if (!canvas || this.removing) return;
		if (!session.sheets) {
			session.toast("The canvas could not be deleted: its project is not loaded.", "error");
			return;
		}
		this.removing = true;
		try {
			await session.sheets.remove(canvas.id);
			session.canvasDelete = null;
			session.toast(`Deleted "${canvas.title}"`);
		} catch (err) {
			session.toast(err instanceof Error ? err.message : "The canvas could not be deleted", "error");
		} finally {
			this.removing = false;
		}
	};
}

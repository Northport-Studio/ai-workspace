/**
 * The canvas of an archived workspace, as it was last stored: one per session, opened once the stored copy is here
 * (opened earlier it would ask a runner for the live document) and read-only.
 */
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { archivedHost } from "./host.ts";

export class ArchivedCanvas {
	canvas = $state.raw<CanvasState | null>(null);

	constructor(private readonly session: WorkspaceSession) {}

	/** Opens the stored canvas until the returned function is called; nothing while the stored copy is not here. */
	use(): (() => void) | undefined {
		if (this.session.snapshot === null) return;
		const state = new CanvasState(archivedHost(this.session.canvasHost));
		this.canvas = state;
		return () => {
			state.destroy();
			if (this.canvas === state) this.canvas = null;
		};
	}
}

const canvases = new WeakMap<WorkspaceSession, ArchivedCanvas>();

/** The archived canvas of this session. */
export function archivedCanvasOf(session: WorkspaceSession): ArchivedCanvas {
	let found = canvases.get(session);
	if (!found) canvases.set(session, (found = new ArchivedCanvas(session)));
	return found;
}

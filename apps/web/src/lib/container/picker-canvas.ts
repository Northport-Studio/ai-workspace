import { docIds } from "@yard/shared/canvas";
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { pickerHost } from "./picker-host.ts";

/** A tab of the workspace (null: its docs) opened to pick blocks from (`pickerHost`): its live document, read only. Destroy it when done. */
export function pickerCanvas(session: WorkspaceSession, sheetId: string | null): CanvasState | null {
	const ws = session.workspace?.id;
	return ws ? new CanvasState(pickerHost(session.canvasHost, docIds.sheet(ws, sheetId))) : null;
}

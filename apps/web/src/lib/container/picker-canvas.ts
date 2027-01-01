import { docIds } from "@yard/shared/canvas";
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
import { pickerHost } from "./picker-host.ts";

/** A tab of the workspace (null: its docs) opened to pick blocks from (`pickerHost`): its live document, read only. Destroy it when done. */
export function pickerCanvas(session: ProjectContext, sheetId: string | null): CanvasState | null {
	const ws = session.project?.id;
	return ws ? new CanvasState(pickerHost(session.canvasHost, docIds.sheet(ws, sheetId))) : null;
}

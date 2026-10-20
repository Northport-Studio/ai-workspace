/**
 * Canvases of a workspace (`canvas_sheet.kind` `canvas`): free-form sheets of blocks, made by people from the
 * Canvases page and by agents with `yard canvas create`, and placed in a doc as `[[canvas:<sheet id>]](title)`.
 */
import { RequestError } from "@yard/shared";
import { docIds, findDoc, placeCanvasInDoc, readDocs, type DocMeta, type PlaceAt } from "@yard/shared/canvas";
import { canvasSheet } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { sheetRoom } from "./sheets.ts";
import type { SheetRow } from "./workspace-scope.ts";

/**
 * Makes a canvas, as `POST /v1/workspaces/{ws}/sheets` does, and has the runner open it, so its directory
 * (`~/workspace/sheets/<id>`) is there for `yard-canvas` at once. The caller has checked that the person may edit the
 * workspace and that `runnerId` is live.
 */
export async function createCanvas(deps: Pick<AppDeps, "db" | "rooms" | "broker">, workspaceId: string, runnerId: string, title: string, userId: string): Promise<SheetRow> {
	const position = await sheetRoom(deps.db, workspaceId, runnerId);
	const [row] = await deps.db.insert(canvasSheet).values({ workspaceId, name: title, position, createdBy: userId, kind: "canvas" }).returning();
	deps.broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });
	await deps.rooms.read(docIds.sheet(workspaceId, row!.id), runnerId, () => null).catch((err) => console.error(JSON.stringify({ tag: "canvas_open_failed", sheetId: row!.id, error: String(err) })));
	return row!;
}

/**
 * Places a canvas in a doc of the workspace, found by id or title, after the section `after` heads (or at the end).
 * Refused with the workspace's doc titles when there is no such doc.
 */
export async function placeCanvas(deps: Pick<AppDeps, "rooms">, workspaceId: string, runnerId: string, canvas: { id: string; title: string }, doc: string, after?: string): Promise<DocMeta> {
	const at: PlaceAt = after?.trim() ? { afterHeading: after } : "end";
	const placed = await deps.rooms.edit(docIds.workspace(workspaceId), runnerId, (ydoc) => {
		const meta = findDoc(ydoc, doc);
		if (meta) placeCanvasInDoc(ydoc, meta.id, canvas, at, "api");
		return { meta, titles: meta ? [] : readDocs(ydoc).map((m) => m.title || "Untitled") };
	});
	if (!placed.meta) throw new RequestError(404, "doc_not_found", `The workspace has no doc ${doc}${placed.titles.length ? ` (its docs: ${placed.titles.slice(0, 20).join(", ")})` : ""}.`);
	return placed.meta;
}

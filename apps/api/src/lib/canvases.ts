/**
 * Canvases on a board (`canvas_sheet.kind` `canvas`): free-form sheets of blocks, made by people in the board's
 * overview and by agents with `yard canvas create`, and placed in a doc as `[[canvas:<sheet id>]](title)`.
 */
import { RequestError } from "@yard/shared";
import { docIds, findDoc, placeCanvasInDoc, readDocs, type DocMeta, type PlaceAt } from "@yard/shared/canvas";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { canvasSheet } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { sheetPrefix, sheetRoom, type BoardRow } from "./sheets.ts";
import type { SheetRow } from "./workspace-scope.ts";

/**
 * The document a board keeps its docs in, and where its files are from the workspace home: its first tab's (the
 * workspace canvas, for the first board). Null for a board with no tab.
 */
export async function boardDocPlace(db: Db, workspaceId: string, board: Pick<BoardRow, "id" | "first">): Promise<{ docId: string; prefix: string } | null> {
	if (board.first) return { docId: docIds.workspace(workspaceId), prefix: "" };
	const [tab] = await db
		.select({ id: canvasSheet.id })
		.from(canvasSheet)
		.where(and(eq(canvasSheet.workspaceId, workspaceId), eq(canvasSheet.boardId, board.id), eq(canvasSheet.kind, "tab")))
		.orderBy(canvasSheet.position, canvasSheet.createdAt)
		.limit(1);
	return tab ? { docId: docIds.sheet(workspaceId, tab.id), prefix: sheetPrefix(tab.id) } : null;
}

/** The document a board keeps its docs in (see `boardDocPlace`). */
export async function boardDocId(db: Db, workspaceId: string, board: Pick<BoardRow, "id" | "first">): Promise<string | null> {
	return (await boardDocPlace(db, workspaceId, board))?.docId ?? null;
}

/**
 * Makes a canvas on `board`, as `POST /v1/workspaces/{ws}/sheets` does with `kind: "canvas"`, and has the runner open
 * it, so its directory (`~/workspace/sheets/<id>`) is there for `yard-canvas` at once. The caller has checked that the
 * person may edit the board and that `runnerId` is live.
 */
export async function createCanvas(deps: Pick<AppDeps, "db" | "rooms" | "broker">, workspaceId: string, runnerId: string, board: Pick<BoardRow, "id">, title: string, userId: string): Promise<SheetRow> {
	const position = await sheetRoom(deps.db, workspaceId, runnerId);
	const [row] = await deps.db.insert(canvasSheet).values({ workspaceId, boardId: board.id, name: title, position, createdBy: userId, kind: "canvas" }).returning();
	deps.broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });
	await deps.rooms.read(docIds.sheet(workspaceId, row!.id), runnerId, () => null).catch((err) => console.error(JSON.stringify({ tag: "canvas_open_failed", sheetId: row!.id, error: String(err) })));
	return row!;
}

/**
 * Places a canvas in a doc of its board, found by id or title, after the section `after` heads (or at the end). Refused
 * with the board's doc titles when there is no such doc.
 */
export async function placeCanvas(deps: Pick<AppDeps, "db" | "rooms">, workspaceId: string, runnerId: string, board: Pick<BoardRow, "id" | "first" | "name">, canvas: { id: string; title: string }, doc: string, after?: string): Promise<DocMeta> {
	const docId = await boardDocId(deps.db, workspaceId, board);
	if (!docId) throw new RequestError(404, "doc_not_found", `The board ${board.name} has no docs.`);
	const at: PlaceAt = after?.trim() ? { afterHeading: after } : "end";
	const placed = await deps.rooms.edit(docId, runnerId, (ydoc) => {
		const meta = findDoc(ydoc, doc);
		if (meta) placeCanvasInDoc(ydoc, meta.id, canvas, at, "api");
		return { meta, titles: meta ? [] : readDocs(ydoc).map((m) => m.title || "Untitled") };
	});
	if (!placed.meta) throw new RequestError(404, "doc_not_found", `The board ${board.name} has no doc ${doc}${placed.titles.length ? ` (its docs: ${placed.titles.slice(0, 20).join(", ")})` : ""}.`);
	return placed.meta;
}

import { parseLiveDocId, ydocMeta } from "@yard/shared/doc";
import { sql } from "drizzle-orm";
import * as Y from "yjs";
import type { AppDeps } from "../deps.ts";
import { canvasMeta, docMeta } from "../db/schema/index.ts";

/** How long a live doc's writing must pause before its row in `doc_meta` / `canvas_meta` is written. */
export const LIVE_META_MS = 2_000;

/** What is copied from a live doc's replica (`doc:ydoc:<ws>:<doc>`) into the database. */
export function liveDocRow(doc: Y.Doc): { title: string; bundle: string | null; stateBytes: number } {
	const meta = ydocMeta(doc);
	const title = meta.get("title");
	// The runner names the bundle (`.yard/docs/<slug>.ydoc`) and says so in the doc's `meta` map.
	const bundle = meta.get("bundle");
	return { title: typeof title === "string" ? title : "", bundle: typeof bundle === "string" ? bundle : null, stateBytes: Y.encodeStateAsUpdate(doc).byteLength };
}

/** The same for a live canvas (`doc:ycanvas:<ws>:<bundle>`): its block count besides. */
export function liveCanvasRow(doc: Y.Doc): { title: string; blocks: number; stateBytes: number } {
	const { title, stateBytes } = liveDocRow(doc);
	return { title, stateBytes, blocks: doc.getMap("blocks").size };
}

/**
 * Keeps `doc_meta` and `canvas_meta` in step with the API's replicas of live docs and canvases (plan A26, A48): once
 * a room's writing pauses, its title and size are upserted. The rows are a copy for lists; the runner's state is the doc.
 */
export function registerLiveDocMeta(deps: Pick<AppDeps, "db" | "rooms">): { flush(roomId: string, runnerId: string): Promise<void> } {
	const pending = new Map<string, ReturnType<typeof setTimeout>>();
	const editors = new Map<string, string>();

	const flush = async (roomId: string, runnerId: string) => {
		const live = parseLiveDocId(roomId);
		if (!live) return;
		const editor = editors.get(roomId) ?? null;
		editors.delete(roomId);
		if (live.kind === "ycanvas") {
			const row = await deps.rooms.read(roomId, runnerId, liveCanvasRow);
			await deps.db
				.insert(canvasMeta)
				.values({ workspaceId: live.workspaceId, bundle: live.id, ...row, updatedBy: editor })
				.onConflictDoUpdate({ target: [canvasMeta.workspaceId, canvasMeta.bundle], set: { ...row, updatedBy: editor, updatedAt: sql`now()` } });
			return;
		}
		const row = await deps.rooms.read(roomId, runnerId, liveDocRow);
		const sheetId = deps.rooms.refOf(roomId)?.sheet ?? null;
		await deps.db
			.insert(docMeta)
			.values({ workspaceId: live.workspaceId, docId: live.id, sheetId, ...row, updatedBy: editor })
			.onConflictDoUpdate({ target: [docMeta.workspaceId, docMeta.docId], set: { sheetId, ...row, updatedBy: editor, updatedAt: sql`now()` } });
	};

	deps.rooms.changed.push((roomId, runnerId, userId) => {
		if (!parseLiveDocId(roomId)) return;
		if (userId) editors.set(roomId, userId);
		clearTimeout(pending.get(roomId));
		const timer = setTimeout(() => {
			pending.delete(roomId);
			void flush(roomId, runnerId).catch((err) => console.error(JSON.stringify({ tag: "live_doc_meta_failed", roomId, error: String(err instanceof Error ? err.message : err) })));
		}, LIVE_META_MS);
		timer.unref?.();
		pending.set(roomId, timer);
	});
	return { flush };
}

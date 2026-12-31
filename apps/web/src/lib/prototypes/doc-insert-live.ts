/**
 * What "Insert into a doc" reads and writes in the app (`DocInsertDeps`): the project's docs from the objects API (the
 * workspace's list for a project whose docs are not bundles yet), and the doc's live document, where the prototype's
 * embed goes at the end of its page.
 */
import type { Block } from "@yard/shared/canvas";
import { docRow, httpDocsIO, libraryRow } from "#lib/library/docs.svelte.ts";
import { liveDoc } from "#lib/realtime/live.ts";
import { appendEmbed, type DocChoice, type PlaceResult } from "./doc-insert.svelte.ts";

/** The project's docs that can be opened by id, by title. */
export async function projectDocs(projectId: string): Promise<DocChoice[]> {
	const objects = (await httpDocsIO.list(projectId).catch(() => [])).filter((o) => !o.deleted && !o.archived);
	const rows = objects.length ? objects.map(docRow) : (await httpDocsIO.library(projectId).catch(() => [])).map((d) => libraryRow(projectId, d));
	return rows
		.filter((r) => !!r.docId && !r.broken)
		.map((r) => ({ id: r.docId, title: r.title || "Untitled" }))
		.sort((a, b) => a.title.localeCompare(b.title));
}

/** Opens the doc's live document, appends the block's embed once it is in step, and leaves it. */
export async function placeInLiveDoc(projectId: string, docId: string, block: Block): Promise<PlaceResult> {
	const live = liveDoc(projectId, docId);
	try {
		await live.provider.whenSynced();
		if (!live.page) return "failed";
		const result = appendEmbed(live.page, block, "prototype-insert");
		// Gives the update a moment to leave before the channel closes.
		if (result === "placed") await new Promise((resolve) => setTimeout(resolve, 150));
		return result;
	} catch {
		return "failed";
	} finally {
		live.destroy();
	}
}

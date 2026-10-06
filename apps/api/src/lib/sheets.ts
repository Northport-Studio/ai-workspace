import { type Block, docIds, getBlock, noteFragmentName, parseDocId, readBlocks } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { Db } from "../db/client.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";
import type { ResolvedMirror } from "@yard/shared/prompt";
import { sheetAccess, workspaceAccess } from "./workspace-scope.ts";

/** What the first sheet (the workspace canvas itself) is called. */
export const FIRST_SHEET_NAME = "Canvas";

/** One sheet as the chat and new projects use it: its document, its name, and where its files are from the workspace home. */
export interface SheetPlace {
	sheetId: string | null;
	docId: string;
	name: string;
	/** "" for the first sheet, `sheets/<id>/` for the others. */
	prefix: string;
}

export const sheetPrefix = (sheetId: string | null) => (sheetId ? `sheets/${sheetId}/` : "");

/**
 * The sheet of `workspaceId` a person works from, when they may open it. The first sheet (null) is the workspace
 * canvas. Null when they may not, or it is not a sheet of that workspace.
 */
export async function sheetPlace(db: Db, userId: string, workspaceId: string, sheetId: string | null): Promise<SheetPlace | null> {
	if (!sheetId) return (await workspaceAccess(db, userId, workspaceId)) ? { sheetId: null, docId: docIds.workspace(workspaceId), name: FIRST_SHEET_NAME, prefix: "" } : null;
	const access = await sheetAccess(db, userId, sheetId);
	if (!access || access.workspace.id !== workspaceId) return null;
	return { sheetId, docId: docIds.sheet(workspaceId, sheetId), name: access.sheet.name, prefix: sheetPrefix(sheetId) };
}

/** The sheet a document id names, when the person may open it. */
export async function placeOfDoc(db: Db, userId: string, workspaceId: string, docId: string): Promise<SheetPlace | null> {
	const ref = parseDocId(docId);
	if (!ref || ref.container || ref.workspaceId !== workspaceId) return null;
	return sheetPlace(db, userId, workspaceId, ref.sheet);
}

/**
 * For a new project: which mirrors still have their source (on a sheet the person may open), and the repositories
 * those sources name. Ids only, so the same for a private workspace, whose runner answers it.
 */
export async function mirrorRepos(db: Db, rooms: DocRooms, runnerId: string, userId: string, workspaceId: string, mirrors: { id: string; source: { doc: string; block: string } }[]): Promise<{ present: Set<string>; repoIds: Set<string> }> {
	const present = new Set<string>();
	const repoIds = new Set<string>();
	const byDoc = new Map<string, typeof mirrors>();
	for (const mirror of mirrors) byDoc.set(mirror.source.doc, [...(byDoc.get(mirror.source.doc) ?? []), mirror]);
	for (const [docId, list] of byDoc) {
		if (!(await placeOfDoc(db, userId, workspaceId, docId))) continue;
		const found = await rooms.run(docId, runnerId, "mirror.repos", { blockIds: list.map((m) => m.source.block) }).catch(() => null);
		if (!found) continue;
		for (const mirror of list) if (found.present.includes(mirror.source.block)) present.add(mirror.id);
		for (const id of found.repoIds) repoIds.add(id);
	}
	return { present, repoIds };
}

/**
 * Reads the sources of mirrors from their own sheets, for the context of a chat message or a new project. Only
 * sheets the person may open are read: a mirror of any other is not in the result, so neither its title nor its
 * content is told. A source that was deleted is left out too.
 */
export async function resolveMirrors(db: Db, rooms: DocRooms, runnerId: string, userId: string, workspaceId: string, mirrors: Extract<Block, { type: "mirror" }>[]): Promise<Map<string, ResolvedMirror>> {
	const out = new Map<string, ResolvedMirror>();
	const places = new Map<string, SheetPlace | null>();
	for (const mirror of mirrors) {
		const docId = mirror.source.doc;
		if (!places.has(docId)) places.set(docId, await placeOfDoc(db, userId, workspaceId, docId));
		const place = places.get(docId);
		if (!place) continue;
		const resolved = await rooms
			.read(docId, runnerId, (doc) => {
				const block = getBlock(doc, mirror.source.block);
				// A mirror of a mirror is not followed: what is shown is always an original.
				if (!block || block.type === "mirror") return null;
				const text = (b: Block) => (b.type === "note" ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null);
				const all = readBlocks(doc);
				const inside = new Set([block.id]);
				const members: { block: Block; noteText: string | null }[] = [];
				for (let grew = true; grew; ) {
					grew = false;
					for (const b of all) {
						if (b.parent && inside.has(b.parent) && !inside.has(b.id) && b.type !== "mirror") {
							inside.add(b.id);
							members.push({ block: b, noteText: text(b) });
							grew = true;
						}
					}
				}
				return { block, noteText: text(block), members };
			})
			.catch(() => null);
		if (resolved) out.set(mirror.id, { ...resolved, prefix: place.prefix, sheet: place.name });
	}
	return out;
}

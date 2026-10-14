import { type Block, docIds, getBlock, hasNoteText, noteFragmentName, parseDocId, readBlocks } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { compareVersions, RequestError } from "@yard/shared";
import { canvasBoard, canvasSheet, container, runner } from "../db/schema/index.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";
import { pinnedOf, type PinnedElsewhere, type ResolvedMirror } from "./chat/context.ts";
import { type BoardRow, sheetAccess, visibleSheets, workspaceAccess } from "./workspace-scope.ts";

/** What the first sheet (the workspace canvas itself) is called. */
export const FIRST_SHEET_NAME = "Canvas";

/** What the first board is called until someone renames it. */
export const FIRST_BOARD_NAME = "Board";

export type { BoardRow };

/** Runners from this version on keep sheets (`DocRef.sheet`, `doc.archive`). An older one would open the workspace canvas instead. */
export const MIN_SHEETS_VERSION = "0.11.0";
export const MAX_SHEETS = 50;
/** Runners from this version on move a board's tabs into docs (`doc.migrateDocs`) and file things for agents (`yard-canvas file`). */
export const MIN_DOCS_VERSION = "0.27.0";

/** What the first tab of the first board (the workspace canvas) is called where people see it, and so the doc it becomes. */
export const FIRST_TAB_TITLE = "Main";

/** Refuses a runner too old to keep docs, with words people can act on. */
export async function requireDocsRunner(db: Db, runnerId: string): Promise<void> {
	const [host] = await db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
	if (!host?.version || compareVersions(host.version, MIN_DOCS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's runner${host?.version ? ` (${host.version})` : ""} is too old for docs. Update it to ${MIN_DOCS_VERSION} or later.`);
}

/** Suggested titles for a doc, from a model's reply: one per line, numbering, bullets and quotes taken off, each once, at most three. */
export function parseDocNames(reply: string): string[] {
	const out: string[] = [];
	for (const raw of reply.split("\n")) {
		const name = raw
			.replace(/^\s*(?:\d+\s*[.):-]|[-*•])\s*/, "")
			.replace(/^(?:title\s*\d*\s*:)\s*/i, "")
			.replace(/\*\*|__|`/g, "")
			.trim()
			.replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, "")
			.replace(/[.;:,]+$/, "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 60)
			.trim();
		if (!name || out.some((n) => n.toLowerCase() === name.toLowerCase())) continue;
		out.push(name);
		if (out.length === 3) break;
	}
	return out;
}

/** The one-shot prompt that names a doc. Its first line tells tooling (and the scripted agent) what kind of call this is. */
export const docNamesPrompt = (text: string): string =>
	["<!-- yard:mode=doc-names -->", "Suggest three short titles (2–5 words) for this document, one per line, nothing else. No numbering, no quotes. Do not call any tools.", "", "<document>", text.trim(), "</document>"].join("\n");

/**
 * What adding a sheet needs, once the workspace is known to be live on `runnerId`: a runner that keeps sheets, the
 * `sheets` directory free, and room for one more. Answers the new sheet's position.
 */
export async function sheetRoom(db: Db, workspaceId: string, runnerId: string): Promise<number> {
	const [host] = await db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
	if (!host?.version || compareVersions(host.version, MIN_SHEETS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's runner${host?.version ? ` (${host.version})` : ""} is too old for sheets. Update it to ${MIN_SHEETS_VERSION} or later.`);
	// `~/sheets` is where sheets live: a project of that name from before sheets would be in the way.
	const [clash] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, "sheets")));
	if (clash) throw new RequestError(409, "sheets_dir_taken", "A project in this workspace is called “sheets”, which is where sheets are kept. Rename or delete that project first.");
	const [{ n, last } = { n: 0, last: -1 }] = await db.select({ n: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${canvasSheet.position}), -1)::int` }).from(canvasSheet).where(eq(canvasSheet.workspaceId, workspaceId));
	if (n >= MAX_SHEETS) throw new RequestError(409, "too_many_sheets", `A workspace can have at most ${MAX_SHEETS + 1} sheets.`);
	return last + 1;
}

/**
 * The boards of a workspace in sidebar order, the first one made on the way when it is not there yet. A sheet from
 * before boards (no `boardId`) gets a board of its own, named after it, so it stays where people left it.
 */
export async function ensureBoards(db: Db, workspaceId: string): Promise<BoardRow[]> {
	let boards = await db.select().from(canvasBoard).where(eq(canvasBoard.workspaceId, workspaceId)).orderBy(canvasBoard.position, canvasBoard.createdAt);
	const orphans = await db.select().from(canvasSheet).where(and(eq(canvasSheet.workspaceId, workspaceId), isNull(canvasSheet.boardId))).orderBy(canvasSheet.position, canvasSheet.createdAt);
	if (boards.some((board) => board.first) && orphans.length === 0) return boards;
	if (!boards.some((board) => board.first)) {
		// Before every other board: it is where the workspace canvas has always been. The partial unique index settles a race.
		await db.update(canvasBoard).set({ position: sql`${canvasBoard.position} + 1` }).where(eq(canvasBoard.workspaceId, workspaceId));
		await db.insert(canvasBoard).values({ workspaceId, name: FIRST_BOARD_NAME, position: 0, first: true }).onConflictDoNothing();
	}
	let next = boards.reduce((max, board) => Math.max(max, board.position + 1), 0) + 1;
	for (const sheet of orphans) {
		const [board] = await db.insert(canvasBoard).values({ workspaceId, name: sheet.name, position: next++, createdBy: sheet.createdBy }).returning();
		const claimed = await db.update(canvasSheet).set({ boardId: board!.id }).where(and(eq(canvasSheet.id, sheet.id), isNull(canvasSheet.boardId))).returning({ id: canvasSheet.id });
		// Another request gave it a board meanwhile.
		if (claimed.length === 0) await db.delete(canvasBoard).where(eq(canvasBoard.id, board!.id));
	}
	boards = await db.select().from(canvasBoard).where(eq(canvasBoard.workspaceId, workspaceId)).orderBy(canvasBoard.position, canvasBoard.createdAt);
	return boards;
}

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

/** The canvas (a `canvas` sheet) of `workspaceId` a person may open, as a place; null when it is not one, is gone, or they may not open it. */
export async function canvasPlace(db: Db, userId: string, workspaceId: string, sheetId: string): Promise<SheetPlace | null> {
	const access = await sheetAccess(db, userId, sheetId);
	if (!access || access.workspace.id !== workspaceId || access.sheet.kind !== "canvas") return null;
	return { sheetId, docId: docIds.sheet(workspaceId, sheetId), name: access.sheet.name, prefix: sheetPrefix(sheetId) };
}

/** A tab as people read it, "Dev, tab Monitors": the tab asked for, or the first tab when it is gone or closed to this person. */
export async function tabLabel(db: Db, userId: string, workspaceId: string, sheetId: string | null): Promise<string> {
	const place = (sheetId ? await sheetPlace(db, userId, workspaceId, sheetId) : null) ?? { sheetId: null, name: FIRST_SHEET_NAME };
	const boards = await ensureBoards(db, workspaceId);
	const [sheet] = place.sheetId ? await db.select({ boardId: canvasSheet.boardId }).from(canvasSheet).where(eq(canvasSheet.id, place.sheetId)) : [];
	const board = place.sheetId ? boards.find((b) => b.id === sheet?.boardId) : boards.find((b) => b.first);
	return `${board?.name ?? "the board"}, tab ${place.name}`;
}

/** The sheet a document id names, when the person may open it. */
export async function placeOfDoc(db: Db, userId: string, workspaceId: string, docId: string): Promise<SheetPlace | null> {
	const ref = parseDocId(docId);
	if (!ref || ref.container || ref.workspaceId !== workspaceId) return null;
	return sheetPlace(db, userId, workspaceId, ref.sheet);
}

/** Every tab of the workspace this person may open, the first one included, except the one whose document is `exceptDocId`. With `board`: only that board's tabs (none for null, a tab whose board is not known). */
export async function otherTabs(db: Db, userId: string, workspaceId: string, exceptDocId: string, board?: BoardPlace | null): Promise<SheetPlace[]> {
	if (board !== undefined) return (board?.tabs ?? []).filter((tab) => tab.docId !== exceptDocId);
	const access = await workspaceAccess(db, userId, workspaceId);
	if (!access) return [];
	const tabs: SheetPlace[] = [
		{ sheetId: null, docId: docIds.workspace(workspaceId), name: FIRST_SHEET_NAME, prefix: "" },
		...(await visibleSheets(db, userId, { workspaceId, role: access.role })).filter(({ sheet }) => sheet.kind !== "canvas").map(({ sheet }) => ({ sheetId: sheet.id, docId: docIds.sheet(workspaceId, sheet.id), name: sheet.name, prefix: sheetPrefix(sheet.id) })),
	];
	return tabs.filter((tab) => tab.docId !== exceptDocId);
}

/** A board as the chat and new projects use it: its name, and the tabs of it a person may open, in order. */
export interface BoardPlace {
	id: string;
	name: string;
	/** The first board, whose first tab is the workspace canvas itself. */
	first: boolean;
	tabs: SheetPlace[];
}

/**
 * The board a tab is on (`sheetId` null: the first tab, on the first board), with the tabs of it this person may open.
 * Null when they may not open the tab. Boards are kept apart: the chat and new projects read pins from this board's
 * tabs only.
 */
export async function boardOfTab(db: Db, userId: string, workspaceId: string, sheetId: string | null): Promise<BoardPlace | null> {
	const access = await workspaceAccess(db, userId, workspaceId);
	if (!access) return null;
	const boards = await ensureBoards(db, workspaceId);
	const sheets = await visibleSheets(db, userId, { workspaceId, role: access.role });
	const boardId = sheetId ? sheets.find(({ sheet }) => sheet.id === sheetId)?.sheet.boardId : boards.find((b) => b.first)?.id;
	const board = boardId ? boards.find((b) => b.id === boardId) : undefined;
	if (!board) return null;
	const tabs: SheetPlace[] = [
		...(board.first ? [{ sheetId: null, docId: docIds.workspace(workspaceId), name: FIRST_SHEET_NAME, prefix: "" }] : []),
		...sheets.filter(({ sheet }) => sheet.boardId === board.id && sheet.kind !== "canvas").map(({ sheet }) => ({ sheetId: sheet.id, docId: docIds.sheet(workspaceId, sheet.id), name: sheet.name, prefix: sheetPrefix(sheet.id) })),
	];
	return { id: board.id, name: board.name, first: board.first, tabs };
}

/**
 * What is pinned on the other tabs this person may open, except the one named by `exceptDocId` (the tab the message
 * was sent from, whose pins its own document gives). With `board`, only that board's tabs: boards are kept apart, so
 * what is pinned on another board stays out of the chat's context and out of a new project. A tab the person may not
 * open, or whose document cannot be read right now, contributes nothing.
 */
export async function pinnedElsewhere(db: Db, rooms: DocRooms, runnerId: string, userId: string, workspaceId: string, exceptDocId: string, board?: BoardPlace | null): Promise<PinnedElsewhere[]> {
	const out: PinnedElsewhere[] = [];
	for (const tab of await otherTabs(db, userId, workspaceId, exceptDocId, board)) {
		const pins = await rooms
			.read(tab.docId, runnerId, (doc) => {
				const text = (b: Block) => (hasNoteText(b) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null);
				return pinnedOf(readBlocks(doc)).map(({ block, members }) => ({ block, noteText: text(block), members: members.map((member) => ({ block: member, noteText: text(member) })) }));
			})
			.catch(() => []);
		if (pins.length) out.push({ sheetId: tab.sheetId, sheet: tab.name, prefix: tab.prefix, pins });
	}
	return out;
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
				const text = (b: Block) => (hasNoteText(b) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null);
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

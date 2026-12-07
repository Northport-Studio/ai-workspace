import { docIds, docsMap } from "@yard/shared/canvas";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { compareVersions, RequestError } from "@yard/shared";
import { canvasSheet, container, runner } from "../db/schema/index.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";
import { sheetAccess, visibleSheets, workspaceAccess } from "./workspace-scope.ts";

/** What the first sheet (the workspace's own document, its docs and library) is called. */
export const FIRST_SHEET_NAME = "Canvas";

/** Runners from this version on keep sheets (`DocRef.sheet`, `doc.archive`). An older one would open the workspace canvas instead. */
export const MIN_SHEETS_VERSION = "0.11.0";
export const MAX_SHEETS = 50;
/** Runners from this version on move a canvas into docs (`doc.migrateDocs`) and file things for agents (`yard-canvas file`). */
export const MIN_DOCS_VERSION = "0.27.0";

/** What the workspace's first canvas is called where people see it, and so the doc it becomes. */
export const FIRST_TAB_TITLE = "Main";

/** Refuses a runner too old to keep docs, with words people can act on. */
export async function requireDocsRunner(db: Db, runnerId: string): Promise<void> {
	const [host] = await db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
	if (!host?.version || compareVersions(host.version, MIN_DOCS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's computer${host?.version ? ` (${host.version})` : ""} is too old for docs. Update it to ${MIN_DOCS_VERSION} or later.`);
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
	if (!host?.version || compareVersions(host.version, MIN_SHEETS_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This workspace's computer${host?.version ? ` (${host.version})` : ""} is too old for sheets. Update it to ${MIN_SHEETS_VERSION} or later.`);
	// `~/sheets` is where sheets live: a project of that name from before sheets would be in the way.
	const [clash] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, "sheets")));
	if (clash) throw new RequestError(409, "sheets_dir_taken", "A project in this workspace is called “sheets”, which is where sheets are kept. Rename or delete that project first.");
	const [{ n, last } = { n: 0, last: -1 }] = await db.select({ n: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${canvasSheet.position}), -1)::int` }).from(canvasSheet).where(eq(canvasSheet.workspaceId, workspaceId));
	if (n >= MAX_SHEETS) throw new RequestError(409, "too_many_sheets", `A workspace can have at most ${MAX_SHEETS + 1} sheets.`);
	return last + 1;
}

/** One sheet as the chat and new projects use it: its document, its name, and where its files are from the workspace home. */
export interface SheetPlace {
	sheetId: string | null;
	docId: string;
	name: string;
	/** "" for the workspace's own document, `sheets/<id>/` for the others. */
	prefix: string;
}

export const sheetPrefix = (sheetId: string | null) => (sheetId ? `sheets/${sheetId}/` : "");

/**
 * The sheet of `workspaceId` a person works from, when they may open it. The first sheet (null) is the workspace's
 * own document. Null when they may not, or it is not a sheet of that workspace.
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

/** A document as people read it: "the workspace's docs", or "the canvas Monitors". One that is gone or closed to this person reads as the docs. */
export async function placeLabel(db: Db, userId: string, workspaceId: string, sheetId: string | null): Promise<string> {
	const place = sheetId ? await sheetPlace(db, userId, workspaceId, sheetId) : null;
	return place?.sheetId ? `the canvas ${place.name}` : "the workspace's docs";
}

/**
 * Every document of docs this person may open (the workspace's own, and the ones kept apart from it), and
 * the investigations from before docs, which posted to a sheet: not the canvases, which are given whole as context,
 * unless `canvases` (the whole workspace as context). Except the one whose document is `exceptDocId`.
 */
export async function otherTabs(db: Db, userId: string, workspaceId: string, exceptDocId: string, opts: { canvases?: boolean } = {}): Promise<SheetPlace[]> {
	const access = await workspaceAccess(db, userId, workspaceId);
	if (!access) return [];
	const tabs: SheetPlace[] = [
		{ sheetId: null, docId: docIds.workspace(workspaceId), name: FIRST_SHEET_NAME, prefix: "" },
		...(await visibleSheets(db, userId, { workspaceId, role: access.role })).filter(({ sheet }) => opts.canvases || sheet.kind !== "canvas").map(({ sheet }) => ({ sheetId: sheet.id, docId: docIds.sheet(workspaceId, sheet.id), name: sheet.name, prefix: sheetPrefix(sheet.id) })),
	];
	return tabs.filter((tab) => tab.docId !== exceptDocId);
}

/**
 * Where the docs of a place are kept: a document of docs kept apart (a sheet of kind `tab`) when `sheetId` names one
 * this person may open, else the workspace's own. Null when they may not open the workspace.
 */
export async function docsPlace(db: Db, userId: string, workspaceId: string, sheetId: string | null): Promise<SheetPlace | null> {
	if (sheetId) {
		const access = await sheetAccess(db, userId, sheetId);
		if (access && access.workspace.id === workspaceId && access.sheet.kind === "tab") return { sheetId, docId: docIds.sheet(workspaceId, sheetId), name: access.sheet.name, prefix: sheetPrefix(sheetId) };
	}
	return sheetPlace(db, userId, workspaceId, null);
}

/**
 * The document a doc is kept in: the workspace's own, else one of its documents of docs kept apart (sheets of kind
 * `tab`), whoever may open it: the caller decides who is told. Null when no document has it or the runner is away.
 */
export async function docHome(db: Db, rooms: DocRooms, runnerId: string, workspaceId: string, docId: string): Promise<{ sheetId: string | null; docId: string; prefix: string } | null> {
	const tabs = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, workspaceId), eq(canvasSheet.kind, "tab")));
	for (const sheetId of [null, ...tabs.map((t) => t.id)]) {
		const store = sheetId ? docIds.sheet(workspaceId, sheetId) : docIds.workspace(workspaceId);
		const has = await rooms.read(store, runnerId, (doc) => docsMap(doc).has(docId)).catch(() => false);
		if (has) return { sheetId, docId: store, prefix: sheetPrefix(sheetId) };
	}
	return null;
}

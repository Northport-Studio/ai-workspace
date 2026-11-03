/**
 * What the overview pages (Docs, Prototypes, Canvases) list: every item of the workspace, each as the row the sidebar
 * shows (`nav`, for its ⋯ menu and drags) and the card the page draws (`card`). Read from the server's library of the
 * workspace (`SheetsState.library`) and from the canvases.
 */
import type { NavDoc, OverviewItem } from "@yard/shared/ui";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { goalDocIds } from "./goal-docs.ts";
import { prototypeHref } from "./nav-items.svelte.ts";
import { tabHref } from "./places.ts";
import { relativeTime } from "./time.ts";

export interface OverviewRow {
	nav: NavDoc;
	card: OverviewItem;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Every doc of the workspace, archived ones last; a goal's goal.md is on its goal's page instead. */
export function docRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const rows: OverviewRow[] = [];
	const goalDocs = goalDocIds(session.goals?.ownDocs);
	for (const doc of session.sheets?.library.docs ?? []) {
		if (goalDocs.has(doc.id)) continue;
		const href = libraryHref(base, doc.sheetId, { doc: doc.id });
		const screen = session.library && session.library.library.host.homeId() === doc.sheetId ? session.library : null;
		const chats = screen?.chats.chatsOn(doc.id).length || undefined;
		const nav: NavDoc = { id: doc.id, title: doc.title, href, icon: "file-text", untitled: doc.untitled, archived: doc.archived, chats, menu: true, sheetId: doc.sheetId };
		const meta = [doc.createdAt ? `created ${relativeTime(doc.createdAt)}` : "", chats ? plural(chats, "chat") : "", doc.archived ? "archived" : ""].filter(Boolean);
		rows.push({ nav, card: { id: doc.id, title: doc.title, href, excerpt: doc.excerpt || "Empty so far.", meta, untitled: doc.untitled, menu: true } });
	}
	return rows.sort((a, b) => Number(!!a.nav.archived) - Number(!!b.nav.archived));
}

/** Every prototype of the workspace with its latest screen as the preview. */
export function prototypeRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const rows: OverviewRow[] = [];
	for (const proto of session.sheets?.library.prototypes ?? []) {
		const href = prototypeHref(base, proto.sheetId, proto.id);
		const nav: NavDoc = { id: proto.id, title: proto.title, href, icon: "monitor", kind: "prototype", archived: proto.archived, menu: true, sheetId: proto.sheetId };
		const meta = [proto.round ? `Round ${proto.round}` : "Not started"];
		rows.push({ nav, card: { id: proto.id, title: proto.title, href, image: proto.image ?? "", meta, menu: true } });
	}
	return rows.filter((row) => !row.nav.archived);
}

/** Every canvas of the workspace: the server sends no preview for a canvas, so its card shows when it changed. */
export function canvasRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const rows: OverviewRow[] = [];
	for (const sheet of session.sheets?.canvases ?? []) {
		if (!sheet.id) continue;
		const href = tabHref(base, sheet.id);
		const title = sheet.name || "Canvas";
		const nav: NavDoc = { id: sheet.id, title, href, icon: "grid", kind: "canvas", menu: true };
		const updated = (sheet as { updatedAt?: string }).updatedAt;
		const meta = updated ? [`updated ${relativeTime(updated)}`] : [];
		rows.push({ nav, card: { id: sheet.id, title, href, excerpt: "Open the canvas to see its blocks.", meta, menu: true } });
	}
	return rows;
}

/**
 * What the overview pages (Docs, Prototypes, Canvases) list: every item of the workspace across boards, each as the
 * row the sidebar shows (`nav`, for its ⋯ menu and drags) and the card the page draws (`card`). Read from what the
 * server says each board holds (`SheetsState.boardItems`) and from the canvases.
 */
import type { NavBoardDoc, OverviewItem } from "@yard/shared/ui";
import { boardHref } from "#lib/board/screen.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { prototypeHref } from "./nav-items.svelte.ts";
import { tabHref } from "./places.ts";
import { relativeTime } from "./time.ts";

export interface OverviewRow {
	board: string;
	nav: NavBoardDoc;
	card: OverviewItem;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Every doc of every board, archived ones last. */
export function docRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const sheets = session.sheets;
	const rows: OverviewRow[] = [];
	for (const held of sheets?.boardItems ?? []) {
		const tab = sheets!.tabsOf(held.boardId)[0];
		const screen = session.board && session.board.board.host.boardId() === held.boardId ? session.board : null;
		for (const doc of held.docs) {
			const href = boardHref(base, tab?.id ?? null, { doc: doc.id });
			const chats = screen?.chats.chatsOn(doc.id).length || undefined;
			const nav: NavBoardDoc = { id: doc.id, title: doc.title, href, icon: "file-text", untitled: doc.untitled, archived: doc.archived, chats, menu: true, board: held.boardId };
			const meta = [doc.createdAt ? `created ${relativeTime(doc.createdAt)}` : "", chats ? plural(chats, "chat") : "", doc.archived ? "archived" : ""].filter(Boolean);
			rows.push({ board: held.boardId, nav, card: { id: doc.id, title: doc.title, href, excerpt: doc.excerpt || "Empty so far.", meta, untitled: doc.untitled, menu: true } });
		}
	}
	return rows.sort((a, b) => Number(!!a.nav.archived) - Number(!!b.nav.archived));
}

/** Every prototype of every board with its latest screen as the preview. */
export function prototypeRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const rows: OverviewRow[] = [];
	for (const held of session.sheets?.boardItems ?? []) {
		for (const proto of held.prototypes) {
			const href = prototypeHref(base, held.boardId, proto.id);
			const nav: NavBoardDoc = { id: proto.id, title: proto.title, href, icon: "monitor", kind: "prototype", archived: proto.archived, menu: true, board: held.boardId };
			const meta = [proto.round ? `Round ${proto.round}` : "Not started"];
			rows.push({ board: held.boardId, nav, card: { id: proto.id, title: proto.title, href, image: proto.image ?? "", meta, menu: true } });
		}
	}
	return rows.filter((row) => !row.nav.archived);
}

/** Every canvas of every board: the server sends no preview for a canvas, so its card shows where it lives and when it changed. */
export function canvasRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const sheets = session.sheets;
	const rows: OverviewRow[] = [];
	for (const board of sheets?.boards ?? []) {
		for (const sheet of sheets!.canvasesOf(board.id)) {
			if (!sheet.id) continue;
			const href = tabHref(base, sheet.id);
			const title = sheet.name || "Canvas";
			const nav: NavBoardDoc = { id: sheet.id, title, href, icon: "grid", kind: "canvas", menu: true, board: board.id };
			const updated = (sheet as { updatedAt?: string }).updatedAt;
			const meta = [board.name, updated ? `updated ${relativeTime(updated)}` : ""].filter(Boolean);
			rows.push({ board: board.id, nav, card: { id: sheet.id, title, href, excerpt: "Open the canvas to see its blocks.", meta, menu: true } });
		}
	}
	return rows;
}

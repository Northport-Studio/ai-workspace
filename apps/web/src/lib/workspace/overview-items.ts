/**
 * What the overview pages (Docs, Prototypes) list: every item of the workspace, each as the row the sidebar
 * shows (`nav`, for its ⋯ menu and drags) and the card the page draws (`card`). Read from the server's library of the
 * workspace (`SheetsState.library`).
 */
import type { NavDoc, OverviewItem } from "@yard/shared/ui";
import { plural } from "@yard/shared";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

import { prototypeHref } from "./nav-items.svelte.ts";
import { relativeTime } from "./time.ts";

export interface OverviewRow {
	nav: NavDoc;
	card: OverviewItem;
}

/** Every doc of the workspace, archived ones last. */
export function docRows(session: WorkspaceSession, base: string): OverviewRow[] {
	const rows: OverviewRow[] = [];
	for (const doc of session.sheets?.library.docs ?? []) {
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

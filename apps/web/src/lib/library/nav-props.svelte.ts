/**
 * What the open library gives the places outside its page: its docs, as the workspace sidebar's tree lists them under
 * the library (`libraryDocsProps`). Built in one place for the sidebar beside the page and a narrow window's drawer.
 */
import type { NavDoc } from "@yard/shared/ui";
import type { LibraryState } from "./library.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";

/** The open library, as the sidebar and other places outside the library page reach it. */
export interface LibraryScreen {
	library: LibraryState;
	chats: DocChatsState;
	/** The library's Uploads page. */
	uploadsHref: string;
	onUploads: boolean;
	/** On another page of the library than its doc page (Uploads, a prototype): opening a doc goes to the doc page. */
	away?: boolean;
	/** Where a prototype opens: its own page. */
	prototypeHref?: (blockId: string) => string;
	/** On a prototype's page: that prototype, shown as open in the Files panel. */
	prototypeId?: string;
}

export interface LibraryDocsProps {
	docs: NavDoc[];
	onadddoc?: () => void;
	ondocrename?: (id: string, title: string) => void;
	ondocarchive?: (id: string, archived: boolean) => void;
	ondocdelete?: (id: string) => void;
	ondoctick: (id: string) => void;
}

/** The open library's docs for the tree: each a link to its doc page, the doc on screen current (none away from the doc page). */
export function libraryDocsProps(screen: LibraryScreen): LibraryDocsProps {
	const { library, chats } = screen;
	const away = screen.onUploads || !!screen.away;
	return {
		docs: library.docs.map((d) => ({
			id: d.id,
			title: d.title || "Untitled",
			href: library.host.href({ doc: d.id }),
			icon: "file-text",
			current: !away && d.id === library.docId,
			untitled: !d.title || d.naming !== "named",
			chats: chats.chatsOn(d.id).length || undefined,
			ticked: library.picked.isDoc(d.id),
			archived: !!d.archived,
			menu: true,
		})),
		onadddoc: library.readOnly ? undefined : () => void library.addDoc(),
		ondocrename: library.readOnly ? undefined : (id, title) => library.rename(id, title),
		ondocarchive: library.readOnly ? undefined : (id, archived) => library.archive(id, archived),
		ondocdelete: library.readOnly
			? undefined
			: (id) => {
					library.deleting = library.docs.find((d) => d.id === id) ?? null;
				},
		ondoctick: (id) => library.picked.toggleDoc(id),
	};
}

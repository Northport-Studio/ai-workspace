/**
 * What the open board gives the places outside its page: its docs, as the workspace sidebar's tree lists them under
 * the board (`boardDocsProps`). Built in one place for the sidebar beside the page and a narrow window's drawer.
 */
import type { NavBoardDoc } from "@yard/shared/ui";
import type { BoardState } from "./board.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";

/** The open board, as the sidebar and other places outside the board page reach it. */
export interface BoardScreen {
	board: BoardState;
	chats: DocChatsState;
	/** The board's Uploads page. */
	uploadsHref: string;
	onUploads: boolean;
	/** On another page of the board than its doc page (Uploads, a prototype): opening a doc goes to the doc page. */
	away?: boolean;
	/** Where a prototype opens: its own page. */
	prototypeHref?: (blockId: string) => string;
	/** On a prototype's page: that prototype, shown as open in the Files panel. */
	prototypeId?: string;
}

export interface BoardDocsProps {
	docs: NavBoardDoc[];
	onadddoc?: () => void;
	ondocrename?: (id: string, title: string) => void;
	ondocarchive?: (id: string, archived: boolean) => void;
	ondocdelete?: (id: string) => void;
	ondoctick: (id: string) => void;
}

/** The open board's docs for the tree: each a link to its doc page, the doc on screen current (none away from the doc page). */
export function boardDocsProps(screen: BoardScreen): BoardDocsProps {
	const { board, chats } = screen;
	const away = screen.onUploads || !!screen.away;
	return {
		docs: board.docs.map((d) => ({
			id: d.id,
			title: d.title || "Untitled",
			href: board.host.href({ doc: d.id }),
			icon: "file-text",
			current: !away && d.id === board.docId,
			untitled: !d.title || d.naming !== "named",
			naming: d.naming !== "named",
			chats: chats.chatsOn(d.id).length || undefined,
			ticked: board.picked.isDoc(d.id),
			archived: !!d.archived,
			menu: true,
		})),
		onadddoc: board.readOnly ? undefined : () => void board.addDoc(),
		ondocrename: board.readOnly ? undefined : (id, title) => board.rename(id, title),
		ondocarchive: board.readOnly ? undefined : (id, archived) => board.archive(id, archived),
		ondocdelete: board.readOnly
			? undefined
			: (id) => {
					board.deleting = board.docs.find((d) => d.id === id) ?? null;
				},
		ondoctick: (id) => board.picked.toggleDoc(id),
	};
}

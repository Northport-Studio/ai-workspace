/**
 * What the open board gives the places outside its page: its docs, as the workspace sidebar's tree lists them under
 * the board (`boardDocsProps`), and its files, as the Files panel inside the board lists them (`boardFilesProps`).
 * Built in one place for the sidebar beside the page, a narrow window's drawer and a phone's sheet.
 */
import { goto } from "$app/navigation";
import type { BoardNavFile, BoardNavGroup, NavBoardDoc } from "@yard/shared/ui";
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

export interface BoardFilesProps {
	board: string;
	query: string;
	onquery: (value: string) => void;
	/** Uploads: how many, how many are new, its newest files, and where its page is. */
	uploads: { count: number; fresh: number; href: string; current?: boolean; files: BoardNavFile[] };
	onuploads: () => void;
	groups: BoardNavGroup[];
	onfold: (groupId: string) => void;
	onfileopen: (id: string) => void;
	onfiletick: (id: string) => void;
	onfiles?: (files: File[]) => void;
	draggable: boolean;
}

/** The open board's files for its Files panel: Uploads first, then the library by kind. */
export function boardFilesProps(screen: BoardScreen): BoardFilesProps {
	const { board } = screen;
	return {
		board: board.host.boardName(),
		query: board.query,
		onquery: (value) => (board.query = value),
		uploads: { count: board.uploads.count, fresh: board.uploads.fresh, href: screen.uploadsHref, current: screen.onUploads, files: board.navUploads() },
		onuploads: () => board.markUploadsSeen(),
		groups: board.navGroups().map((group) => (screen.prototypeId ? { ...group, folded: group.files.some((file) => file.id === screen.prototypeId) ? false : group.folded, files: group.files.map((file) => (file.id === screen.prototypeId ? { ...file, open: true } : file)) } : group)),
		onfold: (id) => board.fold(id),
		onfileopen: (id) => {
			// A prototype is a page of its own; anything else opens beside the chats (from the doc page).
			const href = board.canvas.byId.get(id)?.type === "prototype" ? screen.prototypeHref?.(id) : undefined;
			if (href) void goto(href);
			else board.openFile(id);
		},
		onfiletick: (id) => board.picked.toggleBlock(id),
		onfiles: board.readOnly ? undefined : (files) => board.addFiles(files, "side"),
		draggable: !board.readOnly,
	};
}

/**
 * What a board's side nav (`BoardNav`) is given: the docs with their chats, the library by kind, Uploads. Built in one
 * place for the sidebar beside the page and a phone's drawer.
 */
import { goto } from "$app/navigation";
import type { BoardNavDoc, BoardNavGroup } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { BoardState } from "./board.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";

export interface BoardNavProps {
	workspace: string;
	board: string;
	onback: () => void;
	query: string;
	onquery: (value: string) => void;
	docs: BoardNavDoc[];
	onadddoc?: () => void;
	ondocopen: (id: string) => void;
	ondoctick: (id: string) => void;
	onoverview: () => void;
	overview: boolean;
	ondocrename?: (id: string, title: string) => void;
	ondocarchive?: (id: string, archived: boolean) => void;
	ondocdelete?: (id: string) => void;
	ondocexpand: (id: string) => void;
	onchatopen: (docId: string, chatId: string) => void;
	uploads: { count: number; fresh: number; href: string; current?: boolean };
	onuploads: () => void;
	groups: BoardNavGroup[];
	onfold: (groupId: string) => void;
	onfileopen: (id: string) => void;
	onfiletick: (id: string) => void;
	onfiles?: (files: File[]) => void;
	draggable: boolean;
}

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
	/** On a prototype's page: that prototype, shown as open in the side nav. */
	prototypeId?: string;
}

export function boardNavProps(session: WorkspaceSession, screen: BoardScreen, onback: () => void): BoardNavProps {
	const { board, chats } = screen;
	// Away from the doc page (Uploads, a prototype), no doc is the open one; on a prototype's page, that prototype is.
	const away = screen.onUploads || !!screen.away;
	return {
		workspace: session.workspace?.name ?? "Workspace",
		board: board.host.boardName(),
		onback,
		query: board.query,
		onquery: (value) => (board.query = value),
		docs: board
			.navDocs(
				(docId) =>
					chats.chatsOn(docId).map((chat) => {
						const entry = chats.entry(chat);
						return { id: chat.id, label: entry.label, state: entry.short, working: entry.working, current: chats.active === `chat:${chat.id}` };
					}),
				board.expandedDocs,
			)
			.map((doc) => (away ? { ...doc, open: false } : doc)),
		onadddoc: board.readOnly ? undefined : () => void board.addDoc(),
		ondocopen: (id) => {
			if (screen.onUploads || screen.away) void goto(board.host.href({ doc: id }));
			else board.open(id);
		},
		ondoctick: (id) => board.picked.toggleDoc(id),
		onoverview: () => board.overview(),
		overview: !board.docId && !screen.onUploads && !screen.away,
		ondocrename: board.readOnly ? undefined : (id, title) => board.rename(id, title),
		ondocarchive: board.readOnly ? undefined : (id, archived) => board.archive(id, archived),
		ondocdelete: board.readOnly
			? undefined
			: (id) => {
					board.deleting = board.docs.find((d) => d.id === id) ?? null;
				},
		ondocexpand: (id) => board.toggleDocChats(id),
		onchatopen: (_docId, chatId) => chats.show({ kind: "chat", id: chatId }),
		uploads: { count: board.uploads.count, fresh: board.uploads.fresh, href: screen.uploadsHref, current: screen.onUploads },
		onuploads: () => board.markUploadsSeen(),
		groups: board.navGroups().map((group) => (screen.prototypeId ? { ...group, files: group.files.map((file) => (file.id === screen.prototypeId ? { ...file, open: true } : file)) } : group)),
		onfold: (id) => board.fold(id),
		onfileopen: (id) => {
			// A prototype is a page of its own; anything else opens beside the chats.
			const href = board.canvas.byId.get(id)?.type === "prototype" ? screen.prototypeHref?.(id) : undefined;
			if (href) void goto(href);
			else board.openFile(id);
		},
		onfiletick: (id) => board.picked.toggleBlock(id),
		onfiles: board.readOnly ? undefined : (files) => board.addFiles(files, "side"),
		draggable: !board.readOnly,
	};
}

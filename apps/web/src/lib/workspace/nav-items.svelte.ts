/**
 * The rows under a board in the workspace sidebar, and what their ⋯ menu (`NavItemMenu`) and a drag do with them.
 *
 * - **Groups** (`boardGroups`): Docs (the board's docs), Prototypes (its prototype blocks), Projects (the projects
 *   started from one of its tabs; a project with no tab belongs to the first board) and Research (its
 *   investigations). Docs and prototypes are known for the board on screen, and for a board seen open earlier in
 *   this page's life (`NavTree.known`).
 * - **What a row stands for** is a `WorkRef`: the chip it becomes in the work composer, and the `yard/ref` drag.
 * - **The menu's commands** act through what is open: the work draft (`session.work`), the board on screen and its
 *   chat column (`session.board`), the workspace chat (`session.chat`). A command that needs the board's chat column
 *   goes to the item's board first. What changes a board's own document (rename a prototype, duplicate or tick a
 *   doc, place a reference) is offered only on the board on screen.
 */
import { tick } from "svelte";
import * as Y from "yjs";
import { addDoc, docsMap, pageFragment, updateBlock, type Block, type DocMeta } from "@yard/shared/canvas";
import { setRefDrag, type NavBoardDoc, type NavBoardGroup, type NavItemKind, type NavItemTarget, type WorkRef } from "@yard/shared/ui";
import type { BoardScreen } from "#lib/board/nav-props.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { copyText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "./time.ts";

/** A prototype's own page. */
export const prototypeHref = (base: string, board: string, block: string): string => `${base}/b/${encodeURIComponent(board)}/prototypes/${encodeURIComponent(block)}`;

/** The projects of a board: started from one of its tabs, or (no tab, or a tab gone) on the first board. */
export function projectsOf(session: WorkspaceSession, boardId: string): ContainerDto[] {
	const sheets = session.sheets;
	if (!sheets) return [];
	const board = sheets.boards.find((b) => b.id === boardId);
	return session.containers.filter((container) => {
		const from = container.sourceSheetId ? sheets.byId(container.sourceSheetId) : undefined;
		return from ? from.boardId === boardId : !!board?.first;
	});
}

/** A project as a row: "needs you" in the warning colour while it waits for an answer, a dot while it runs. */
export function projectRow(session: WorkspaceSession, container: ContainerDto, current: boolean): NavBoardDoc {
	return {
		id: container.id,
		title: container.title || container.slug,
		href: session.containerHref(container.slug),
		icon: "layers",
		kind: "project",
		current,
		running: container.agentState === "running",
		note: container.agentState === "awaiting_input" ? { label: "needs you", tone: "warn" } : undefined,
		menu: true,
	};
}

/** The prototypes of a board on screen, as rows. */
export function prototypeRows(screen: BoardScreen, base: string): NavBoardDoc[] {
	const { board } = screen;
	const boardId = board.host.boardId();
	return board.canvas.blocks
		.filter((block) => block.type === "prototype" && !block.archived)
		.map((block) => ({ id: block.id, title: board.titleOf(block) || "Prototype", href: prototypeHref(base, boardId, block.id), icon: "monitor", kind: "prototype", current: screen.prototypeId === block.id, running: !!board.canvas.prototypes.working(block as Extract<Block, { type: "prototype" }>), menu: true }));
}

/** The four groups of a board, each folded or not. `docs` and `prototypes` left out are not known yet. */
export function boardGroups(rows: Record<NavBoardGroup["id"], NavBoardDoc[] | undefined>, folded: (group: NavBoardGroup["id"]) => boolean): NavBoardGroup[] {
	const LABEL: Record<NavBoardGroup["id"], string> = { docs: "Docs", prototypes: "Prototypes", projects: "Projects", research: "Research" };
	return (["docs", "prototypes", "projects", "research"] as const).map((id) => ({ id, label: LABEL[id], items: rows[id], folded: folded(id) }));
}

const kindOf = (item: NavBoardDoc): NavItemKind => item.kind ?? "doc";

/** What the ⋯ menu shows and does for one row. Every command is left out where it cannot act. */
export interface NavItemMenuModel {
	kind: NavItemKind;
	board?: string;
	edited?: string;
	references?: number;
	targets: NavItemTarget[];
	ticked?: boolean;
	archiveLabel?: string;
	onstartwork?: () => void;
	onnewchat?: () => void;
	onopenbeside?: () => void;
	onaddtocomposer?: () => void;
	onmention?: () => void;
	onreference?: (target: NavItemTarget) => void;
	oncopylink: () => void;
	onrename?: () => void;
	onduplicate?: () => void;
	ontick?: () => void;
	onarchive?: () => void;
	ondelete?: () => void;
}

/** Resolves once `read` gives something (the board landed, its doc open), or with null after a while. */
function when<T>(read: () => T | null | undefined, ms = 8000): Promise<T | null> {
	return new Promise((resolve) => {
		let stop: (() => void) | null = null;
		let done = false;
		const finish = (value: T | null) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			queueMicrotask(() => stop?.());
			resolve(value);
		};
		const timer = setTimeout(() => finish(null), ms);
		stop = $effect.root(() => {
			$effect(() => {
				const value = read();
				if (value) finish(value);
			});
		});
		if (done) stop();
	});
}

export class NavItemActions {
	constructor(
		readonly session: WorkspaceSession,
		/** `/<org>/w/<workspace>`. */
		readonly base: string,
		/** Goes somewhere in the workspace (and closes a drawer). */
		readonly navigate: (href: string) => Promise<unknown> | void,
	) {}

	/** The board on screen when it is `boardId`'s doc page (it has the chat column), else null. */
	#screen(boardId: string): BoardScreen | null {
		const screen = this.session.board;
		return screen && !screen.away && !screen.onUploads && screen.board.host.boardId() === boardId ? screen : null;
	}

	/** The board on screen, on any of its pages, when it is `boardId`. */
	#loaded(boardId: string): BoardScreen | null {
		const screen = this.session.board;
		return screen && screen.board.host.boardId() === boardId ? screen : null;
	}

	/** `boardId`'s doc page (on `docId`, when given), going there first when it is not on screen. */
	async #open(boardId: string, href: string, docId?: string): Promise<BoardScreen | null> {
		const ready = () => {
			const screen = this.#screen(boardId);
			return screen && (!docId || screen.board.docId === docId) ? screen : null;
		};
		if (ready()) return ready();
		await this.navigate(href);
		const screen = await when(ready);
		// The column settles on the doc it landed on (its newest chat) before a command changes it.
		await tick();
		return screen;
	}

	/** The address of `boardId`'s first tab, with these search params. */
	#boardHref(boardId: string, params: Record<string, string> = {}): string {
		const tab = this.session.sheets?.tabsOf(boardId)[0];
		const url = new URL(this.base, "http://x");
		if (tab?.id) url.searchParams.set("sheet", tab.id);
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		return `${url.pathname}${url.search}`;
	}

	/** What a row stands for, as a chip of the work composer and on a drag. */
	ref(boardId: string, item: NavBoardDoc): WorkRef {
		return { kind: kindOf(item), id: item.id, label: item.title, boardId };
	}

	/** "@<title> " at the end of the open chat composer: the doc chat column on a doc page, else the workspace chat while it is open. */
	#mentionTarget(): { draft: string; set: (value: string) => void } | null {
		const screen = this.session.board;
		if (screen && !screen.away && !screen.onUploads) {
			const tab = screen.chats.activeTab;
			if (!tab) return { draft: screen.chats.draft, set: (value) => (screen.chats.draft = value) };
			if (tab.kind === "chat") {
				const chat = this.session.chats.controller(tab.id, null);
				return { draft: chat.draft, set: (value) => (chat.draft = value) };
			}
		}
		const chat = this.session.chat;
		if (!chat || this.session.layout.chat === "minimised") return null;
		return { draft: chat.draft, set: (value) => (chat.draft = value) };
	}

	/** Where "Reference in…" can put a row: the docs of the board on screen (the open one first), not the row itself. */
	#targets(item: NavBoardDoc): NavItemTarget[] {
		const screen = this.session.board;
		if (!screen || screen.board.readOnly) return [];
		const { board } = screen;
		const name = board.host.boardName();
		return board.active
			.filter((doc) => doc.id !== item.id)
			.map((doc): NavItemTarget => ({ id: doc.id, title: doc.title || "Untitled", kind: "doc", icon: "file-text", group: doc.id === board.docId && !screen.away && !screen.onUploads ? "Open now" : `On ${name}` }))
			.sort((a, b) => (a.group === "Open now" ? -1 : b.group === "Open now" ? 1 : 0));
	}

	/**
	 * Puts a reference to `item` at the end of the doc `target` of the board on screen: a block of this board as an
	 * embed (`[[block:<id>]](title)`), anything else (a doc, a project, research, another board's prototype) as a link
	 * card to its page.
	 */
	#reference(boardId: string, item: NavBoardDoc, target: string): void {
		const screen = this.session.board;
		if (!screen) return;
		const { board } = screen;
		const title = board.docs.find((doc) => doc.id === target)?.title || "Untitled";
		const sameBoard = board.host.boardId() === boardId;
		const placed = sameBoard && kindOf(item) === "prototype" ? board.place([item.id], "end", target) : this.#link(screen, item, target);
		if (placed) this.session.toast(`Referenced "${item.title}" in "${title}"`);
	}

	#link(screen: BoardScreen, item: NavBoardDoc, target: string): boolean {
		const url = new URL(item.href, window.location.origin).href;
		return screen.board.canvas.editBoard((doc, origin) => {
			const card = new Y.XmlElement("reference");
			card.setAttribute("kind", "link");
			card.setAttribute("target", url);
			card.setAttribute("title", item.title);
			const page = pageFragment(doc, target);
			doc.transact(() => page.insert(page.length, [card]), origin);
		}, "reference");
	}

	/** A copy of a doc of the board on screen, with its page, at the end of its docs. */
	#duplicate(screen: BoardScreen, docId: string): void {
		const { board } = screen;
		const source = board.docs.find((doc) => doc.id === docId);
		if (!source) return;
		let made: string | null = null;
		board.canvas.editBoard((doc, origin, author) => {
			const meta = addDoc(doc, { title: `${source.title || "Untitled"} (copy)`, ...author }, origin);
			const from = pageFragment(doc, docId);
			const to = pageFragment(doc, meta.id);
			doc.transact(() => to.insert(0, from.toArray().map((node) => node.clone() as Y.XmlElement | Y.XmlText)), origin);
			made = meta.id;
		}, "duplicate doc");
		if (made && docsMap(board.canvas.doc).has(made)) board.open(made);
	}

	/** A row's new name, typed in it after "Rename". */
	rename(boardId: string, item: NavBoardDoc, title: string): void {
		const kind = kindOf(item);
		if (kind === "project") {
			void this.session.containerState?.rename(item.id, title);
			return;
		}
		// Research is an investigation's tab: its name is the tab's.
		if (kind === "research") {
			void this.session.sheets?.rename(item.id, title);
			return;
		}
		const apply = (screen: BoardScreen | null) => {
			if (!screen || screen.board.readOnly) return;
			if (kind === "doc") screen.board.rename(item.id, title);
			else if (kind === "prototype") screen.board.canvas.editBoard((doc, origin) => void updateBlock(doc, item.id, { title } as Partial<Block>, origin), "rename");
		};
		// Renamed from Home or another page: the board is opened for it first.
		const screen = this.#loaded(boardId);
		if (screen) apply(screen);
		else void this.#open(boardId, this.#boardHref(boardId)).then(apply);
	}

	/** Puts what a row stands for on a drag: the work composer takes it as a chip. */
	drag(boardId: string, item: NavBoardDoc, event: DragEvent): void {
		setRefDrag(event.dataTransfer, this.ref(boardId, item));
	}

	/** The menu of one row, with `rename` from the sidebar (it types the name in the row). */
	menu(boardId: string, item: NavBoardDoc, rename?: () => void): NavItemMenuModel {
		const session = this.session;
		const kind = kindOf(item);
		const ref = this.ref(boardId, item);
		const boardName = session.sheets?.boards.find((b) => b.id === boardId)?.name;
		const loaded = this.#loaded(boardId);
		const canEdit = !!loaded && !loaded.board.readOnly;
		const work = session.work;
		const mention = this.#mentionTarget();
		const project = kind === "project" ? session.containers.find((c) => c.id === item.id) : undefined;
		const research = kind === "research" ? (session.sheets?.byId(item.id)?.investigation ?? null) : null;
		const doc = kind === "doc" ? loaded?.board.docs.find((d) => d.id === item.id) : undefined;
		// Away from the item's board (on Home, say) its own commands open the board first, then act there.
		const away = !loaded && session.canEdit && (kind === "doc" || kind === "prototype");
		const there = (act: (screen: BoardScreen) => void) => () =>
			void this.#open(boardId, this.#boardHref(boardId)).then((screen) => {
				if (screen && !screen.board.readOnly) act(screen);
			});
		const docThere = (act: (screen: BoardScreen, doc: DocMeta) => void) =>
			there((screen) => {
				const found = screen.board.docs.find((d) => d.id === item.id);
				if (found) act(screen, found);
			});
		const targets = session.canEdit ? this.#targets(item) : [];

		/** The chat column of the item's board: on the doc itself for a doc, else on the board's doc page as it is. */
		const column = () => (kind === "doc" ? this.#open(boardId, this.#boardHref(boardId, { doc: item.id }), item.id) : this.#open(boardId, this.#boardHref(boardId)));
		const mentionIn = (screen: BoardScreen) => {
			const at = `@${item.title} `;
			screen.chats.draft = screen.chats.draft ? `${screen.chats.draft.replace(/\s*$/, " ")}${at}` : at;
		};

		return {
			kind,
			board: boardName,
			edited: project ? relativeTime(project.updatedAt) || undefined : undefined,
			references: kind === "doc" && loaded ? loaded.board.referenced(item.id).length : kind === "prototype" && loaded ? loaded.board.placedIn(item.id).length : undefined,
			targets,
			ticked: item.ticked,
			archiveLabel: kind === "project" ? "Close project" : item.archived ? "Restore" : "Archive",
			onstartwork: work ? () => session.work?.open([ref]) : undefined,
			// A doc's chats are its own: a new one on it. Anything else: a new chat on the board's page, mentioning it.
			onnewchat: () =>
				void column().then((screen) => {
					if (!screen) return;
					screen.chats.newChat();
					if (kind !== "doc") mentionIn(screen);
				}),
			onopenbeside:
				kind === "research" && !research?.chatId
					? undefined
					: () =>
							void (kind === "doc" ? this.#open(boardId, this.#boardHref(boardId)) : column()).then((screen) => {
								if (!screen) return;
								if (kind === "project") return screen.chats.show({ kind: "project", id: item.id });
								if (kind === "prototype") return screen.chats.show({ kind: "block", id: item.id, chatId: null });
								if (kind === "research") return research?.chatId && screen.chats.show({ kind: "chat", id: research.chatId });
								// A doc: its newest chat as a tab beside the doc on screen; with none yet, the doc with a new chat.
								const newest = screen.chats.chatsOn(item.id)[0];
								if (newest) return screen.chats.show({ kind: "chat", id: newest.id });
								void this.#open(boardId, this.#boardHref(boardId, { doc: item.id }), item.id).then((open) => open?.chats.newChat());
							}),
			onaddtocomposer: work?.showing ? () => session.work?.add(ref) : undefined,
			onmention: mention ? () => mention.set(mention.draft ? `${mention.draft.replace(/\s*$/, " ")}@${item.title} ` : `@${item.title} `) : undefined,
			onreference: targets.length ? (target) => this.#reference(boardId, item, target.id) : undefined,
			oncopylink: () => void copyText(new URL(item.href, window.location.origin).href).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error")),
			onrename: (kind === "project" || kind === "research" ? !session.canEdit : !canEdit && !away) ? undefined : rename,
			onduplicate: kind === "doc" && canEdit && doc ? () => this.#duplicate(loaded!, item.id) : kind === "doc" && away ? docThere((screen) => this.#duplicate(screen, item.id)) : undefined,
			ontick: kind === "doc" && !item.archived ? (loaded ? () => loaded.board.picked.toggleDoc(item.id) : away ? docThere((screen) => screen.board.picked.toggleDoc(item.id)) : undefined) : undefined,
			onarchive:
				kind === "doc" && canEdit
					? () => loaded!.board.archive(item.id, !item.archived)
					: kind === "doc" && away
						? docThere((screen) => screen.board.archive(item.id, !item.archived))
						: project && session.canEdit
							? () => session.closeContainer(project.id, project.slug)
							: undefined,
			ondelete:
				kind === "doc" && canEdit && doc
					? () => {
							loaded!.board.deleting = doc;
						}
					: kind === "doc" && away
						? docThere((screen, found) => (screen.board.deleting = found))
						: undefined,
		};
	}
}

/**
 * The rows under a board in the workspace sidebar, and what their ⋯ menu (`NavItemMenu`) and a drag do with them.
 *
 * - **Groups**: Docs, Prototypes, Projects and Research. The sidebar lists each kind across the
 *   workspace's boards. Docs and prototypes are known for the board on screen and for boards
 *   held in the sidebar; projects are the workspace's own and belong to no board.
 * - **What a row stands for** is a `WorkRef`: the chip it becomes in the work composer, and the dragged item.
 * - **The menu's commands** act through what is open: the work draft (`session.work`), the board on screen and its
 *   chat column (`session.board`), the workspace chat (`session.chat`). A command that needs the board's chat column
 *   goes to the item's board first. What changes a board's own document (rename a prototype, duplicate or tick a
 *   doc, place a reference) is offered only on the board on screen.
 */
import { investigationHref, investigationOf } from "./investigations.ts";
import { tabHref } from "./places.ts";
import { tick } from "svelte";
import * as Y from "yjs";
import { addDoc, docsMap, pageFragment, updateBlock, type Block, type DocMeta } from "@yard/shared/canvas";
import { setRefDrag, type NavBoardDoc, type NavItemKind, type NavItemTarget, type StatusTone, type WorkRef } from "@yard/shared/ui";
import { queueCaption } from "#lib/container/merge-queue.ts";
import { holdCanvas, KEEP_MS } from "#lib/board/canvas-hold.ts";
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { BoardScreen } from "#lib/board/nav-props.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { goalStatus, type GoalDto } from "#lib/state/goals.svelte.ts";
import { copyText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "./time.ts";
import { projectStatus } from "./project-groups.ts";
import { projectState } from "./project-card.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { attachTargetOf, closure, routeDrop, type RefGraph } from "./nav-attach.ts";

/** A prototype's own page. */
export const prototypeHref = (base: string, board: string, block: string): string => `${base}/prototypes/${encodeURIComponent(block)}${board === "first" ? "" : `?board=${encodeURIComponent(board)}`}`;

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
		// Where the work stands, so what is left to do reads from the row: "Needs input", "Spec ready", "Push", "Open PR", "Merged", "Done".
		note: queueNote(container) ?? workNote(container),
		card: { kind: "Work", title: container.title || container.slug, project: projectState(container) },
		menu: true,
	};
}

/** A goal's own page. */
export const goalHref = (base: string, goalId: string): string => `${base}/g/${encodeURIComponent(goalId)}`;

const GOAL_TONE = { warning: "warn", info: "info", neutral: "neutral", success: "ok", danger: "danger" } as const satisfies Record<ReturnType<typeof goalStatus>["tone"], StatusTone>;

/** A goal as a row of the Goals section: its title and where it stands ("Needs you", "Paused", "Working", "Goal met"). */
export function goalRow(base: string, goal: GoalDto, current: boolean): NavBoardDoc {
	const status = goalStatus(goal);
	return {
		id: goal.id,
		title: goal.title || "Untitled goal",
		href: goalHref(base, goal.id),
		icon: "target",
		current,
		note: { label: status.label, tone: GOAL_TONE[status.tone] },
	};
}

/** The row's state in a few words: the project's status, with a drafted spec called "Spec ready". */
function workNote(container: ContainerDto): { label: string; tone: StatusTone } {
	const { label, tone, kind } = projectStatus(container);
	return kind === "draft" && container.criteria?.total ? { label: "Spec ready", tone: "info" } : { label, tone };
}

const QUEUE_TONE = { accent: "neutral", amber: "warn", red: "danger" } as const;

/** Where a project is in the merge queue, in a few words at the right of its row. */
function queueNote(container: ContainerDto): NavBoardDoc["note"] {
	const caption = queueCaption(container);
	return caption ? { label: caption.label, tone: QUEUE_TONE[caption.tone] } : undefined;
}

/** The prototypes of a board on screen, as rows. */
export function prototypeRows(screen: BoardScreen, base: string): NavBoardDoc[] {
	const { board } = screen;
	const boardId = board.host.boardId();
	return board.canvas.blocks
		.filter((block) => block.type === "prototype" && !block.archived)
		// Newest first, the same order the server lists a board's prototypes in, so a row does not move when the list is read from the other source.
		.toSorted((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id))
		.map((block) => ({ id: block.id, title: board.titleOf(block) || "Prototype", href: prototypeHref(base, boardId, block.id), icon: "monitor", kind: "prototype", current: screen.prototypeId === block.id, running: !!board.canvas.prototypes.working(block as Extract<Block, { type: "prototype" }>), menu: true }));
}

const kindOf = (item: NavBoardDoc): NavItemKind => item.kind ?? "doc";

/** What the ⋯ menu shows and does for one row. Every command is left out where it cannot act. */
export interface NavItemMenuModel {
	kind: NavItemKind;
	board?: string;
	edited?: string;
	references?: number;
	targets: NavItemTarget[];
	/** "Add to…": the docs and projects it can be attached to; the same action as dropping it on their row. */
	attachTargets?: NavItemTarget[];
	onattach?: (target: NavItemTarget) => void;
	pinned?: boolean;
	onpin?: () => void;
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
		if (item.ref) return item.ref;
		// A project is not on a board: its chip carries none.
		return { kind: kindOf(item), id: item.id, label: item.title, ...(kindOf(item) === "project" ? {} : { boardId }) };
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
	 * embed (`[[block:<id>]](title)`), a canvas or an investigation's tab as a canvas embed (`[[canvas:<id>]](title)`,
	 * `[[research:<id>]](title)`), an investigation that answers in a doc of this board as that doc
	 * (`[[doc:<id>]](title)`), anything else (a doc, a project, another board's prototype) as a link card to its page.
	 */
	#reference(boardId: string, item: NavBoardDoc, target: string): void {
		const screen = this.session.board;
		if (!screen) return;
		const { board } = screen;
		const title = board.docs.find((doc) => doc.id === target)?.title || "Untitled";
		const sameBoard = board.host.boardId() === boardId;
		const repo = kindOf(item) === "repo" ? sourcesOf(this.session.workspace!.id).repos.find((mounted) => mounted.repo.id === item.id)?.repo : undefined;
		const kind = kindOf(item);
		// An investigation that answers in a doc is referenced as that doc (of this board; of another, by a link to it).
		const answeredIn = kind === "research" ? (this.session.sheets?.byId(item.id)?.investigation?.docId ?? null) : null;
		// A canvas, or an investigation's tab from before, is embedded by its sheet id: a row in the doc that quick views it.
		const sheet = answeredIn ? (sameBoard ? { kind: "doc", target: answeredIn, title: item.title } : undefined) : kind === "canvas" || kind === "research" ? { kind, target: item.id, title: item.title } : undefined;
		const placed = repo ? this.#link(screen, item, target, { kind: "repo", target: repo.slug, title: repo.fullName }) : sheet ? this.#link(screen, item, target, sheet) : sameBoard && kind === "prototype" ? board.place([item.id], "end", target) : this.#link(screen, item, target);
		if (placed) this.session.toast(`Referenced "${item.title}" in "${title}"`);
	}

	#link(screen: BoardScreen, item: NavBoardDoc, target: string, as?: { kind: string; target: string; title: string }): boolean {
		const url = as?.target ?? new URL(item.href, window.location.origin).href;
		return screen.board.canvas.editBoard((doc, origin) => {
			const card = new Y.XmlElement("reference");
			card.setAttribute("kind", as?.kind ?? "link");
			card.setAttribute("target", url);
			card.setAttribute("title", as?.title ?? item.title);
			const page = pageFragment(doc, target);
			doc.transact(() => page.insert(page.length, [card]), origin);
		}, "reference");
	}

	/** Where "Add to…" can attach `ref`: the docs of the board on screen and the open projects. */
	#attachTargets(ref: WorkRef): NavItemTarget[] {
		const docs = this.session.board && !this.session.board.board.readOnly ? this.#targets({ id: ref.id } as NavBoardDoc) : [];
		const projects = this.session.containers
			.filter((c) => c.status !== "done")
			.map((c): NavItemTarget => ({ id: c.id, title: c.title || c.slug, kind: "project", icon: "layers", group: "Projects" }));
		return [...docs, ...projects].filter((t) => routeDrop({ kind: t.kind as WorkRef["kind"], id: t.id }, ref) !== "rejected");
	}

	/** The address a dropped ref stands for, for a link card. */
	#hrefOf(ref: WorkRef): string {
		if (ref.kind === "prototype" && ref.boardId) return prototypeHref(this.base, ref.boardId, ref.id);
		if (ref.kind === "project") return this.session.containers.find((c) => c.id === ref.id) ? this.session.containerHref(this.session.containers.find((c) => c.id === ref.id)!.slug) : this.base;
		if (ref.kind === "file") return `${this.base}/files`;
		if (ref.kind === "canvas") return tabHref(this.base, ref.id);
		if (ref.kind === "research") {
			const item = investigationOf(this.session.sheets?.byId(ref.id), this.session.sheets);
			if (item) return investigationHref(this.base, item, this.session.sheets);
		}
		return `${this.base}`;
	}

	/**
	 * Attaches `source` to `target`: the one entry point of a drop on a row and of "Add to…". A doc gets a reference
	 * (an embed of a prototype of its board, a link card for anything else), a project gets the item with everything it
	 * references (once each, cycles included), research a link card. Other pairs are refused with a toast.
	 */
	async attach(target: WorkRef, source: WorkRef): Promise<void> {
		const { session } = this;
		if (!session.canEdit) return;
		const route = routeDrop(target, source);
		if (route === "rejected" || !attachTargetOf(target)) return void session.toast(`${source.label} cannot be added to ${target.label}`, "error");
		if (route === "project") return this.#attachToProject(target, source);
		const item: NavBoardDoc = { id: source.id, title: source.label, href: this.#hrefOf(source), icon: "file-text", kind: source.kind === "doc" || source.kind === "prototype" || source.kind === "project" || source.kind === "research" || source.kind === "canvas" || source.kind === "repo" ? source.kind : "doc" };
		if (target.kind !== "doc") return void session.toast(`Open ${target.label} to place ${source.label} there`);
		const boardId = target.boardId ?? session.sheets?.boards[0]?.id ?? "";
		const screen = await this.#open(boardId, this.#boardHref(boardId));
		if (!screen || screen.board.readOnly) return;
		this.#reference(source.boardId ?? boardId, item, target.id);
	}

	async #attachToProject(target: WorkRef, source: WorkRef): Promise<void> {
		const { session } = this;
		const state = session.containerState;
		const project = session.containers.find((c) => c.id === target.id);
		if (!state || !project) return;
		if (source.kind === "file" && !source.repoId) {
			// A workspace file goes onto the project's canvas as a file block (copied into its uploads).
			const path = source.path ?? source.id;
			const added = await session.files.addToCanvas({ root: { scope: "workspace" }, path }, { canvas: project.slug, quiet: true });
			return void session.toast(added ? `Added ${source.label} to ${target.label}` : `${source.label} could not be added to ${target.label}`, added ? "default" : "error");
		}
		const screen = (source.boardId ? this.#loaded(source.boardId) : null) ?? session.board;
		const board = screen?.board;
		const names = new Map<string, string>();
		let found: { blocks: string[]; repos: string[]; docs: string[]; already: boolean };
		if (source.kind === "repo" || source.kind === "file") {
			const repoId = source.repoId ?? source.id;
			const has = project.repos.some((r) => r.repoId === repoId);
			found = { blocks: [], docs: [], repos: has ? [] : [repoId], already: has };
			names.set(repoId, source.label);
		} else {
			if (!board) return void session.toast("Open the board it is on to attach it", "error");
			const graph: RefGraph = {
				referenced: (doc) => board.referenced(doc),
				placedIn: (block) => board.placedIn(block).map((d) => d.id),
				repoOf: (id) => {
					const b = board.canvas.byId.get(id);
					return b && (b.type === "repo" || b.type === "code") ? b.repoId : null;
				},
			};
			found = closure(graph, { kind: source.kind === "doc" ? "doc" : "block", id: source.id }, { blocks: new Set(project.links), repos: new Set(project.repos.map((r) => r.repoId)) });
			for (const id of found.blocks) {
				const b = board.canvas.byId.get(id);
				if (b) {
					names.set(id, board.titleOf(b));
					if (b.type === "repo" || b.type === "code") names.set(b.repoId, board.titleOf(b));
				}
			}
		}
		if (found.already) return void session.toast(`${source.label} is already attached to ${target.label}`);
		if (found.blocks.length && !(await state.link(project.id, found.blocks, source.sheetId ?? null))) return void session.toast("Could not attach to the project", "error");
		if (found.repos.length && !(await state.attachRepos(project.id, found.repos.map((repoId) => ({ repoId, mode: "readonly" as const }))))) return void session.toast("Could not add the repository to the project", "error");
		const repoNames = found.repos.map((id) => names.get(id) ?? id);
		const parts = [found.blocks.length ? `${found.blocks.length} ${found.blocks.length === 1 ? "block" : "blocks"}` : "", repoNames.length ? `${repoNames.length === 1 ? "repository" : "repositories"} ${repoNames.join(", ")}` : ""].filter(Boolean);
		const mentions = [...found.blocks.map((id) => names.get(id) ?? ""), ...repoNames].filter(Boolean);
		const mention = this.#mentionTarget();
		session.toast(`Added ${parts.join(" and ")} to ${target.label}`, "default", mention && mentions.length ? { label: "Mention in chat", run: () => mention.set(`${mention.draft ? `${mention.draft.replace(/\s*$/, " ")}` : ""}${mentions.map((n) => `@${n}`).join(" ")} `) } : undefined);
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

	/**
	 * Deletes a prototype of a board that is not on screen where the person is (the Prototypes list, Home), without
	 * going to the board: its document is opened in the background, the block deleted, and the document let go. On a
	 * page that shows a canvas (another board's) the document on screen cannot be swapped: the board is opened there.
	 */
	async #deletePrototypeAway(boardId: string, item: NavBoardDoc): Promise<void> {
		const session = this.session;
		const sheets = session.sheets;
		if (session.view === "canvas" || session.board || !sheets) {
			const screen = await this.#open(boardId, this.#boardHref(boardId)).then((open) => (open ? when(() => (open.board.readOnly ? null : open)) : null));
			if (!screen) return void session.toast("The prototype could not be deleted", "error");
			screen.board.deletingPrototype = { id: item.id, title: item.title };
			screen.board.removePrototype(item.id);
			return sheets?.forgetPrototype(item.id);
		}
		const before = session.sheetId;
		// The document opened here announces its own selection to the chat: the page's comes back once it is let go.
		const selection = [...session.selection];
		const view = session.view;
		const sheetId = sheets.tabsOf(boardId)[0]?.id ?? null;
		if (before !== sheetId) session.sheetId = sheetId;
		const docId = session.canvasHost.docId;
		const held = holdCanvas(session.canvasHost, false, () => new CanvasState(session.canvasHost));
		const state = held.state;
		// The index of pins hears this document's edits from this copy only: a second copy on the connection would miss them.
		const unlive = session.pinnedIndex.setLive({ docId, blocks: () => state.blocks, titleOf: (block) => state.titleOf(block), unpin: (ids) => state.setPinned(ids, false), synced: () => state.sync === "synced" });
		try {
			const ready = await when(() => (state.sync === "synced" && !state.readOnly && state.byId.has(item.id) ? state : null));
			if (!ready?.deleteBlocks([item.id])) return void session.toast("The prototype could not be deleted", "error");
			sheets.forgetPrototype(item.id);
			session.toast(`Deleted "${item.title}"`);
		} finally {
			unlive();
			held.release();
			session.setSelection([...selection]);
			// The tab the page had comes back once the document is let go, so its pins are the context again.
			if (before !== sheetId)
				setTimeout(() => {
					if (session.sheetId !== sheetId || session.view !== view) return;
					session.sheetId = before;
					session.setSelection([...selection]);
				}, KEEP_MS + 100);
		}
	}

	/** A row's new name, typed in it after "Rename". */
	rename(boardId: string, item: NavBoardDoc, title: string): void {
		const kind = kindOf(item);
		if (kind === "project") {
			void this.session.containerState?.rename(item.id, title);
			return;
		}
		// Research is an investigation's tab: its name is the tab's.
		if (kind === "research" || kind === "canvas") {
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
			void this.#open(boardId, this.#boardHref(boardId))
				// A board just opened is read-only until its document has synced: wait for it instead of dropping the action.
				.then((screen) => (screen ? when(() => (screen.board.readOnly ? null : screen)) : null))
				.then((screen) => {
					if (screen) act(screen);
				});
		const docThere = (act: (screen: BoardScreen, doc: DocMeta) => void) =>
			there((screen) => {
				const found = screen.board.docs.find((d) => d.id === item.id);
				if (found) act(screen, found);
			});
		const targets = session.canEdit ? this.#targets(item) : [];
		const attachTargets = session.canEdit ? this.#attachTargets(ref) : [];
		const pinnable = session.pins.canPin(ref);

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
			attachTargets,
			onattach: attachTargets.length ? (target) => void this.attach({ kind: target.kind as WorkRef["kind"], id: target.id, label: target.title, boardId: target.group === "Projects" ? undefined : boardId }, ref) : undefined,
			pinned: session.pins.isPinned(ref),
			onpin: pinnable ? () => session.pins.toggle(ref) : undefined,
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
				kind === "repo" || (kind === "research" && !research?.chatId)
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
			onrename: kind === "block" || kind === "file" || kind === "repo" ? undefined : (kind === "project" || kind === "research" || kind === "canvas" ? !session.canEdit : !canEdit && !away) ? undefined : rename,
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
				kind === "canvas" && session.canEdit
					? () => void session.sheets?.remove(item.id)
					: kind === "prototype" && canEdit
						? () => {
								loaded!.board.deletingPrototype = { id: item.id, title: item.title };
							}
						: kind === "prototype" && away
							? () => {
									session.awayPrototypeDelete = { title: item.title, confirm: () => void this.#deletePrototypeAway(boardId, item) };
								}
							: kind === "doc" && canEdit && doc
					? () => {
							loaded!.board.deleting = doc;
						}
					: kind === "doc" && away
						? docThere((screen, found) => (screen.board.deleting = found))
						: undefined,
		};
	}
}

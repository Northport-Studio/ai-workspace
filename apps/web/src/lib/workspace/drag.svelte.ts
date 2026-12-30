/**
 * One drag behaviour for the workspace, on the existing `application/x-yard-item` payload: while anything is dragged it
 * knows what, draws one ghost, finds the target under the pointer and says what a drop will do or why not (`DragLayer`
 * draws that with `DropZone`). Sidebar rows, composers, docs and sheets keep their own drop handling of references;
 * what only this system can do (tabs, the context box, question forms, and words dropped anywhere) it does itself.
 *
 * The same attach is the menu way: Alt+A on anything that carries `data-resource-item`, and Attach in `SelectionMenu`.
 * A right-click on a thing of the workspace (a doc, project, prototype… on Home or anywhere else) opens its rich menu
 * instead, the one its sidebar row has (`NavItemMenu`): what it is, its details, Open in new tab, and "Attach to…"
 * among the rest. A right-click on words (a message, a selection) keeps the plain attach menu.
 */
import { dropRefusal, type AttachTarget } from "./nav-attach.ts";
import { NavItemActions, prototypeHref, type NavItemMenuModel } from "./nav-items.svelte.ts";
import { baseType, blockTypeOf, CONTEXT_ITEM, contextMenuAt, dragCarries, entityOfItem, ITEM_DRAG_TYPE, refsOfItem, resourceView, workRefOfItem, type DragItem, type IconName, type NavDoc, type NavItemKind, type SelectionMenuTarget, type WorkRef } from "@yard/shared/ui";
import type { EntityRef } from "@yard/shared/entity";
import { flatOfEntity } from "@yard/shared/entity";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { SidebarState } from "./sidebar.svelte.ts";

/** What takes a drop, by what is on the page: the first that holds the pointer wins. */
const TARGETS = "[data-drop-target], [data-questions-note], [data-field='box'], [data-tab-strip] [data-tab], [data-nav-doc], [data-doc-body], [data-linked-drop], [data-pin-drop], [data-canvas]";
/** What a tab dragged out of its strip says over a place that takes it as context: it is added, never moved or closed. */
export const TAB_STAYS = "Add as context. The tab stays where it is.";
/** Where references are typed or dropped as words and chips: a pane's rim does not take the drop from them. */
const FIELDS = "[data-field='box'], [data-composer-text], [data-questions-note], input, textarea, [contenteditable='true']";
const ATTACHABLE: readonly string[] = ["doc", "project", "research", "prototype", "canvas"];
/** What is its words, not a thing a composer can list as a chip: it goes into the text. */
const WORDS: readonly string[] = ["text", "message", "file-lines", "url"];
/** What a project does not hold as context: it is named in its chat with a link. */
const LINKED: readonly string[] = ["chat", "monitor", "stat", "goal", "upload"];
const FROM_OS = "Files from your computer go on a chat, your context, a doc or Files";
const FOREIGN = "This belongs to another workspace, and nothing crosses workspaces.";
/** Sidebar sections whose rows are put in order by dragging them within the section (`Sidebar`'s `onrowmove`, Pinned). */
const ORDERED_SECTIONS: readonly string[] = ["active", "pinned"];
/** Carried on every drag as a type of its own: a type can be read while dragging, the data only at the drop. */
const WORKSPACE_TYPE = "application/x-yard-workspace+";
/** What has a rich menu on a right-click: the kinds a sidebar row stands for. */
const MENU_KINDS: Partial<Record<string, NavItemKind>> = { doc: "doc", prototype: "prototype", project: "project", research: "research", canvas: "canvas", block: "block", file: "file", repo: "repo" };
/** The icon its sidebar row has; other kinds take their resource's. */
const ICONS: Partial<Record<NavItemKind, IconName>> = { doc: "file-text", prototype: "monitor", project: "layers", research: "search", canvas: "grid" };

/** A right-click's rich menu: the row it stands for and what its menu shows and does. */
export interface RichMenu {
	nav: NavDoc;
	model: NavItemMenuModel;
}

export interface DropVerdict {
	/** Where on the page, for the layer. */
	rect: { left: number; top: number; width: number; height: number };
	label: string;
	refusal: string | null;
	/** This system does the drop; else the target's own handler does. */
	mine: boolean;
	/** A sidebar row or a tab: it is marked in place, with its words beside it, so its neighbours stay in sight. */
	row?: boolean;
	run?: () => void | Promise<void>;
	/** A split pane's drop (`layout.svelte.ts`): an edge or the line between two panes, drawn by `PaneDropZone`. */
	pane?: { kind: "edge" | "between" | "middle" | "strip"; side?: "left" | "right" | "top" | "bottom"; axis?: "x" | "y"; rim?: boolean };
}

/** What a split-pane layout is asked when nothing else on the page takes the drop. */
export interface PaneDropAsk {
	items: readonly DragItem[];
	target: Element | null;
	x: number;
	y: number;
	/** The key of the tab being dragged, when it comes from a tab strip. */
	fromTab: string | null;
	/** The address of a plain link being dragged (a place in the sidebar, a view link on a page), when nothing else is. */
	link: string | null;
	/** What that link says. */
	linkLabel: string | null;
}

export interface SelectionOffer {
	ref: EntityRef;
	about: string;
	x: number;
	y: number;
	/** The selection in words, as it goes into a message. */
	quote: string;
	/** The address that opens it. */
	link: string;
}

const isWords = (item: DragItem): boolean => WORDS.includes(baseType(item.type));

/** How an item reads in a message: its words, or a link to it. */
export function quoteOf(item: DragItem): string {
	const text = item.data?.text;
	if (typeof text === "string" && text) return text;
	if (baseType(item.type) === "url") return `[${item.label}](${item.id})`;
	const href = item.data?.href;
	return typeof href === "string" ? `[${item.label}](${href})` : item.label;
}

/** Text put into a field as if typed, after what is there. */
function typeInto(field: HTMLTextAreaElement | HTMLInputElement, text: string): void {
	field.value = field.value ? `${field.value.trimEnd()}\n\n${text}` : text;
	field.dispatchEvent(new Event("input", { bubbles: true }));
	field.focus();
}

export class DragSystem {
	#session: WorkspaceSession;
	#sidebar: () => SidebarState | null;
	#go: (href: string) => Promise<unknown>;
	#base: () => string;
	#ghost: HTMLElement | null = null;
	#fromStrip = false;
	/** The sidebar section a dragged row is listed in; null for a drag from anywhere else. */
	#fromSection: string | null = null;
	#fromTab: string | null = null;
	#fromLink: { href: string; label: string } | null = null;
	/** Split panes: a drop near a pane's edge, on the line between panes, in a pane or on its strip. */
	panes: ((ask: PaneDropAsk) => DropVerdict | null) | null = null;

	#paneVerdict(event: DragEvent): DropVerdict | null {
		if (!this.items || !this.panes) return null;
		return this.panes({ items: this.items, target: event.target as Element | null, x: event.clientX, y: event.clientY, fromTab: this.#fromTab, link: this.#fromLink?.href ?? null, linkLabel: this.#fromLink?.label ?? null });
	}

	/**
	 * What a drop here does: the rim of a pane always splits it (a new column or row), also over a doc or a canvas with
	 * drops of their own, but not over a field a reference is typed or dropped into; else the target under the pointer,
	 * else the panes.
	 */
	#verdictAt(event: DragEvent): DropVerdict | null {
		const target = event.target as Element | null;
		const pane = this.#paneVerdict(event);
		if (pane?.pane?.rim && !target?.closest?.(FIELDS)) return pane;
		return (this.items?.length !== 0 ? this.verdictFor(target) : null) ?? pane;
	}

	/** What is being dragged; `files` when it comes from the computer. */
	items = $state.raw<DragItem[] | null>(null);
	files = $state(false);
	verdict = $state.raw<DropVerdict | null>(null);
	/**
	 * The menu way: what to attach and where the menu opens. `rich` on a right-click: the thing's own menu when it has
	 * one (`richMenu`), with `href`, the address of the link it was right-clicked on, for Open in new tab.
	 */
	attaching = $state.raw<{ items: DragItem[]; x: number; y: number; rich?: boolean; href?: string } | null>(null);
	#actions: NavItemActions | null = null;
	selection = $state.raw<SelectionOffer | null>(null);

	constructor(session: WorkspaceSession, sidebar: () => SidebarState | null, base: () => string, go: (href: string) => Promise<unknown>) {
		this.#session = session;
		this.#sidebar = sidebar;
		this.#base = base;
		this.#go = go;
	}

	get dragging(): boolean {
		return !!this.items || this.files;
	}

	/** Where a menu can attach: the context box and the open projects. */
	get targets(): SelectionMenuTarget[] {
		const session = this.#session;
		return [...(session.canEdit && session.work ? [{ id: "context", label: "Your context", icon: "paperclip" as const }] : []), ...session.containers.filter((c) => c.status !== "done").map((c) => ({ id: c.id, label: c.title || c.slug, icon: "layers" as const }))];
	}

	// ── The drop ────────────────────────────────────────────────────────
	#hrefOf(kind: string, id: string): string | null {
		const base = this.#base();
		if (kind === "project") {
			const found = this.#session.containers.find((c) => c.id === id || c.slug === id);
			return found ? `${base}/c/${encodeURIComponent(found.slug)}` : null;
		}
		if (kind === "doc") return `${base}/docs/${encodeURIComponent(id)}`;
		if (kind === "canvas") return `${base}/canvases/${encodeURIComponent(id)}`;
		return null;
	}

	/** Words go into the chat of what they were dropped on: it is opened, and they wait there unsent. */
	async #quoteIn(href: string, text: string): Promise<void> {
		await this.#go(href);
		for (let i = 0; i < 80; i++) {
			const field = document.querySelector<HTMLTextAreaElement>("[data-content-frame] [data-composer-text]");
			if (field) return typeInto(field, text);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		this.#session.toast("Its chat did not open, so the text was not added.", "error");
	}

	/** The start box is on Home. */
	async #toStartBox(): Promise<void> {
		if (window.location.pathname !== this.#base()) await this.#go(this.#base());
	}

	/** Into the context box: nothing moves; what is in it shows above New project and in the overview's composer. */
	async #toContext(items: readonly DragItem[], files: readonly File[]): Promise<void> {
		const work = this.#session.work;
		if (!work) return;
		const refs = items.flatMap((item) => (isWords(item) ? [] : refsOfItem(item)));
		const quotes = items.filter((item) => isWords(item) || !refsOfItem(item).length).map((item) => ({ label: item.label, text: quoteOf(item) }));
		work.gather(refs, quotes, [...files]);
	}

	/** Puts items on a project, a doc or anything else of the sidebar: no question asked, the workspace is the access scope. */
	async #attach(kind: string, id: string, items: readonly DragItem[]): Promise<void> {
		const sidebar = this.#sidebar();
		const quoted: string[] = [];
		for (const item of items) {
			// The context box on a doc: one group of its references, as a drop into the doc makes.
			if (kind === "doc" && baseType(item.type) === CONTEXT_ITEM && sidebar) {
				await sidebar.items.attachGroup(sidebar.items.targetRef("doc", id), refsOfItem(item));
				continue;
			}
			// The context box's grip carries every ref it held: each is attached as if dropped alone.
			const refs = refsOfItem(item);
			if (!refs.length || isWords(item) || LINKED.includes(baseType(item.type))) quoted.push(quoteOf(item));
			else for (const ref of refs) await sidebar?.drop({ id, title: "", href: "", kind: kind as AttachTarget, icon: "file" }, ref);
		}
		const href = this.#hrefOf(kind, id);
		if (quoted.length && href) await this.#quoteIn(href, quoted.join("\n\n"));
	}

	/** The verdict for what is under the pointer, or null where nothing takes a drop. */
	verdictFor(target: Element | null): DropVerdict | null {
		const el = target?.closest(TARGETS);
		if (!el) return null;
		const box = el.getBoundingClientRect();
		const rect = { left: box.left, top: box.top, width: box.width, height: box.height };
		const items = this.items ?? [];
		const htmlEl = el as HTMLElement;
		const files = this.files;

		const tab = this.#fromStrip && !files;
		if (htmlEl.dataset.dropTarget === "context") return { rect, label: tab ? TAB_STAYS : "Drop to add to your context", refusal: null, mine: !files, run: () => void this.#toContext(items, []) };
		if (htmlEl.hasAttribute("data-questions-note")) {
			if (files) return { rect, label: "Drop to add to your answer", refusal: null, mine: false };
			return { rect, label: "Drop to add to your answer", refusal: null, mine: true, run: () => {
				const field = htmlEl.querySelector("textarea");
				if (field) typeInto(field, items.map(quoteOf).join("\n\n"));
			} };
		}
		if (htmlEl.dataset.field === "box") {
			if (htmlEl.querySelector("textarea[disabled]")) return { rect, label: "", refusal: "This chat is not taking anything right now", mine: false };
			if (files) return { rect, label: "Drop to attach to this chat", refusal: null, mine: false };
			const words = items.filter((item) => isWords(item) || !refsOfItem(item).length);
			if (words.length === items.length) return { rect, label: "Drop to quote in this chat", refusal: null, mine: true, run: () => {
				const field = htmlEl.querySelector<HTMLTextAreaElement>("[data-composer-text]");
				if (field) typeInto(field, words.map(quoteOf).join("\n\n"));
			} };
			return { rect, label: tab ? TAB_STAYS : "Drop to attach to this chat", refusal: null, mine: false };
		}
		if (htmlEl.hasAttribute("data-doc-body")) {
			if (htmlEl.closest("[data-read-only]")) return { rect, label: "", refusal: "This doc cannot be edited", mine: false };
			return { rect, label: tab ? TAB_STAYS : files ? "Drop to add to this doc" : "Drop to reference in this doc", refusal: null, mine: false };
		}
		// A task's, a cycle's (or anything's) Linked panel: it attaches what is dropped itself.
		if (htmlEl.hasAttribute("data-linked-drop")) return { rect, label: tab ? TAB_STAYS : "Drop to attach here", refusal: null, mine: false };
		if (htmlEl.hasAttribute("data-canvas")) return { rect, label: "Drop to place on this sheet", refusal: null, mine: false };
		// The Pinned page's grid: it pins what is dropped, or puts a pin in its place, itself (not opened in the pane).
		if (htmlEl.hasAttribute("data-pin-drop")) return { rect, label: tab ? TAB_STAYS : "Drop to pin here", refusal: null, mine: false };

		// A tab, or a row of the sidebar.
		const isTab = htmlEl.hasAttribute("data-tab");
		const kind = isTab ? htmlEl.dataset.tabKind : htmlEl.dataset.navKind;
		// A row of Recents is `recent:<id>` (the same thing may be a row of Projects too): it stands for `<id>`.
		const id = isTab ? htmlEl.dataset.tabTarget : htmlEl.dataset.navDoc?.replace(/^recent:/, "");
		// A row of a tree, a tab dragged along its strip: not a place to drop.
		if (!isTab && (!kind || !ATTACHABLE.includes(kind))) return null;
		if (isTab && this.#fromStrip) return null;
		// A sidebar row over Pinned, or over its own Active or Pinned: the sidebar pins it or puts it in place there (or
		// attaches it to a row that takes it) and draws that itself, so a row that does not take it is never refused.
		const over = isTab ? null : htmlEl.closest("[data-sidebar-section]")?.getAttribute("data-sidebar-section");
		if (this.#fromSection && over && (over === "pinned" || (over === this.#fromSection && ORDERED_SECTIONS.includes(over)))) return null;
		const title = htmlEl.textContent?.trim() || "this";
		if (!kind || !id || !ATTACHABLE.includes(kind)) return { rect, row: true, label: "", refusal: `${title} takes nothing dropped on it`, mine: isTab };
		if (files) return { rect, row: true, label: "", refusal: FROM_OS, mine: isTab };
		for (const item of items) {
			if (isWords(item) || LINKED.includes(baseType(item.type))) continue;
			for (const ref of refsOfItem(item)) {
				const refusal = dropRefusal({ kind: kind as WorkRef["kind"], id }, ref);
				if (refusal) return { rect, row: true, label: "", refusal, mine: isTab };
			}
		}
		const quoting = items.every((item) => isWords(item) || !refsOfItem(item).length || LINKED.includes(baseType(item.type)));
		// The whole context on a row: the drag system attaches each of its refs.
		if (items.some((item) => baseType(item.type) === CONTEXT_ITEM)) return { rect, row: true, label: `Drop to attach your context to ${title}`, refusal: null, mine: true, run: () => this.#attach(kind, id, items) };
		const label = quoting ? `Drop to quote in ${title}` : `Drop to attach to ${title}`;
		return { rect, row: true, label, refusal: null, mine: isTab || quoting, run: () => this.#attach(kind, id, items) };
	}

	// ── The menu way ────────────────────────────────────────────────────
	async attachTo(target: SelectionMenuTarget, items: readonly DragItem[]): Promise<void> {
		this.attaching = null;
		if (target.id === "context") return this.#toContext(items, []);
		await this.#attach("project", target.id, items);
	}

	/**
	 * The rich menu of what was right-clicked: one thing of the workspace that a sidebar row could stand for, with the
	 * address it opens at. Null for words, several things, or a kind with no such menu: those keep the attach menu.
	 */
	richMenu(): RichMenu | null {
		const at = this.attaching;
		if (!at?.rich || at.items.length !== 1) return null;
		const item = at.items[0]!;
		const kind = blockTypeOf(item) === "prototype" ? "prototype" : MENU_KINDS[baseType(item.type)];
		const found = kind ? workRefOfItem(item) : null;
		if (!kind || !found || isWords(item)) return null;
		// A project may be named by its slug (Home's rows): the menu acts on its id.
		const project = kind === "project" ? this.#session.containers.find((c) => c.id === item.id || c.slug === item.id) : undefined;
		const ref = project ? { ...found, id: project.id } : found;
		const data = item.data?.href;
		const own = kind === "prototype" ? prototypeHref(this.#base(), item.source.sheetId ?? null, item.id) : this.#hrefOf(kind, item.id);
		const href = at.href ?? (typeof data === "string" ? data : null) ?? own ?? undefined;
		const entity = entityOfItem(item);
		const nav: NavDoc = {
			id: ref.id,
			title: item.label,
			href: href ?? "",
			icon: ICONS[kind] ?? (entity ? resourceView(entity, item.label).icon : "file"),
			kind,
			// A prototype is a block of the document it is kept in: the menu names it by that document.
			...(kind === "prototype" ? { sheetId: item.source.sheetId ?? null } : { ref }),
		};
		const actions = this.#sidebar()?.items ?? (this.#actions ??= new NavItemActions(this.#session, this.#base(), this.#go));
		return { nav, model: actions.menu(nav) };
	}

	#itemsAt(el: Element | null): DragItem[] | null {
		const raw = el?.closest("[data-resource-item]")?.getAttribute("data-resource-item");
		if (!raw) return null;
		try {
			return [JSON.parse(raw) as DragItem];
		} catch {
			return null;
		}
	}

	// ── A selection ─────────────────────────────────────────────────────
	/** Keeps the corner it opens at on screen. */
	offer(offer: SelectionOffer): void {
		const x = Math.max(8, Math.min(offer.x, window.innerWidth - 348));
		const y = Math.max(8, Math.min(offer.y, window.innerHeight - 320));
		this.selection = { ...offer, x, y };
	}

	closeSelection(): void {
		this.selection = null;
	}

	#itemOfSelection(offer: SelectionOffer): DragItem {
		const flat = flatOfEntity(offer.ref);
		return { type: offer.ref.kind, id: offer.ref.id, label: offer.ref.label ?? "Selection", source: { ...(flat.repoId ? { repoId: flat.repoId } : {}), ...(flat.path ? { path: flat.path } : {}) }, data: { text: offer.quote, href: offer.link, ...(offer.ref.repo?.lines ? { lines: offer.ref.repo.lines } : {}), ...(offer.ref.repo?.ref ? { ref: offer.ref.repo.ref } : {}) } };
	}

	/** A question about a selection opens a chat on what it is in: the doc's own chat, else a project of its own that has it. */
	ask(question: string): void {
		const offer = this.selection;
		this.selection = null;
		if (offer) void this.#askOn(question, offer);
	}

	async #askOn(question: string, offer: SelectionOffer): Promise<void> {
		const session = this.#session;
		const text = question ? `${question}\n\n${offer.quote}` : offer.quote;
		const doc = /\/docs\/([^/?#]+)/.exec(offer.link)?.[1];
		if (doc) {
			await this.#go(offer.link);
			for (let i = 0; i < 100; i++) {
				const screen = session.library;
				if (screen && screen.library.docId === decodeURIComponent(doc)) {
					const chatId = await screen.chats.chatForAsk(true);
					if (!chatId) break;
					screen.chats.markStarting(chatId, true);
					const home = screen.library.host.homeId();
					if (await session.chats.controller(chatId, null).send(text, { docId: screen.library.docId!, ...(home ? { sheetId: home } : {}), attachments: [] })) return;
					screen.chats.markStarting(chatId, false);
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			return session.toast("The doc's chat did not open, so the question was not asked.", "error");
		}
		const work = session.work;
		if (!work) return;
		await this.#toStartBox();
		work.start({ mode: "work", specFirst: false, text });
		await work.send();
	}
	startFrom(): void {
		const offer = this.selection;
		this.selection = null;
		if (offer) void this.#toStartBox().then(() => this.#session.work?.start({ mode: "work", text: offer.quote }));
	}
	attachSelection(target: SelectionMenuTarget): void {
		const offer = this.selection;
		this.selection = null;
		if (offer) void this.attachTo(target, [this.#itemOfSelection(offer)]);
	}
	async copySelection(): Promise<void> {
		const offer = this.selection;
		this.selection = null;
		if (!offer) return;
		try {
			await navigator.clipboard.writeText(new URL(offer.link, window.location.origin).href);
			this.#session.toast("Reference copied");
		} catch {
			this.#session.toast("The browser would not let the reference be copied.", "error");
		}
	}

	/** Selected text in a doc, when the button comes up: offers what to do with it. */
	#docSelection(event: MouseEvent): void {
		const selection = document.getSelection();
		const target = event.target as Element | null;
		// The menu's own presses, and a file's lines, which are Monaco's and not the page's selection.
		if (target?.closest("[data-selection-menu], [data-file-body]")) return;
		if (!selection || selection.isCollapsed || !selection.anchorNode) return this.closeSelection();
		const anchor = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement;
		if (!anchor?.closest("[data-doc-body]")) return;
		const text = selection.toString().trim();
		if (!text) return;
		const path = window.location.pathname;
		const doc = /\/docs\/([^/]+)/.exec(path)?.[1] ?? "doc";
		const label = text.length > 32 ? `${text.slice(0, 32)}…` : text;
		const box = selection.getRangeAt(0).getBoundingClientRect();
		this.offer({ ref: { kind: "message", id: `${doc}#${text.length}:${text.slice(0, 24)}`, label }, about: "this", x: box.left, y: box.bottom + 8, quote: text.split("\n").map((line) => `> ${line}`).join("\n"), link: `${path}${window.location.search}` });
	}

	// ── The events ──────────────────────────────────────────────────────
	#start = (event: DragEvent): void => {
		const data = event.dataTransfer;
		const target = event.target as Element | null;
		this.closeAttach();
		this.#fromStrip = !!target?.closest?.("[data-tab-strip]");
		this.#fromTab = target?.closest?.("[data-tab-strip] [data-tab]")?.getAttribute("data-tab") ?? null;
		this.#fromLink = null;
		this.#fromSection = (target?.closest?.("[data-nav-doc]") && target.closest("[data-sidebar-section]")?.getAttribute("data-sidebar-section")) || null;
		let items: DragItem[] = [];
		const offer = this.selection;
		if (offer && target?.closest?.("[data-selection-menu]")) {
			items = [this.#itemOfSelection(offer)];
			data?.setData(ITEM_DRAG_TYPE, JSON.stringify(items));
			data?.setData("text/plain", offer.quote);
			if (data) data.effectAllowed = "copyLink";
		} else {
			try {
				items = JSON.parse(data?.getData(ITEM_DRAG_TYPE) || "[]") as DragItem[];
			} catch {
				items = [];
			}
			// Words from a doc or a message: known here only, so the doc's own move of its text is left alone.
			const selected = document.getSelection();
			if (!items.length && selected && !selected.isCollapsed && target?.closest?.("[data-doc-body], .chat-md, [data-chat-message]")) {
				const text = selected.toString().trim();
				if (text) items = [{ type: "text", id: `selection:${text.length}`, label: text.slice(0, 32), source: {}, data: { text: text.split("\n").map((line) => `> ${line}`).join("\n") } }];
			}
			const words = items[0]?.data?.text;
			if (typeof words === "string" && data?.getData(ITEM_DRAG_TYPE)) data.setData("text/plain", words);
		}
		if (!items.length && this.#fromTab && this.panes) {
			// A tab with no reference of its own (Inbox, Search…): it can still go to another pane, nowhere else.
			document.documentElement.dataset.dragLayer = "";
			this.items = [];
			return;
		}
		// A plain link to a screen of the workspace (a place in the sidebar, a view link on any page): it opens in a pane.
		// A page that cancelled the drag (the canvas moving a block) gets no dragend, so nothing is marked for it.
		const anchor = !items.length && this.panes && !event.defaultPrevented ? target?.closest?.("a[href]") : null;
		const here = location.pathname.split("/").slice(0, 4).join("/");
		if (anchor instanceof HTMLAnchorElement && anchor.origin === location.origin && anchor.pathname.startsWith(`${here}/`) && !anchor.closest("[data-doc-body]")) {
			this.#fromLink = { href: `${anchor.pathname}${anchor.search}`, label: anchor.textContent?.trim().split("\n")[0]?.trim().slice(0, 48) ?? "" };
			document.documentElement.dataset.dragLayer = "";
			this.items = [];
			return;
		}
		if (!items.length) return;
		document.documentElement.dataset.dragLayer = "";
		this.items = items;
		const workspace = this.#session.workspace?.id;
		if (workspace) data?.setData(`${WORKSPACE_TYPE}${workspace}`, "1");
		this.#showGhost(data, items);
		this.selection = null;
	};

	#showGhost(data: DataTransfer | null, items: readonly DragItem[]): void {
		this.#ghost?.remove();
		const ghost = document.createElement("div");
		ghost.dataset.dragGhost = "";
		ghost.className = "fixed -left-[999px] -top-[999px] z-50 inline-flex h-9 max-w-[280px] items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) font-medium text-fg shadow-overlay";
		const name = document.createElement("span");
		name.className = "truncate";
		name.textContent = items.length > 1 ? `${items[0]!.label} and ${items.length - 1} more` : items[0]!.label;
		ghost.append(name);
		document.body.append(ghost);
		this.#ghost = ghost;
		data?.setDragImage(ghost, 16, 18);
	}

	/** A reference dragged in from a window on another workspace (or from nowhere that says). */
	#foreign(types: readonly string[] | undefined): boolean {
		if (this.items || !types?.includes(ITEM_DRAG_TYPE)) return false;
		return !types.includes(`${WORKSPACE_TYPE}${this.#session.workspace?.id ?? ""}`);
	}

	#over = (event: DragEvent): void => {
		const types = event.dataTransfer?.types as readonly string[] | undefined;
		if (this.#foreign(types)) {
			const box = (event.target as Element | null)?.closest(TARGETS)?.getBoundingClientRect();
			document.documentElement.dataset.dragLayer = "";
			this.verdict = box ? { rect: { left: box.left, top: box.top, width: box.width, height: box.height }, label: "", refusal: FOREIGN, mine: true } : null;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			event.stopPropagation();
			return;
		}
		if (!this.items && !types?.includes("Files")) return;
		if (!this.items && !dragCarries(types)) return;
		if (!this.items) this.files = true;
		document.documentElement.dataset.dragLayer = "";
		const verdict = this.#verdictAt(event);
		this.verdict = verdict;
		if (!verdict?.mine) return;
		event.preventDefault();
		// A tab is moved between panes; the browser allows only what its drag said ("move", or "copyLink" with a reference).
		const allowed = event.dataTransfer?.effectAllowed ?? "all";
		if (event.dataTransfer) event.dataTransfer.dropEffect = verdict.refusal ? "none" : verdict.pane && allowed === "move" ? "move" : "copy";
	};

	#drop = (event: DragEvent): void => {
		if (this.#foreign(event.dataTransfer?.types as readonly string[] | undefined)) {
			event.preventDefault();
			event.stopPropagation();
			this.#session.toast(FOREIGN, "error");
			this.#end();
			return;
		}
		// Not a drag this page started or saw come in (another window's): the target's own handler reads it.
		if (!this.dragging) return;
		const verdict = this.#verdictAt(event);
		if (verdict?.mine) {
			event.preventDefault();
			event.stopPropagation();
			if (verdict.refusal) this.#session.toast(verdict.refusal, "error");
			else void verdict.run?.();
		} else if (this.files && (event.target as Element | null)?.closest?.("[data-drop-target='context']")) {
			event.preventDefault();
			event.stopPropagation();
			void this.#toContext([], [...(event.dataTransfer?.files ?? [])]);
		}
		this.#end();
	};

	#leave = (event: DragEvent): void => {
		// Between two elements too a browser may name no element: only past the window's edge has it left.
		const outside = event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight;
		if (!event.relatedTarget && outside) this.verdict = null;
	};

	#end = (): void => {
		delete document.documentElement.dataset.dragLayer;
		this.items = null;
		this.files = false;
		this.verdict = null;
		this.#fromStrip = false;
		this.#fromSection = null;
		this.#fromTab = null;
		this.#fromLink = null;
		this.#ghost?.remove();
		this.#ghost = null;
	};

	closeAttach(): void {
		this.attaching = null;
	}

	#key = (event: KeyboardEvent): void => {
		if (event.key === "Escape") {
			this.closeSelection();
			this.closeAttach();
		}
		if (!event.altKey || event.key.toLowerCase() !== "a") return;
		const items = this.#itemsAt(document.activeElement);
		if (!items) return;
		event.preventDefault();
		const box = document.activeElement!.getBoundingClientRect();
		this.attaching = { items, x: box.left, y: box.bottom + 4 };
	};

	#menu = (event: MouseEvent): void => {
		const items = this.#itemsAt(event.target as Element | null);
		if (!items) return;
		// Its own menu, Shift for the browser's, text selected under the pointer: left alone.
		if (!contextMenuAt(event)) return;
		// The address it opens at: the link right-clicked, or the one link of the row.
		const host = (event.target as Element).closest("[data-resource-item]");
		const link = (event.target as Element).closest("a[href]") ?? (host?.matches("a[href]") ? host : host?.querySelector("a[href]"));
		const href = link?.getAttribute("href") ?? undefined;
		this.attaching = { items, x: event.clientX, y: event.clientY, rich: true, ...(href ? { href } : {}) };
	};

	#up = (event: MouseEvent): void => {
		// After the browser has settled the selection.
		setTimeout(() => this.#docSelection(event), 0);
	};

	/** Listens for as long as the workspace is on screen. Called from an effect. */
	use(): () => void {
		window.addEventListener("dragstart", this.#start);
		window.addEventListener("dragover", this.#over, true);
		window.addEventListener("drop", this.#drop, true);
		window.addEventListener("dragleave", this.#leave);
		window.addEventListener("dragend", this.#end);
		window.addEventListener("keydown", this.#key);
		window.addEventListener("contextmenu", this.#menu);
		window.addEventListener("mouseup", this.#up);
		return () => {
			window.removeEventListener("dragstart", this.#start);
			window.removeEventListener("dragover", this.#over, true);
			window.removeEventListener("drop", this.#drop, true);
			window.removeEventListener("dragleave", this.#leave);
			window.removeEventListener("dragend", this.#end);
			window.removeEventListener("keydown", this.#key);
			window.removeEventListener("contextmenu", this.#menu);
			window.removeEventListener("mouseup", this.#up);
			this.#end();
		};
	}
}


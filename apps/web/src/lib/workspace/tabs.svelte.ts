/**
 * The open tabs above the work: per person and workspace, in this browser. A tab is what the address on screen stands
 * for (a project, a doc, a canvas, a file, a page under More), with where it was left: its address, how far each
 * scrolling part was scrolled, the text selected and what was written in its composer and not sent. Going to an address
 * opens its tab or comes back to it; reopening a tab, or reloading, puts all of that back. Home has no tab.
 *
 * A tab opened by going somewhere is a preview: the next new place takes its spot, so passing through things leaves one
 * tab. It stays once the person opens it again (a click on its row or tab while it is on screen, or a double click),
 * writes in it or moves it.
 */
import type { EntityRef } from "@yard/shared/entity";
import type { IconName } from "@yard/shared/ui";

export interface TabSelection {
	/** What was selected: lets a restore tell this selection from whatever else now sits at that place. Older tabs have none. */
	text?: string;
	anchor: string;
	anchorOffset: number;
	focus: string;
	focusOffset: number;
}

export interface OpenTab {
	key: string;
	/** What it shows, when that is a thing of the workspace: it then drags as that thing. */
	ref?: EntityRef;
	icon?: IconName;
	label: string;
	/** Where it was left, under the workspace's address: `/c/slug?tab=files`. */
	href: string;
	/** Scroll positions of the page's parts, by their place in the page. */
	scroll?: Record<string, number>;
	selection?: TabSelection;
	/** Written in the page's composer and not sent. */
	draft?: string;
	/** Only passed through: the next new place takes its spot. */
	preview?: boolean;
	/** Kept left of the others, with a pin for a close button: nothing closes it until it is unpinned. */
	pinned?: boolean;
}

/** Pinned tabs first, each group in its own order. */
export function pinnedFirst(tabs: OpenTab[]): OpenTab[] {
	return [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
}

/** At most `MAX_TABS`: the oldest unpinned ones go first, pinned ones never. */
function capped(tabs: OpenTab[]): OpenTab[] {
	let over = tabs.length - MAX_TABS;
	if (over <= 0) return tabs;
	return tabs.filter((tab) => tab.pinned || over-- <= 0);
}

const MAX_TABS = 40;
const PAGES: Record<string, { label: string; icon: IconName }> = {
	repos: { label: "Repositories", icon: "book-marked" },
	monitors: { label: "Monitors", icon: "activity" },
	insights: { label: "Insights", icon: "table" },
	apps: { label: "Apps", icon: "globe" },
	feedback: { label: "Feedback", icon: "message-square-text" },
	history: { label: "History", icon: "clock" },
	conflicts: { label: "Conflicts", icon: "circle-alert" },
	projects: { label: "All projects", icon: "layers" },
	uploads: { label: "Uploads", icon: "upload" },
	prototypes: { label: "Prototypes", icon: "square-dashed" },
	files: { label: "Files", icon: "folder" },
	everything: { label: "Everything", icon: "folder" },
	inbox: { label: "Inbox", icon: "inbox" },
	chat: { label: "Chat", icon: "message-square" },
	plan: { label: "Plan", icon: "sliders-horizontal" },
	calendar: { label: "Calendar", icon: "calendar" },
	docs: { label: "Docs", icon: "file-text" },
	mods: { label: "Mods", icon: "puzzle" },
	computers: { label: "Computers", icon: "server" },
	pinned: { label: "Pinned", icon: "pin" },
	accounts: { label: "Accounts", icon: "users" },
};

/** Addresses that only send you on elsewhere (old links) or are no place to look at: never a tab. */
const NO_TAB = new Set(["b", "git", "search", "terminal"]);

/** "health-checks" reads "Health checks". */
const wordsOf = (slug: string): string => {
	const words = slug.replace(/[-_]+/g, " ").trim();
	return words ? words[0]!.toUpperCase() + words.slice(1) : slug;
};

/** Tabs from before the terminal became a panel under the work. */
const GONE_TAB = /^(page:terminal$|terminal:)/;

/** The tab an address under the workspace (`/c/slug?tab=files`) stands for; null for Home and what has no tab of its own. */
export function tabOf(href: string): Omit<OpenTab, "href"> | null {
	const url = new URL(href, "http://x");
	const [first, second, third] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
	if (!first) return null;
	if (first === "repos" && second && third === "file") {
		const path = url.searchParams.get("path") ?? "";
		const name = path.split("/").pop() || path;
		return { key: `repo-file:${second}:${path}`, ref: { kind: "file", id: `${second}:${path}`, label: name }, label: name };
	}
	if (first === "c") return second ? { key: `project:${second}`, ref: { kind: "project", id: second, label: second }, label: second } : null;
	if (first === "docs" && second) return second !== "new" ? { key: `doc:${second}`, ref: { kind: "doc", id: second, label: "Doc" }, label: "Doc" } : null;
	if (first === "canvases" && second) return { key: `canvas:${second}`, ref: { kind: "canvas", id: second, label: "Canvas" }, label: "Canvas" };

	if (first === "prototypes" && second) return { key: `prototype:${second}`, ref: { kind: "prototype", id: second, label: "Prototype" }, label: "Prototype" };
	if (first === "files") {
		const path = url.searchParams.get("path");
		if (path) return { key: `file:${path}`, ref: { kind: "file", id: path, label: path.split("/").pop() ?? path }, label: path.split("/").pop() ?? path };
	}
	// A conversation (a channel or a direct message) is a tab of its own, apart from the Inbox.
	if (first === "inbox" && url.searchParams.get("c")) {
		const id = url.searchParams.get("c")!;
		return { key: `conversation:${id}`, ref: { kind: "conversation", id, label: "Conversation" }, icon: "message-square", label: "Conversation" };
	}
	// A mod's own page (Tickets, Studio, Running…) is a tab like any other, so every screen can go in a pane.
	if (first === "mods" && second && second !== "add") return { key: `page:mods/${second}`, icon: "puzzle", label: wordsOf(second) };
	const page = PAGES[first];
	if (page) return { key: `page:${first}`, icon: page.icon, label: page.label };
	return NO_TAB.has(first) ? null : { key: `page:${first}`, icon: "puzzle", label: wordsOf(first) };
}

/** Stored tabs as far as they can be trusted: anything else in the key is ignored. */
export function readTabs(raw: string | null): { tabs: OpenTab[]; active: string | null } {
	try {
		const value = JSON.parse(raw ?? "null") as { tabs?: unknown; active?: unknown } | null;
		if (!value || !Array.isArray(value.tabs)) return { tabs: [], active: null };
		const tabs = value.tabs.filter((tab): tab is OpenTab => !!tab && typeof tab.key === "string" && typeof tab.href === "string" && tab.href.startsWith("/") && !tab.href.startsWith("//") && typeof tab.label === "string" && !GONE_TAB.test(tab.key)).slice(0, MAX_TABS);
		return { tabs, active: typeof value.active === "string" ? value.active : null };
	} catch {
		return { tabs: [], active: null };
	}
}

/** The tab that pressing `target` opens: a link to an address under the workspace. */
export function pressedTab(target: Element, base: string): string | null {
	const href = target.closest("a")?.getAttribute("href");
	return href?.startsWith(`${base}/`) ? (tabOf(href.slice(base.length))?.key ?? null) : null;
}

/** Where an element is under `root`, as child indexes: `2.0.1`. */
function pathOf(node: Node, root: Node): string | null {
	const parts: number[] = [];
	for (let at: Node | null = node; at && at !== root; at = at.parentNode) {
		if (!at.parentNode) return null;
		parts.unshift([...at.parentNode.childNodes].indexOf(at as ChildNode));
	}
	return parts.join(".");
}

function nodeAt(root: Node, path: string): Node | null {
	let at: Node | null = root;
	for (const part of path ? path.split(".") : []) at = at?.childNodes[Number(part)] ?? null;
	return at;
}

/** Puts every scrolling part (`data-scroll`) under `root` that `kept` has no place for back at the top. */
export function resetScroll(root: ParentNode & Node, kept: Record<string, number> = {}): void {
	for (const element of root.querySelectorAll<HTMLElement>("[data-scroll]")) {
		if (element.scrollTop === 0) continue;
		const path = pathOf(element, root);
		if (path === null || !(path in kept)) element.scrollTop = 0;
	}
}

const COMPOSER = "[data-composer-text]";

export class OpenTabs {
	tabs = $state.raw<OpenTab[]>([]);
	/** The tab on screen; null on Home. */
	active = $state<string | null>(null);

	#key: string;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Set while a tab is being put back, so what that does to the page is not taken for the person's own. */
	#restoring = false;
	#holdingSelection = false;
	/** To stay as soon as it opens: pressed twice before its address came on screen, or just made. */
	#keepOnOpen: string | null = null;
	/** Which preview tab a new address may take over (split panes: only one in the focused pane). Unset: any. */
	previewWhere: ((key: string) => boolean) | null = null;

	constructor(userId: string, workspaceId: string) {
		this.#key = `yard:tabs:${userId}:${workspaceId}`;
		let raw: string | null = null;
		try {
			raw = localStorage.getItem(this.#key);
		} catch {
			// Storage is blocked: tabs last as long as the page.
		}
		const stored = readTabs(raw);
		this.tabs = pinnedFirst(stored.tabs.map((tab) => (tab.pinned === true ? { ...tab, preview: undefined } : { ...tab, pinned: undefined })));
	}

	#save(): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.flush(), 150);
	}

	/** Writes what is held now. Also called as the page goes away. */
	flush(): void {
		clearTimeout(this.#timer);
		try {
			localStorage.setItem(this.#key, JSON.stringify({ tabs: this.tabs, active: this.active }));
		} catch {
			// Storage is blocked or full: tabs last as long as the page.
		}
	}

	#patch(key: string | null, patch: Partial<OpenTab>): void {
		if (!key) return;
		this.tabs = this.tabs.map((tab) => (tab.key === key ? { ...tab, ...patch } : tab));
		this.#save();
	}

	/** The address on screen changed: its tab opens or comes forward, and keeps this as where it was left. */
	visit(href: string): void {
		const found = tabOf(href);
		if (!found) {
			if (this.active !== null) {
				this.active = null;
				this.#save();
			}
			return;
		}
		this.active = found.key;
		const keep = this.#keepOnOpen === found.key;
		if (keep) this.#keepOnOpen = null;
		const known = this.tabs.some((tab) => tab.key === found.key);
		if (known) {
			this.tabs = this.tabs.map((tab) => (tab.key === found.key ? { ...tab, href, ...(keep ? { preview: undefined } : {}) } : tab));
		} else {
			const opened: OpenTab = { ...found, href, ...(keep ? {} : { preview: true }) };
			const preview = this.tabs.findIndex((tab) => tab.preview && (this.previewWhere?.(tab.key) ?? true));
			this.tabs = keep || preview < 0 ? capped([...this.tabs, opened]) : this.tabs.map((tab, at) => (at === preview ? opened : tab));
		}
		this.#save();
	}

	/** The person means to keep this one: it stays, also when it is only about to open. */
	keep(key: string | null): void {
		if (!key) return;
		const tab = this.tabs.find((other) => other.key === key);
		if (!tab) this.#keepOnOpen = key;
		else if (tab.preview) this.#patch(key, { preview: undefined });
	}

	/**
	 * Opens a tab for an address without going there (the next ones of "Review both"): it stays, after the tabs there
	 * are, and is not the one on screen. A tab already open for it is left as it is.
	 */
	queue(href: string): void {
		const found = tabOf(href);
		if (!found || this.tabs.some((tab) => tab.key === found.key)) return;
		this.tabs = capped([...this.tabs, { ...found, href }]);
		this.#save();
	}

	/**
	 * An address shown somewhere other than the main page (a split pane): its tab opens and stays, or takes this
	 * address, without becoming the one on screen. The tab's key, or null when the address is not a tab.
	 */
	track(href: string): string | null {
		const found = tabOf(href);
		if (!found) return null;
		const known = this.tabs.find((tab) => tab.key === found.key);
		if (known && known.href === href) return found.key;
		this.tabs = known ? this.tabs.map((tab) => (tab.key === found.key ? { ...tab, href } : tab)) : capped([...this.tabs, { ...found, href }]);
		this.#save();
		return found.key;
	}

	/** Something was just made from the page on screen, and opens next: both stay. */
	made(key: string): void {
		this.keep(this.active);
		this.keep(key);
	}

	/** A click anywhere: a row of the sidebar or a tab pressed while its tab is on screen, or pressed twice, keeps that tab. */
	#press(event: MouseEvent, base: string): void {
		if (event.metaKey || event.ctrlKey || event.shiftKey || !(event.target instanceof Element) || !event.target.closest("[data-tab-strip], [data-sidebar]")) return;
		const key = pressedTab(event.target, base);
		if (key && (key === this.active || event.detail > 1)) this.keep(key);
	}

	/** Names follow the thing: the host says what a tab is called now. */
	rename(key: string, label: string, ref?: EntityRef): void {
		const tab = this.tabs.find((other) => other.key === key);
		if (tab && (tab.label !== label || (ref && tab.ref?.id !== ref.id))) this.#patch(key, { label, ...(ref ? { ref } : {}) });
	}

	/** Pins a tab (it stays, left of the others) or unpins it (it can be closed again). */
	pin(key: string | null, on: boolean): void {
		const tab = key ? this.tabs.find((other) => other.key === key) : undefined;
		if (!tab || !!tab.pinned === on) return;
		this.tabs = pinnedFirst(this.tabs.map((other) => (other.key === key ? { ...other, pinned: on || undefined, preview: undefined } : other)));
		this.#save();
	}

	/** Closes every tab but `key` and the pinned ones; on screen, where to go next as `close` says. */
	closeOthers(key: string): { go: boolean; href: string | null } {
		const kept = this.tabs.find((tab) => tab.key === key);
		const go = !!this.active && this.active !== key && !this.tabs.find((tab) => tab.key === this.active)?.pinned;
		this.tabs = this.tabs.filter((tab) => tab.key === key || tab.pinned);
		if (go) this.active = kept?.key ?? null;
		this.#save();
		return { go, href: kept?.href ?? null };
	}

	/** Closes a tab; on screen, the address to go to next (its neighbour, else Home: null). A pinned tab stays. */
	close(key: string): { go: boolean; href: string | null } {
		const at = this.tabs.findIndex((tab) => tab.key === key);
		if (at < 0 || this.tabs[at]!.pinned) return { go: false, href: null };
		const next = this.tabs[at + 1] ?? this.tabs[at - 1] ?? null;
		this.tabs = this.tabs.filter((tab) => tab.key !== key);
		const go = this.active === key;
		if (go) this.active = next?.key ?? null;
		this.#save();
		return { go, href: next?.href ?? null };
	}

	/** Puts one tab where another is. */
	move(from: string, to: string): void {
		const start = this.tabs.findIndex((tab) => tab.key === from);
		const end = this.tabs.findIndex((tab) => tab.key === to);
		if (start < 0 || end < 0 || start === end) return;
		const next = [...this.tabs];
		next.splice(end, 0, ...next.splice(start, 1));
		this.tabs = pinnedFirst(next);
		this.keep(from);
		this.#save();
	}

	/**
	 * Follows the work area `root`: scrolling, selecting text and writing in a composer are kept on the tab on screen.
	 * Writing there also keeps the tab, as does pressing its row or tab again. Returns what stops following it.
	 */
	follow(root: HTMLElement, base: () => string): () => void {
		const onScroll = (event: Event) => {
			const target = event.target;
			if (this.#restoring || !(target instanceof HTMLElement) || !root.contains(target)) return;
			const path = pathOf(target, root);
			const tab = this.tabs.find((other) => other.key === this.active);
			if (path === null || !tab) return;
			this.#patch(tab.key, { scroll: { ...tab.scroll, [path]: Math.round(target.scrollTop) } });
		};
		const onInput = (event: Event) => {
			const target = event.target;
			if (this.#restoring || !(target instanceof HTMLElement)) return;
			if (target instanceof HTMLTextAreaElement || target.isContentEditable) this.keep(this.active);
			if (target instanceof HTMLTextAreaElement && target.matches(COMPOSER)) this.#patch(this.active, { draft: target.value || undefined });
		};
		const onPress = (event: MouseEvent) => this.#press(event, base());
		// Sending empties the composer without an input event: what was sent must not come back as unsent text.
		const syncDraft = () => {
			const field = root.querySelector<HTMLTextAreaElement>(COMPOSER);
			const tab = this.tabs.find((other) => other.key === this.active);
			if (this.#restoring || !field || !tab || (tab.draft ?? "") === field.value) return;
			this.#patch(tab.key, { draft: field.value || undefined });
		};
		const afterPress = () => void setTimeout(syncDraft);
		const onSelection = () => {
			if (this.#restoring || this.#holdingSelection || !this.active) return;
			const selection = document.getSelection();
			if (!selection || !selection.anchorNode || !selection.focusNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
			if (selection.isCollapsed) return this.#patch(this.active, { selection: undefined });
			const anchor = pathOf(selection.anchorNode, root);
			const focus = pathOf(selection.focusNode, root);
			if (anchor !== null && focus !== null) this.#patch(this.active, { selection: { anchor, anchorOffset: selection.anchorOffset, focus, focusOffset: selection.focusOffset, text: selection.toString() } });
		};
		const onHide = () => {
			syncDraft();
			this.flush();
		};
		root.addEventListener("scroll", onScroll, { capture: true, passive: true });
		root.addEventListener("input", onInput, true);
		root.addEventListener("click", afterPress, true);
		root.addEventListener("keydown", afterPress, true);
		document.addEventListener("click", onPress, true);
		document.addEventListener("selectionchange", onSelection);
		window.addEventListener("pagehide", onHide);
		return () => {
			root.removeEventListener("scroll", onScroll, true);
			root.removeEventListener("input", onInput, true);
			root.removeEventListener("click", afterPress, true);
			root.removeEventListener("keydown", afterPress, true);
			document.removeEventListener("click", onPress, true);
			document.removeEventListener("selectionchange", onSelection);
			window.removeEventListener("pagehide", onHide);
			this.flush();
		};
	}

	/**
	 * The tab on screen has just come back: its scroll, its unsent text and its selection are put back as its page's
	 * parts arrive, which takes a moment for a page that reads its data first. Returns what stops trying.
	 */
	restore(root: HTMLElement, key: string): () => void {
		const tab = this.tabs.find((other) => other.key === key);
		// A scrolling part the page keeps across tabs (one project's Plan, then another's) would stay where the last tab
		// left it: what this tab has no place for starts at the top.
		resetScroll(root, tab?.scroll);
		if (!tab || (!tab.scroll && !tab.draft && !tab.selection)) return () => {};
		const scroll = new Map(Object.entries(tab.scroll ?? {}));
		let draft = tab.draft;
		let selection = tab.selection;
		const started = Date.now();
		let held = 0;
		// The page redraws as it reads its data, which drops a selection: until it holds, what happens to the selection on
		// screen says nothing about what this person chose. Their own press ends that.
		this.#holdingSelection = !!selection;
		const letGo = () => {
			selection = undefined;
			this.#holdingSelection = false;
		};
		// A person who presses or scrolls has moved on: a place that only now became reachable (older messages loaded) must not pull them away.
		const moved = () => {
			scroll.clear();
			letGo();
		};
		const movedOptions = { capture: true, once: true, passive: true };
		root.addEventListener("pointerdown", moved, movedOptions);
		root.addEventListener("wheel", moved, movedOptions);
		const attempt = () => {
			this.#restoring = true;
			for (const [path, top] of scroll) {
				const element = nodeAt(root, path);
				if (element instanceof HTMLElement && element.scrollHeight - element.clientHeight >= top) {
					element.scrollTop = top;
					scroll.delete(path);
				}
			}
			if (draft) {
				const field = root.querySelector<HTMLTextAreaElement>(COMPOSER);
				if (field && !field.disabled) {
					if (!field.value) {
						field.value = draft;
						field.dispatchEvent(new Event("input", { bubbles: true }));
					}
					draft = undefined;
				}
			}
			if (selection) {
				const wanted = selection;
				const now = document.getSelection();
				if (wanted.text && now?.toString() === wanted.text) {
					// It held through one more look: the page has stopped redrawing under it.
					if (++held >= 3) {
						selection = undefined;
						this.#holdingSelection = false;
					}
				} else {
					held = 0;
					const anchor = nodeAt(root, wanted.anchor);
					const focus = nodeAt(root, wanted.focus);
					const length = (node: Node) => (node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length);
					if (anchor && focus && length(anchor) >= wanted.anchorOffset && length(focus) >= wanted.focusOffset) {
						now?.setBaseAndExtent(anchor, wanted.anchorOffset, focus, wanted.focusOffset);
						// The page is still being drawn when something else is at that place: not this selection, look again.
						if (wanted.text && now?.toString() !== wanted.text) now?.removeAllRanges();
						else if (!wanted.text) selection = undefined;
					}
				}
			}
			this.#restoring = false;
		};
		attempt();
		const timer = setInterval(() => {
			attempt();
			if ((scroll.size === 0 && !draft && !selection) || Date.now() - started > 8000) {
				clearInterval(timer);
				letGo();
			}
		}, 150);
		return () => {
			clearInterval(timer);
			root.removeEventListener("pointerdown", moved, true);
			root.removeEventListener("wheel", moved, true);
			this.#holdingSelection = false;
		};
	}
}

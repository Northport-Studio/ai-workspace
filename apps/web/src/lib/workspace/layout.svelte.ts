/**
 * Split panes: the work area as rows and columns of panes, each with its own tabs and the one it shows. The tree and
 * every change to it are pure (`layout.ts`); this keeps it for the person and workspace, next to the open tabs, and
 * ties it to them, to the router and to drags.
 *
 * `OpenTabs` stays the one list of open tabs; the tree says which pane each is in. The focused pane is the router's:
 * it shows the page on screen. The other panes show their tab's page in a frame of the app (`SPLIT_FRAME`), which
 * says where it went, so its tab follows. With one pane, or on a phone, the work area is as it always was.
 */
import { refsOfItem, type DragItem } from "@yard/shared/ui";
import type { DropVerdict, PaneDropAsk } from "./drag.svelte.ts";
import { closePane, insertPane, MAX_PANES, moveTab, nextInPane, PANE_ZOOM, paneById, paneOfTab, panesOf, readLayout, resetLayout, resizeSplit, setActive, sideWords, single, splitPane, stepZoom, syncTabs, tidyZooms, zoneAt, type PaneLeaf, type PaneNode, type PaneSide, type PaneZooms } from "./layout.ts";
import { tabOf, type OpenTabs } from "./tabs.svelte.ts";

/** The window name of a page shown in a split pane that is not the focused one. */
export const SPLIT_FRAME = "yard-split";
export const isSplitFrame = (): boolean => typeof window !== "undefined" && window.name === SPLIT_FRAME;

interface SplitMessage {
	yardSplit: "at";
	href: string;
}

/**
 * In a split pane's frame: says where its page is now (an address under the workspace), so its tab follows. Pressing
 * in a frame does not focus its pane: that would put the page back under the router and lose the press.
 */
export function postSplitAt(href: string): void {
	window.parent.postMessage({ yardSplit: "at", href } satisfies SplitMessage, location.origin);
}

export interface PaneLayoutDeps {
	tabs: OpenTabs;
	/** The workspace's address, which tab addresses are under. */
	base: () => string;
	go: (href: string) => Promise<unknown>;
	/** Below `sm`: the panes are one. */
	phone: () => boolean;
	/** A project's slug by its id, for a project dragged in. */
	projectSlug: (id: string) => string | null;
}

const KIND_HREF: Record<string, (id: string) => string> = {
	doc: (id) => `/docs/${encodeURIComponent(id)}`,
	canvas: (id) => `/canvases/${encodeURIComponent(id)}`,
	prototype: (id) => `/prototypes/${encodeURIComponent(id)}`,
	conversation: (id) => `/inbox?c=${encodeURIComponent(id)}`,
	file: (id) => `/files?path=${encodeURIComponent(id)}`,
};

/** The outer band of a pane where a drop always splits it, even over a doc or a canvas that takes drops of its own. */
const RIM = { share: 0, min: 40, max: 40 };

const rectOf = (el: Element) => {
	const box = el.getBoundingClientRect();
	return { left: box.left, top: box.top, width: box.width, height: box.height };
};

export class PaneLayout {
	tree = $state.raw<PaneNode>(single());
	focused = $state("p1");
	/** A line is being dragged: frames let the pointer through. */
	resizing = $state(false);
	/** Each pane's own zoom (none at 100 %), kept with the layout. */
	zooms = $state.raw<PaneZooms>({});
	/** How often a pane was reloaded from its menu: what it shows is drawn again when this changes. */
	reloads = $state.raw<Record<string, number>>({});

	#deps: PaneLayoutDeps;
	#key: string;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** What each frame was opened at: the frame goes on by itself, so it is not sent back there while it shows that tab. */
	#loaded = new Map<string, { key: string; src: string }>();
	/** A pane just focused: the router is on its way to this tab, so the tab on screen still being the old one is not news. */
	#going: { key: string | null; until: number } | null = null;

	constructor(userId: string, workspaceId: string, deps: PaneLayoutDeps) {
		this.#deps = deps;
		this.#key = `yard:layout:${userId}:${workspaceId}`;
		let raw: string | null = null;
		try {
			raw = localStorage.getItem(this.#key);
		} catch {
			// Storage is blocked: the layout lasts as long as the page.
		}
		const stored = readLayout(raw);
		if (stored) {
			this.tree = stored.tree;
			this.focused = stored.focused;
			this.zooms = stored.zoom ?? {};
		}
		// A new address takes over a preview tab of the focused pane only, never one shown in another pane.
		deps.tabs.previewWhere = (key) => !this.split || (paneOfTab(this.tree, key)?.id ?? this.focused) === this.focused;
	}

	get panes(): PaneLeaf[] {
		return panesOf(this.tree);
	}

	/** More than one pane is kept. */
	get split(): boolean {
		return this.tree.kind === "split";
	}

	/** Panes side by side on screen: split, and not on a phone. */
	get shown(): boolean {
		return this.split && !this.#deps.phone();
	}

	#save(): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.flush(), 150);
	}

	/** Follows where the pages in the split frames go, and saves the layout when the page goes away. Returns the stop. */
	listen(): () => void {
		const message = (event: MessageEvent) => {
			const said = splitMessage(event);
			if (!said) return;
			const frame = [...document.querySelectorAll<HTMLIFrameElement>(`iframe[name="${SPLIT_FRAME}"]`)].find((at) => at.contentWindow === event.source);
			const paneId = frame?.closest("[data-pane]")?.getAttribute("data-pane");
			if (paneId) this.frameAt(paneId, said.href);
		};
		window.addEventListener("message", message);
		const leave = () => this.flush();
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("message", message);
			window.removeEventListener("pagehide", leave);
			this.flush();
		};
	}

	flush(): void {
		clearTimeout(this.#timer);
		try {
			localStorage.setItem(this.#key, JSON.stringify({ tree: this.tree, focused: this.focused, ...(Object.keys(this.zooms).length ? { zoom: this.zooms } : {}) }));
		} catch {
			// Storage is blocked or full: the layout lasts as long as the page.
		}
	}

	#set(tree: PaneNode, focused = this.focused): void {
		if (!paneById(tree, focused)) focused = panesOf(tree)[0]!.id;
		if (tree === this.tree && focused === this.focused) return;
		for (const id of this.#loaded.keys()) if (!paneById(tree, id) || id === focused) this.#loaded.delete(id);
		this.tree = tree;
		this.focused = focused;
		this.zooms = tidyZooms(this.zooms, tree);
		this.#save();
	}

	// ── A pane's ⋯ menu ─────────────────────────────────────────────────
	zoomOf(paneId: string): number {
		return this.zooms[paneId] ?? PANE_ZOOM.normal;
	}

	/** ⌘+ / ⌘− / ⌘0 on a pane (the focused one, from the keys): one step in or out, or back to 100 %. */
	zoom(paneId: string, direction: 1 | -1 | 0): void {
		const next = stepZoom(this.zoomOf(paneId), direction);
		const { [paneId]: _, ...rest } = this.zooms;
		this.zooms = next === PANE_ZOOM.normal ? rest : { ...rest, [paneId]: next };
		this.#save();
	}

	/** Draws what the pane shows again: the page under the router is mounted anew, a frame loads again. */
	reload(paneId: string): void {
		this.reloads = { ...this.reloads, [paneId]: (this.reloads[paneId] ?? 0) + 1 };
		this.#loaded.delete(paneId);
	}

	/** The address of what the pane shows, for Open in a new window. */
	hrefOfPane(paneId: string): string {
		const pane = paneById(this.tree, paneId);
		return `${this.#deps.base()}${this.#hrefOf(pane?.active ?? null) ?? ""}`;
	}

	/** Open in a new window: what the pane shows, in a browser window of its own. */
	openWindow(paneId: string): void {
		window.open(this.hrefOfPane(paneId), "_blank", "noopener,popup,width=1100,height=800");
	}

	/** Move to new pane: the tab on screen goes to a new pane at the right (it has another tab to keep here). */
	canMoveOut(paneId: string): boolean {
		return this.canSplit(paneId);
	}

	#hrefOf(key: string | null): string | null {
		return key ? (this.#deps.tabs.tabs.find((tab) => tab.key === key)?.href ?? null) : null;
	}

	/** The open tabs or the tab on screen changed: the panes follow. Called from an effect on `tabs.tabs` and `tabs.active`. */
	follow(): void {
		const { tabs } = this.#deps;
		let active = tabs.active;
		if (this.#going) {
			if (this.#going.key === active || Date.now() > this.#going.until) this.#going = null;
			else active = this.#going.key;
		}
		let focused = this.focused;
		// The page on screen is a tab another pane holds: that pane is the focused one now.
		const home = active ? paneOfTab(this.tree, active) : null;
		if (home && home.id !== focused) focused = home.id;
		let tree = syncTabs(this.tree, tabs.tabs.map((tab) => tab.key), focused);
		if (!paneById(tree, focused)) focused = panesOf(tree)[0]!.id;
		if (!this.#going) tree = setActive(tree, focused, active);
		this.#set(tree, focused);
	}

	/** The address a pane's frame opens: what it was opened at while it still shows that tab. */
	srcOf(pane: PaneLeaf): string {
		const base = this.#deps.base();
		const loaded = this.#loaded.get(pane.id);
		if (loaded && loaded.key === pane.active) return loaded.src;
		const src = `${base}${this.#hrefOf(pane.active) ?? ""}`;
		if (pane.active) this.#loaded.set(pane.id, { key: pane.active, src });
		return src;
	}

	/** A pane's frame went somewhere: its tab opens (or takes that address) in that pane. */
	frameAt(paneId: string, href: string): void {
		if (paneId === this.focused || !paneById(this.tree, paneId)) return;
		const key = this.#deps.tabs.track(href);
		if (!key) return;
		// What the focused pane shows stays there: the frame shows it too, under the tab it had.
		if (key === this.#deps.tabs.active) return;
		this.#loaded.set(paneId, { key, src: `${this.#deps.base()}${href}` });
		this.#set(moveTab(this.tree, key, paneId));
	}

	/** Makes a pane the focused one: its tab comes on screen through the router. */
	focus(paneId: string, key?: string | null): void {
		const pane = paneById(this.tree, paneId);
		if (!pane) return;
		const show = key === undefined ? pane.active : key;
		if (paneId === this.focused && show === this.#deps.tabs.active) return;
		this.#going = { key: show, until: Date.now() + 4000 };
		this.#set(setActive(this.tree, paneId, show), paneId);
		void this.#deps.go(`${this.#deps.base()}${this.#hrefOf(show) ?? ""}`);
	}

	/** A tab of a pane pressed: the focused pane goes there through the router; another pane shows it in its frame. */
	show(paneId: string, key: string): void {
		if (paneId === this.focused) {
			const href = this.#hrefOf(key);
			if (href) void this.#deps.go(`${this.#deps.base()}${href}`);
			return;
		}
		this.focus(paneId, key);
	}

	/** Opens an address as a tab of a pane (a drop in its middle). */
	openIn(paneId: string, href: string): void {
		const key = this.#deps.tabs.track(href);
		if (!key) return;
		this.#deps.tabs.keep(key);
		this.#set(moveTab(this.tree, key, paneId));
		this.focus(paneId, key);
	}

	/** A new pane at a side of `paneId` with a tab (by key, or an address to open). */
	splitWith(paneId: string, side: PaneSide, what: { key?: string; href?: string }): void {
		const key = what.key ?? (what.href ? this.#deps.tabs.track(what.href) : null);
		if (!key || this.panes.length >= MAX_PANES) return;
		this.#deps.tabs.keep(key);
		const { tree, id } = splitPane(this.tree, paneId, side, [key]);
		this.#set(tree);
		this.focus(id, key);
	}

	/** A new pane on the line `index` of split `splitId`, between the two panes it parts. */
	insertWith(splitId: string, index: number, what: { key?: string; href?: string }): void {
		const key = what.key ?? (what.href ? this.#deps.tabs.track(what.href) : null);
		if (!key || this.panes.length >= MAX_PANES) return;
		this.#deps.tabs.keep(key);
		const { tree, id } = insertPane(this.tree, splitId, index, [key]);
		this.#set(tree);
		this.focus(id, key);
	}

	/** The pane's menu: Split right / Split down moves its tab on screen to a new pane beside it. */
	splitActive(paneId: string, side: PaneSide): void {
		const pane = paneById(this.tree, paneId);
		if (!pane?.active || pane.tabs.length < 2) return;
		this.splitWith(paneId, side, { key: pane.active });
	}

	canSplit(paneId: string): boolean {
		const pane = paneById(this.tree, paneId);
		return !!pane?.active && pane.tabs.length > 1 && this.panes.length < MAX_PANES;
	}

	/** A tab dragged to another pane's strip, before `beforeKey` (else at its end). */
	moveTo(key: string, paneId: string, beforeKey?: string | null): void {
		this.#set(moveTab(this.tree, key, paneId, beforeKey));
		this.focus(paneId, key);
	}

	resize(splitId: string, index: number, share: number): void {
		this.#set(resizeSplit(this.tree, splitId, index, share));
	}

	/** Closes a pane; its tabs go to the focused pane (else the first left), whose room it had. */
	close(paneId: string): void {
		const rest = this.panes.filter((pane) => pane.id !== paneId);
		if (!rest.length) return;
		const into = paneId === this.focused ? rest[0]!.id : this.focused;
		this.#set(closePane(this.tree, paneId, into), into);
		if (paneId === this.focused) this.focus(into);
	}

	/** One pane again, with every tab, showing what the focused pane showed. */
	reset(): void {
		const one = resetLayout(this.tree, this.focused);
		this.#set(one, one.id);
	}

	/**
	 * A tab closed from a pane's strip: what to show next in that pane (its neighbour there). The router goes on when it
	 * was the tab on screen. Returns false when the tab stays (pinned).
	 */
	closeTab(key: string): boolean {
		const { tabs } = this.#deps;
		const pane = paneOfTab(this.tree, key);
		const next = nextInPane(this.tree, key);
		const onScreen = tabs.active === key;
		tabs.close(key);
		if (tabs.tabs.some((tab) => tab.key === key)) return false;
		if (!pane) return true;
		if (pane.id === this.focused && onScreen) {
			if (next) this.focus(pane.id, next);
			else {
				const other = this.panes.find((at) => at.id !== pane.id);
				this.#set(syncTabs(this.tree, tabs.tabs.map((tab) => tab.key), this.focused), other?.id ?? this.focused);
				if (other) this.focus(other.id);
				else void this.#deps.go(this.#deps.base());
			}
		} else this.#set(syncTabs(this.tree, tabs.tabs.map((tab) => tab.key), this.focused));
		return true;
	}

	/** Closes the other tabs of a pane, not the pinned ones. */
	closeOthers(paneId: string, key: string): void {
		const pane = paneById(this.tree, paneId);
		if (!pane) return;
		for (const other of pane.tabs) if (other !== key && !this.#deps.tabs.tabs.find((tab) => tab.key === other)?.pinned) this.#deps.tabs.close(other);
		this.#set(syncTabs(this.tree, this.#deps.tabs.tabs.map((tab) => tab.key), this.focused));
		this.focus(paneId, key);
	}

	// ── Drops ───────────────────────────────────────────────────────────
	/** The tab address a dragged item opens; null when it has none. */
	#hrefOfItem(item: DragItem | undefined, fromTab: string | null, link: string | null = null): string | null {
		if (fromTab) return this.#hrefOf(fromTab);
		// A link to any screen of the workspace (a place in the sidebar, a view link on a page, a link in a message).
		if (!item) return link ? this.#tabAddress(link) : null;
		const linked = item.data?.href;
		if (typeof linked === "string") {
			const address = this.#tabAddress(linked);
			if (address) return address;
		}
		const ref = refsOfItem(item)[0];
		if (!ref) return null;
		if (ref.kind === "project") {
			const slug = this.#deps.projectSlug(ref.id);
			return slug ? `/c/${encodeURIComponent(slug)}` : null;
		}
		// A task (a ticket of the board too) opens on the Plan, as its own links do.
		if (ref.kind === "entity" && ref.id.startsWith("task:")) return `/plan?task=${encodeURIComponent(ref.id.slice("task:".length))}`;

		// Another store entity (a chart, a mod's kind) has no page of its own: Everything, searched to it, in that pane.
		if (ref.kind === "entity") return `/everything?q=${encodeURIComponent(ref.label || ref.id)}`;
		const href = KIND_HREF[ref.kind]?.(ref.id) ?? null;
		return href && tabOf(href) ? href : null;
	}

	/** An address (absolute, or from the site's root) as the tab address under the workspace it is; null for any other. */
	#tabAddress(href: string): string | null {
		const base = this.#deps.base();
		const path = href.startsWith(location.origin) ? href.slice(location.origin.length) : href;
		if (!path.startsWith(`${base}/`)) return null;
		const address = path.slice(base.length).split("#")[0]!;
		return tabOf(address) ? address : null;
	}

	/**
	 * What a drag over the panes will do, when nothing on the page takes it: near a pane's edge a new column or row,
	 * on the line between two panes a new pane there, in a pane's middle a tab of it, on another pane's strip a move.
	 */
	drop(ask: PaneDropAsk): DropVerdict | null {
		if (this.#deps.phone() || ask.items.length > 1 || !ask.target) return null;
		const href = this.#hrefOfItem(ask.items[0], ask.fromTab, ask.link);
		if (!href) return null;
		const key = tabOf(href)?.key ?? null;
		const name = (ask.fromTab ? this.#deps.tabs.tabs.find((tab) => tab.key === ask.fromTab)?.label : (ask.items[0]?.label ?? (ask.linkLabel || tabOf(href)?.label))) || "it";
		const full = this.panes.length >= MAX_PANES ? `There are ${MAX_PANES} panes already; close one first` : null;

		const strip = ask.target.closest("[data-pane] [data-tab-strip]");
		if (strip) {
			const paneId = strip.closest("[data-pane]")!.getAttribute("data-pane")!;
			const from = key ? paneOfTab(this.tree, key) : null;
			if (!ask.fromTab || !from || from.id === paneId) return null;
			const before = ask.target.closest("[data-tab]")?.getAttribute("data-tab") ?? null;
			return { rect: rectOf(strip), row: true, label: `Move ${name} to this pane`, refusal: null, mine: true, pane: { kind: "strip" }, run: () => this.moveTo(ask.fromTab!, paneId, before === "home" ? null : before) };
		}

		const line = ask.target.closest("[data-pane-line]");
		if (line) {
			const splitId = line.getAttribute("data-split")!;
			const index = Number(line.getAttribute("data-index"));
			const axis = line.getAttribute("data-axis") === "y" ? "y" : "x";
			const at = rectOf(line);
			// A band along the line, wide enough for its "+" and words.
			const rect = axis === "x" ? { ...at, left: at.left + at.width / 2 - 24, width: 48 } : { ...at, top: at.top + at.height / 2 - 24, height: 48 };
			return { rect, label: `Open ${name} in a new pane here`, refusal: full, mine: true, pane: { kind: "between", axis }, run: () => this.insertWith(splitId, index, ask.fromTab ? { key: ask.fromTab } : { href }) };
		}

		const body = ask.target.closest("[data-pane-body]");
		const paneEl = body?.closest("[data-pane]");
		if (!body || !paneEl) return null;
		const paneId = paneEl.getAttribute("data-pane")!;
		const box = rectOf(body);
		const zone = zoneAt(box, ask.x, ask.y);
		if (!zone) return null;
		const pane = paneById(this.tree, paneId);
		const there = !!key && !!pane?.tabs.includes(key);
		if (zone === "middle") {
			if (there) return null;
			return { rect: box, label: `Open ${name} here`, refusal: null, mine: true, pane: { kind: "middle" }, run: () => (ask.fromTab ? this.moveTo(ask.fromTab, paneId) : this.openIn(paneId, href)) };
		}
		// A pane's only tab cannot leave it for a pane beside it: it would be the same pane.
		if (there && pane!.tabs.length === 1) return null;
		const half = zone === "left" || zone === "right" ? { width: box.width / 2, height: box.height } : { width: box.width, height: box.height / 2 };
		const rect = { left: zone === "right" ? box.left + box.width / 2 : box.left, top: zone === "bottom" ? box.top + box.height / 2 : box.top, ...half };
		const rim = zoneAt(box, ask.x, ask.y, RIM) === zone;
		return { rect, label: `Open ${name} in ${sideWords(zone)}`, refusal: full, mine: true, pane: { kind: "edge", side: zone, rim }, run: () => this.splitWith(paneId, zone, ask.fromTab ? { key: ask.fromTab } : { href }) };
	}
}

/** A message from a split pane's frame, or null for anything else posted to the window. */
export function splitMessage(event: MessageEvent): SplitMessage | null {
	if (event.origin !== location.origin) return null;
	const data = event.data as SplitMessage | null;
	return data && data.yardSplit === "at" && typeof data.href === "string" ? data : null;
}

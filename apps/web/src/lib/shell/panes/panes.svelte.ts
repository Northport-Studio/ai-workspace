/**
 * The shell's split panes and document tabs (F42): the live state over the pure pane tree of
 * `#lib/workspace/layout.ts`. Each pane has its own strip of tabs; a tab is in one pane only. Split right or down,
 * close a tab (and reopen it), zoom a pane, drag a tab to another pane or to a pane's edge. Kept in this browser
 * (`yard:panes`), so a reload finds the same panes.
 *
 * A pane has at most one tab that is not pinned: its current tab, which every navigation reuses. A tab stays when it
 * is pinned, by hand, by dragging it, or by asking for a tab of its own. Pinned is only that: it keeps its place in
 * the strip and closes like any other.
 *
 * What a tab shows is the caller's: a tab is a key (an address, usually) with a title and an icon.
 */
import { untrack } from "svelte";
import type { DocTab, IconName } from "@yard/shared/ui";
import { closePane, MAX_PANES, moveTab, PANE_ZOOM, paneById, paneOfTab, panesOf, readLayout, renameTab, resetLayout, setActive, single, splitPane, stepZoom, syncTabs, type PaneLeaf, type PaneNode, type PaneSide, type PaneZooms } from "#lib/workspace/layout.ts";

export const PANES_KEY = "yard:panes";
/** Closed tabs kept for ⌘⇧T. */
export const CLOSED_MAX = 20;

export interface TabInfo {
	title: string;
	icon?: IconName;
	dirty?: boolean;
	/** Its title is still being looked up (the strip shows "Loading…" in place of a raw id). Not kept. */
	loading?: boolean;
}

/** What a tab whose title is on its way shows. */
export const LOADING_TITLE = "Loading…";

/** Query params that ask for something once (`?new=1` makes a doc, `in` is where): a tab never goes back to them. */
const ONE_SHOT = ["new", "in"];

/** The query a tab returns to: the page's, without its one-shot asks, so going back to a tab never repeats one. */
export function tabSearch(search: string): string {
	const params = new URLSearchParams(search);
	for (const name of ONE_SHOT) params.delete(name);
	const rest = params.toString();
	return rest ? `?${rest}` : "";
}

export interface ClosedTab {
	key: string;
	info: TabInfo;
	/** The pane it was in (it reopens there while that pane is still there). */
	pane: string;
}

type Store = Pick<Storage, "getItem" | "setItem">;

const sideOf = (dir: "right" | "down" | PaneSide): PaneSide => (dir === "down" ? "bottom" : dir);

/** Split `splitId`'s child `index` to `fraction` of the room from it to the end; the children after it keep their proportions. */
export function resizeFrom(node: PaneNode, splitId: string, index: number, fraction: number): PaneNode {
	if (node.kind === "pane") return node;
	if (node.id !== splitId) return { ...node, children: node.children.map((child) => resizeFrom(child, splitId, index, fraction)) };
	if (index < 0 || index >= node.children.length - 1) return node;
	const sizes = [...node.sizes];
	const rest = sizes.slice(index).reduce((a, b) => a + b, 0);
	const old = sizes[index]!;
	const share = Math.min(0.9, Math.max(0.1, fraction)) * rest;
	const scale = rest - old > 0 ? (rest - share) / (rest - old) : 0;
	sizes[index] = share;
	for (let i = index + 1; i < sizes.length; i++) sizes[i] = sizes[i]! * scale;
	return { ...node, sizes };
}

export class PaneState {
	tree = $state.raw<PaneNode>(single());
	focused = $state("p1");
	zoom = $state.raw<PaneZooms>({});
	/** Title and icon of each open tab. */
	info = $state.raw<Record<string, TabInfo>>({});
	pinned = $state.raw<string[]>([]);
	closed = $state.raw<ClosedTab[]>([]);
	readonly #store: Store | null;
	#next: "tab" | "right" | null = null;

	constructor(opts: { storage?: Store | null } = {}) {
		this.#store = opts.storage === undefined ? (typeof localStorage === "undefined" ? null : localStorage) : opts.storage;
		this.#read();
	}

	get panes(): PaneLeaf[] {
		return panesOf(this.tree);
	}
	get focusedPane(): PaneLeaf {
		return paneById(this.tree, this.focused) ?? this.panes[0]!;
	}
	/** The tab the focused pane shows. */
	get active(): string | null {
		return this.focusedPane.active;
	}
	get canSplit(): boolean {
		return this.panes.length < MAX_PANES;
	}
	zoomOf(pane: string): number {
		return this.zoom[pane] ?? PANE_ZOOM.normal;
	}

	/** A pane's strip: the pinned tabs and the current one (`preview`), in their order. */
	tabsOf(pane: PaneLeaf): DocTab[] {
		const pinned = new Set(this.pinned);
		return pane.tabs.map((id) => ({ id, title: this.info[id]?.loading ? LOADING_TITLE : (this.info[id]?.title ?? id), icon: this.info[id]?.icon, dirty: this.info[id]?.dirty, pinned: pinned.has(id), preview: !pinned.has(id) }));
	}

	/**
	 * Opens `key` in a tab that stays (or shows it where it is already open, and keeps it). `split` opens it in a new
	 * pane beside the focused one.
	 */
	open(key: string, info: TabInfo, opts: { pane?: string; split?: "right" | "down" } = {}): void {
		this.#keep([key]);
		this.info = { ...untrack(() => this.info), [key]: info };
		const tree = untrack(() => this.tree);
		const at = paneOfTab(tree, key);
		if (opts.split && this.canSplit) {
			const { tree: next, id } = splitPane(tree, opts.pane ?? untrack(() => this.focused), sideOf(opts.split), [key]);
			this.#set(next, id);
		} else if (at && !opts.pane) this.#set(setActive(tree, at.id, key), at.id);
		else {
			const pane = opts.pane && paneById(tree, opts.pane) ? opts.pane : untrack(() => this.focusedPane).id;
			this.#set(at ? moveTab(tree, key, pane) : setActive(tree, pane, key), pane);
		}
	}

	/** The next address gets a tab of its own (or a pane of its own) that stays. Asked for once. */
	openNext(where: "tab" | "right"): void {
		this.#next = where;
	}

	/** The page got where `openNext` was asked for. Still unused: it was the page already, so its tab stays. */
	openedNext(): void {
		if (this.#next) this.pin();
		this.#next = null;
	}

	/**
	 * The page went to `key`: the focused pane's current tab becomes it, whatever app it is in. An address already open
	 * is shown where it is; a pane with only pinned tabs gets a current one at the end.
	 */
	navigate(key: string, info: TabInfo): void {
		const next = this.#next;
		this.#next = null;
		const tree = untrack(() => this.tree);
		const at = paneOfTab(tree, key);
		if (next) return this.open(key, info, next === "right" && !at ? { split: "right" } : {});
		const pane = at ?? untrack(() => this.focusedPane);
		const from = at ? key : this.#currentOf(pane);
		const { [from ?? key]: _gone, ...rest } = untrack(() => this.info);
		this.info = { ...rest, [key]: info };
		this.#set(setActive(from ? renameTab(tree, from, key) : tree, pane.id, key), pane.id);
	}

	/** Closes the other tabs of `key`'s pane, or only those after it. */
	closeOthers(key: string, which: "others" | "after" = "others"): void {
		const tabs = paneOfTab(untrack(() => this.tree), key)?.tabs ?? [];
		for (const id of which === "after" ? tabs.slice(tabs.indexOf(key) + 1) : tabs.filter((k) => k !== key)) this.closeTab(id);
	}

	/** Updates a tab's title, icon or unsaved mark. */
	describe(key: string, info: Partial<TabInfo>): void {
		const now = untrack(() => this.info);
		if (!now[key]) return;
		this.info = { ...now, [key]: { ...now[key]!, ...info } };
		this.#save();
	}

	select(pane: string, key: string): void {
		this.#set(setActive(untrack(() => this.tree), pane, key), pane);
	}

	focus(pane: string): void {
		if (pane === untrack(() => this.focused) || !paneById(untrack(() => this.tree), pane)) return;
		this.focused = pane;
		this.#save();
	}

	/** Closes a tab (the focused pane's, by default). False when nothing closed. */
	closeTab(key: string | null = untrack(() => this.active)): boolean {
		const tree = untrack(() => this.tree);
		if (!key) return false;
		const pane = paneOfTab(tree, key);
		if (!pane) return false;
		this.#remember([key], pane.id);
		const keys = panesOf(tree).flatMap((p) => p.tabs).filter((k) => k !== key);
		this.#forget([key]);
		this.#set(syncTabs(tree, keys, pane.id), pane.id);
		return true;
	}

	/** Reopens the last closed tab where it was, to stay. */
	reopen(): string | null {
		const [last, ...rest] = untrack(() => this.closed);
		if (!last) return null;
		this.closed = rest;
		const pane = paneById(untrack(() => this.tree), last.pane) ? last.pane : undefined;
		this.open(last.key, last.info, { pane });
		return last.key;
	}

	/** A new pane beside `pane`; it takes the pane's shown tab when the pane has another to show. */
	split(dir: "right" | "down", pane = untrack(() => this.focused)): string | null {
		const tree = untrack(() => this.tree);
		const at = paneById(tree, pane);
		if (!at || !this.canSplit) return null;
		const take = at.active && at.tabs.length > 1 ? [at.active] : [];
		const { tree: next, id } = splitPane(tree, pane, sideOf(dir), take);
		if (id === pane) return null;
		this.#set(next, id);
		return id;
	}

	/** Closes a pane and its tabs (which can be reopened); the last pane stays. */
	closePane(pane = untrack(() => this.focused)): boolean {
		const tree = untrack(() => this.tree);
		const at = paneById(tree, pane);
		if (!at || panesOf(tree).length < 2) return false;
		this.#remember(at.tabs, pane);
		this.#forget(at.tabs);
		const next = closePane(tree, pane);
		this.#set(next, panesOf(next)[0]!.id);
		return true;
	}

	/** Keeps a tab open: the next navigation opens a current tab beside it. */
	pin(key: string | null = untrack(() => this.active)): void {
		if (!key || !paneOfTab(untrack(() => this.tree), key)) return;
		this.#keep([key]);
		this.#save();
	}

	/** Pins a tab, or lets it go: it is its pane's current tab then, shown, in place of the one that was (closed). */
	togglePin(key: string | null = untrack(() => this.active)): void {
		if (!key || !untrack(() => this.pinned).includes(key)) return this.pin(key);
		const pane = paneOfTab(untrack(() => this.tree), key);
		if (!pane) return;
		const was = this.#currentOf(pane);
		this.pinned = untrack(() => this.pinned).filter((k) => k !== key);
		this.select(pane.id, key);
		if (was) this.closeTab(was);
	}

	/** ⌘= / ⌘- / ⌘0 on a pane. */
	zoomStep(direction: 1 | -1 | 0, pane = untrack(() => this.focused)): void {
		const at = stepZoom(this.zoomOf(pane), direction);
		const { [pane]: _, ...rest } = untrack(() => this.zoom);
		this.zoom = at === PANE_ZOOM.normal ? rest : { ...rest, [pane]: at };
		this.#save();
	}

	/** A tab dragged into a strip (before `before`, else at its end), or to a pane's edge (a new pane there): it stays. */
	drop(key: string, pane: string, where: { before?: string | null; side?: PaneSide } = {}): void {
		const tree = untrack(() => this.tree);
		const into = paneById(tree, pane);
		if (!paneOfTab(tree, key) || !into) return;
		this.#keep([key]);
		if (where.side && this.canSplit) {
			const { tree: next, id } = splitPane(tree, pane, where.side, [key]);
			this.#set(next, id);
		} else if (where.before || !into.tabs.includes(key)) this.#set(moveTab(tree, key, pane, where.before), pane);
		else {
			// The end of its own strip: every other tab goes before it.
			const order = into.tabs.filter((k) => k !== key);
			this.#set(setActive(order.reduce((t, k) => moveTab(t, k, pane, key), tree), pane, key), pane);
		}
	}

	resize(splitId: string, index: number, fraction: number): void {
		this.tree = resizeFrom(untrack(() => this.tree), splitId, index, fraction);
		this.#save();
	}

	/** One pane with every tab again; the focused pane's current tab is the one pane's, the others' stay. */
	reset(): void {
		const tree = untrack(() => this.tree);
		const focused = untrack(() => this.focusedPane).id;
		this.#keep(panesOf(tree).filter((p) => p.id !== focused).flatMap((p) => p.tabs));
		const next = resetLayout(tree, focused);
		this.zoom = {};
		this.#set(next, next.id);
	}

	/** The pane's one tab that is not pinned. */
	#currentOf(pane: PaneLeaf): string | undefined {
		const pinned = untrack(() => this.pinned);
		return pane.tabs.find((k) => !pinned.includes(k));
	}

	#keep(keys: string[]): void {
		this.pinned = [...new Set([...untrack(() => this.pinned), ...keys])];
	}

	#remember(keys: string[], pane: string): void {
		const info = untrack(() => this.info);
		const add = keys.toReversed().map((key) => ({ key, info: info[key] ?? { title: key }, pane }));
		this.closed = [...add, ...untrack(() => this.closed).filter((c) => !keys.includes(c.key))].slice(0, CLOSED_MAX);
	}

	#forget(keys: string[]): void {
		const { ...info } = untrack(() => this.info);
		for (const key of keys) delete info[key];
		this.info = info;
		this.pinned = untrack(() => this.pinned).filter((k) => !keys.includes(k));
	}

	#set(tree: PaneNode, focused: string): void {
		this.tree = tree;
		this.focused = paneById(tree, focused) ? focused : panesOf(tree)[0]!.id;
		const ids = new Set(panesOf(tree).map((p) => p.id));
		const zoom = untrack(() => this.zoom);
		if (Object.keys(zoom).some((id) => !ids.has(id))) this.zoom = Object.fromEntries(Object.entries(zoom).filter(([id]) => ids.has(id)));
		this.#save();
	}

	#read(): void {
		let raw: string | null = null;
		try {
			raw = this.#store?.getItem(PANES_KEY) ?? null;
		} catch {
			return;
		}
		const layout = readLayout(raw);
		if (!layout) return;
		const value = JSON.parse(raw!) as { info?: unknown; pinned?: unknown };
		const pinned = new Set(Array.isArray(value.pinned) ? value.pinned.filter((k) => typeof k === "string") : []);
		// State from before there was one current tab: a pane's pile of tabs nobody pinned is the one it shows, else its last.
		const kept = panesOf(layout.tree).flatMap((p) => {
			const loose = p.tabs.filter((k) => !pinned.has(k));
			const current = p.active && loose.includes(p.active) ? p.active : loose.at(-1);
			return p.tabs.filter((k) => pinned.has(k) || k === current);
		});
		const keys = new Set(kept);
		const info: Record<string, TabInfo> = {};
		if (value.info && typeof value.info === "object") {
			for (const [key, v] of Object.entries(value.info as Record<string, unknown>)) {
				const title = (v as { title?: unknown } | null)?.title;
				if (keys.has(key) && typeof title === "string") info[key] = { title: title.slice(0, 200), icon: (v as { icon?: IconName }).icon };
			}
		}
		this.tree = syncTabs(layout.tree, kept, layout.focused);
		this.focused = layout.focused;
		this.zoom = layout.zoom ?? {};
		this.info = info;
		this.pinned = kept.filter((k) => pinned.has(k));
	}

	#save(): void {
		try {
			const info = Object.fromEntries(Object.entries(untrack(() => this.info)).map(([k, v]) => [k, { title: v.title, icon: v.icon }]));
			this.#store?.setItem(PANES_KEY, JSON.stringify({ tree: untrack(() => this.tree), focused: untrack(() => this.focused), zoom: untrack(() => this.zoom), info, pinned: untrack(() => this.pinned) }));
		} catch {
			// Storage full or off: the panes still work for this visit.
		}
	}
}

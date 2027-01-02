/**
 * The shell's split panes and document tabs (F42): the live state over the pure pane tree of
 * `#lib/workspace/layout.ts`. Each pane has its own strip of tabs; a tab is in one pane only. Split right or down,
 * close a tab (and reopen it), pin a tab (pinned tabs sit first and are not closed by ⌘W), zoom a pane, drag a tab
 * to another pane or to a pane's edge. Kept in this browser (`yard:panes`), so a reload finds the same panes.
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
	pinned: boolean;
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

	/** A pane's strip, pinned tabs first. */
	tabsOf(pane: PaneLeaf): DocTab[] {
		const pinned = new Set(this.pinned);
		const order = [...pane.tabs.filter((k) => pinned.has(k)), ...pane.tabs.filter((k) => !pinned.has(k))];
		return order.map((id) => ({ id, title: this.info[id]?.loading ? LOADING_TITLE : (this.info[id]?.title ?? id), icon: this.info[id]?.icon, dirty: this.info[id]?.dirty, pinned: pinned.has(id) }));
	}

	/** Opens `key` (or shows it where it is already open). `split` opens it in a new pane beside the focused one. */
	open(key: string, info: TabInfo, opts: { pane?: string; split?: "right" | "down" } = {}): void {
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

	/** The next address gets a tab of its own (or a pane of its own), whatever `navigate` would reuse. Asked for once. */
	openNext(where: "tab" | "right" | null): void {
		this.#next = where;
	}

	/**
	 * The page went to `key`. Like a browser, moving around inside an app stays in its tab: the focused pane's tab for
	 * which `sameApp` holds (the shown one first) becomes `key`. A pinned tab keeps its page; an address already open is
	 * shown where it is; anything else gets a new tab.
	 */
	navigate(key: string, info: TabInfo, sameApp: (open: string) => boolean): void {
		const next = this.#next;
		this.#next = null;
		const tree = untrack(() => this.tree);
		if (next === "right" && !paneOfTab(tree, key)) return this.open(key, info, { split: "right" });
		if (next || paneOfTab(tree, key)) return this.open(key, info);
		const pane = untrack(() => this.focusedPane);
		const pinned = untrack(() => this.pinned);
		const reusable = (open: string) => !pinned.includes(open) && sameApp(open);
		const from = pane.active && reusable(pane.active) ? pane.active : pane.tabs.find(reusable);
		if (!from) return this.open(key, info);
		const { [from]: _gone, ...rest } = untrack(() => this.info);
		this.info = { ...rest, [key]: info };
		this.#set(setActive(renameTab(tree, from, key), pane.id, key), pane.id);
	}

	/** Closes the other unpinned tabs of `key`'s pane, or only those after it. */
	closeOthers(key: string, which: "others" | "after" = "others"): void {
		const pane = paneOfTab(untrack(() => this.tree), key);
		if (!pane) return;
		const order = this.tabsOf(pane).map((t) => t.id);
		const from = order.indexOf(key);
		for (const id of order.filter((id, i) => (which === "after" ? i > from : id !== key))) this.closeTab(id);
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

	/** Closes a tab (the focused pane's, by default). A pinned tab stays unless `force`. False when nothing closed. */
	closeTab(key: string | null = untrack(() => this.active), opts: { force?: boolean } = {}): boolean {
		const tree = untrack(() => this.tree);
		if (!key) return false;
		const pane = paneOfTab(tree, key);
		if (!pane) return false;
		const pinned = untrack(() => this.pinned).includes(key);
		if (pinned && !opts.force) return false;
		this.#remember([key], pane.id);
		const keys = panesOf(tree).flatMap((p) => p.tabs).filter((k) => k !== key);
		this.#forget([key]);
		this.#set(syncTabs(tree, keys, pane.id), pane.id);
		return true;
	}

	/** Reopens the last closed tab, where it was. */
	reopen(): string | null {
		const [last, ...rest] = untrack(() => this.closed);
		if (!last) return null;
		this.closed = rest;
		const pane = paneById(untrack(() => this.tree), last.pane) ? last.pane : undefined;
		this.open(last.key, last.info, { pane });
		if (last.pinned) this.pinned = [...untrack(() => this.pinned), last.key];
		this.#save();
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

	togglePin(key: string | null = untrack(() => this.active)): void {
		if (!key || !paneOfTab(untrack(() => this.tree), key)) return;
		const now = untrack(() => this.pinned);
		this.pinned = now.includes(key) ? now.filter((k) => k !== key) : [...now, key];
		this.#save();
	}

	/** ⌘= / ⌘- / ⌘0 on a pane. */
	zoomStep(direction: 1 | -1 | 0, pane = untrack(() => this.focused)): void {
		const at = stepZoom(this.zoomOf(pane), direction);
		const { [pane]: _, ...rest } = untrack(() => this.zoom);
		this.zoom = at === PANE_ZOOM.normal ? rest : { ...rest, [pane]: at };
		this.#save();
	}

	/** A tab dragged to another pane (before `before`), or to a pane's edge (a new pane there). */
	drop(key: string, pane: string, where: { before?: string | null; side?: PaneSide } = {}): void {
		const tree = untrack(() => this.tree);
		if (!paneOfTab(tree, key) || !paneById(tree, pane)) return;
		if (where.side && this.canSplit) {
			const { tree: next, id } = splitPane(tree, pane, where.side, [key]);
			this.#set(next, id);
			return;
		}
		this.#set(moveTab(tree, key, pane, where.before), pane);
	}

	resize(splitId: string, index: number, fraction: number): void {
		this.tree = resizeFrom(untrack(() => this.tree), splitId, index, fraction);
		this.#save();
	}

	/** One pane with every tab again. */
	reset(): void {
		const tree = untrack(() => this.tree);
		const next = resetLayout(tree, untrack(() => this.focused));
		this.zoom = {};
		this.#set(next, next.id);
	}

	#remember(keys: string[], pane: string): void {
		const info = untrack(() => this.info);
		const pinned = untrack(() => this.pinned);
		const add = keys.toReversed().map((key) => ({ key, info: info[key] ?? { title: key }, pane, pinned: pinned.includes(key) }));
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
		const keys = new Set(panesOf(layout.tree).flatMap((p) => p.tabs));
		const info: Record<string, TabInfo> = {};
		if (value.info && typeof value.info === "object") {
			for (const [key, v] of Object.entries(value.info as Record<string, unknown>)) {
				const title = (v as { title?: unknown } | null)?.title;
				if (keys.has(key) && typeof title === "string") info[key] = { title: title.slice(0, 200), icon: (v as { icon?: IconName }).icon };
			}
		}
		this.tree = layout.tree;
		this.focused = layout.focused;
		this.zoom = layout.zoom ?? {};
		this.info = info;
		this.pinned = Array.isArray(value.pinned) ? value.pinned.filter((k): k is string => typeof k === "string" && keys.has(k)) : [];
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

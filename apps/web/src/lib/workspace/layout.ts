/**
 * The work area as panes, like an editor's: a tree of rows and columns with their sizes, whose leaves are panes, each
 * with its own tabs (keys of `OpenTabs`) and the one it shows. Pure functions over plain values; the live system is
 * `layout.svelte.ts`. A tab is in one pane only. With one pane the work area is what it always was.
 */

export interface PaneLeaf {
	kind: "pane";
	id: string;
	/** Keys of `OpenTabs`, in the strip's order. */
	tabs: string[];
	/** The tab it shows; null shows Home. */
	active: string | null;
}

export interface PaneSplit {
	kind: "split";
	id: string;
	/** `x` lays its children left to right (columns), `y` top to bottom (rows). */
	axis: "x" | "y";
	children: PaneNode[];
	/** Shares of the split's length, one per child, adding up to 1. */
	sizes: number[];
}

export type PaneNode = PaneLeaf | PaneSplit;
export type PaneSide = "left" | "right" | "top" | "bottom";

/** No pane gets less than this share of its split from a resize. */
export const MIN_SHARE = 0.1;
/** More would not fit a window, and a stored tree past it is not to be trusted. */
export const MAX_PANES = 4;
const MAX_DEPTH = 6;

/** A pane's own zoom, in percent: apart from the browser's (the page itself never zooms, `no-page-zoom.ts`). */
export const PANE_ZOOM = { min: 50, max: 200, normal: 100 } as const;
const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

/** Zoom by pane id; a pane at 100 % has no entry. */
export type PaneZooms = Record<string, number>;

/** The next zoom step in or out from `zoom` (⌘+ and ⌘−), or 100 % again for `0`. */
export function stepZoom(zoom: number, direction: 1 | -1 | 0): number {
	if (direction === 0) return PANE_ZOOM.normal;
	if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom) ?? PANE_ZOOM.max;
	return [...ZOOM_STEPS].reverse().find((step) => step < zoom) ?? PANE_ZOOM.min;
}

/** Zooms kept for panes the tree has, each within 50–200 %, none at 100 %. */
export function tidyZooms(value: unknown, tree: PaneNode): PaneZooms {
	if (!value || typeof value !== "object") return {};
	const ids = new Set(panesOf(tree).map((pane) => pane.id));
	const out: PaneZooms = {};
	for (const [id, zoom] of Object.entries(value as Record<string, unknown>)) {
		if (!ids.has(id) || typeof zoom !== "number" || !Number.isFinite(zoom)) continue;
		const at = Math.round(Math.min(PANE_ZOOM.max, Math.max(PANE_ZOOM.min, zoom)));
		if (at !== PANE_ZOOM.normal) out[id] = at;
	}
	return out;
}

export const single = (tabs: string[] = [], active: string | null = null, id = "p1"): PaneLeaf => ({ kind: "pane", id, tabs, active });

/** Every pane, left to right and top to bottom. */
export function panesOf(node: PaneNode): PaneLeaf[] {
	return node.kind === "pane" ? [node] : node.children.flatMap(panesOf);
}

export const paneById = (node: PaneNode, id: string): PaneLeaf | null => panesOf(node).find((pane) => pane.id === id) ?? null;
export const paneOfTab = (node: PaneNode, key: string): PaneLeaf | null => panesOf(node).find((pane) => pane.tabs.includes(key)) ?? null;

function ids(node: PaneNode): string[] {
	return node.kind === "pane" ? [node.id] : [node.id, ...node.children.flatMap(ids)];
}

/** An id no node of the tree has: `p<n>` for a pane, `s<n>` for a split. */
export function freshId(node: PaneNode, prefix: "p" | "s"): string {
	const taken = new Set(ids(node));
	let n = 1;
	while (taken.has(`${prefix}${n}`)) n++;
	return `${prefix}${n}`;
}

/** The tree with each node `fn` gives back in place of the one it was given (children first). */
function mapTree(node: PaneNode, fn: (node: PaneNode) => PaneNode | null): PaneNode | null {
	if (node.kind === "pane") return fn(node);
	const kept: PaneNode[] = [];
	const sizes: number[] = [];
	node.children.forEach((child, at) => {
		const next = mapTree(child, fn);
		if (next) {
			kept.push(next);
			sizes.push(node.sizes[at] ?? 0);
		}
	});
	if (!kept.length) return null;
	const tidied = tidy({ ...node, children: kept, sizes });
	// A split left with one child is that child, which `fn` has already seen.
	return tidied.kind === "split" && tidied.id === node.id ? fn(tidied) : tidied;
}

/** Sizes that add up to 1; a split of one child is that child; a child split along the same axis is merged in. */
function tidy(split: PaneSplit): PaneNode {
	if (split.children.length === 1) return split.children[0]!;
	const children: PaneNode[] = [];
	const sizes: number[] = [];
	const total = split.sizes.reduce((sum, size) => sum + (size > 0 ? size : 0), 0);
	split.children.forEach((child, at) => {
		const share = total > 0 ? Math.max(0, split.sizes[at] ?? 0) / total : 1 / split.children.length;
		if (child.kind === "split" && child.axis === split.axis) {
			child.children.forEach((inner, i) => {
				children.push(inner);
				sizes.push(share * (child.sizes[i] ?? 0));
			});
		} else {
			children.push(child);
			sizes.push(share);
		}
	});
	return { ...split, children, sizes };
}

function updatePane(node: PaneNode, id: string, fn: (pane: PaneLeaf) => PaneLeaf | null): PaneNode | null {
	return mapTree(node, (at) => (at.kind === "pane" && at.id === id ? fn(at) : at));
}

/** The pane to show when the tab at `at` goes: the one after it, else the one before. */
function neighbourOf(tabs: string[], key: string): string | null {
	const at = tabs.indexOf(key);
	if (at < 0) return null;
	return tabs[at + 1] ?? tabs[at - 1] ?? null;
}

/** The tab a pane shows next when `key` leaves it. */
export function nextInPane(node: PaneNode, key: string): string | null {
	const pane = paneOfTab(node, key);
	return pane ? neighbourOf(pane.tabs, key) : null;
}

const axisOf = (side: PaneSide): "x" | "y" => (side === "left" || side === "right" ? "x" : "y");
const before = (side: PaneSide): boolean => side === "left" || side === "top";

/**
 * A new pane beside `paneId` (`left`/`right` a new column, `top`/`bottom` a new row) holding `tabs`, which leave the
 * panes they were in. The pane it is beside gives it half its room. Returns the tree and the new pane's id.
 */
export function splitPane(node: PaneNode, paneId: string, side: PaneSide, tabs: string[], active: string | null = tabs[0] ?? null): { tree: PaneNode; id: string } {
	if (!paneById(node, paneId) || panesOf(node).length >= MAX_PANES) return { tree: node, id: paneId };
	const id = freshId(node, "p");
	const pane = single(tabs, active, id);
	const axis = axisOf(side);
	const placed = (target: PaneNode): PaneNode[] => (before(side) ? [pane, target] : [target, pane]);
	const inSplit = (split: PaneSplit): PaneSplit | null => {
		const at = split.children.findIndex((child) => child.kind === "pane" && child.id === paneId);
		if (at < 0 || split.axis !== axis) return null;
		const half = (split.sizes[at] ?? 0) / 2;
		const children = [...split.children];
		const sizes = [...split.sizes];
		children.splice(before(side) ? at : at + 1, 0, pane);
		sizes.splice(at, 1, half, half);
		return { ...split, children, sizes };
	};
	let done = false;
	const splitId = freshId(node, "s");
	const walk = (at: PaneNode): PaneNode => {
		if (at.kind === "pane") {
			if (at.id !== paneId || done) return at;
			done = true;
			return { kind: "split", id: splitId, axis, children: placed(at), sizes: [0.5, 0.5] };
		}
		const grown = done ? null : inSplit(at);
		if (grown) {
			done = true;
			return grown;
		}
		return { ...at, children: at.children.map(walk) };
	};
	return { tree: withoutTabs(walk(node), tabs, id), id };
}

/**
 * A new pane on the line between the children `index - 1` and `index` of split `splitId`. The two give it a third of
 * their room each.
 */
export function insertPane(node: PaneNode, splitId: string, index: number, tabs: string[], active: string | null = tabs[0] ?? null): { tree: PaneNode; id: string } {
	if (panesOf(node).length >= MAX_PANES) return { tree: node, id: "" };
	const id = freshId(node, "p");
	let found = false;
	const walk = (at: PaneNode): PaneNode => {
		if (at.kind === "pane") return at;
		if (at.id !== splitId || index < 1 || index >= at.children.length) return { ...at, children: at.children.map(walk) };
		found = true;
		const sizes = [...at.sizes];
		const a = sizes[index - 1] ?? 0;
		const b = sizes[index] ?? 0;
		sizes.splice(index - 1, 2, (a * 2) / 3, (a + b) / 3, (b * 2) / 3);
		const children = [...at.children];
		children.splice(index, 0, single(tabs, active, id));
		return { ...at, children, sizes };
	};
	const tree = walk(node);
	return found ? { tree: withoutTabs(tree, tabs, id), id } : { tree: node, id: "" };
}

/** `tabs` out of every pane but `keepIn`; a pane left with none goes. */
function withoutTabs(node: PaneNode, tabs: string[], keepIn: string): PaneNode {
	if (!tabs.length) return node;
	const gone = new Set(tabs);
	return (
		mapTree(node, (at) => {
			if (at.kind !== "pane" || at.id === keepIn || !at.tabs.some((key) => gone.has(key))) return at;
			const left = at.tabs.filter((key) => !gone.has(key));
			if (!left.length) return null;
			const active = at.active && gone.has(at.active) ? pickAfter(at.tabs, at.active, gone) : at.active;
			return { ...at, tabs: left, active };
		}) ?? node
	);
}

/** The nearest tab after `key` (else before it) that is not going. */
function pickAfter(tabs: string[], key: string, gone: Set<string>): string | null {
	const at = tabs.indexOf(key);
	for (let i = at + 1; i < tabs.length; i++) if (!gone.has(tabs[i]!)) return tabs[i]!;
	for (let i = at - 1; i >= 0; i--) if (!gone.has(tabs[i]!)) return tabs[i]!;
	return null;
}

/** Moves the line before child `index` of split `splitId` so child `index - 1` ends at `share` of the pair's room. */
export function resizeSplit(node: PaneNode, splitId: string, index: number, share: number): PaneNode {
	const walk = (at: PaneNode): PaneNode => {
		if (at.kind === "pane") return at;
		if (at.id !== splitId || index < 1 || index >= at.children.length) return { ...at, children: at.children.map(walk) };
		const pair = (at.sizes[index - 1] ?? 0) + (at.sizes[index] ?? 0);
		const min = Math.min(MIN_SHARE, pair / 2);
		const first = Math.min(pair - min, Math.max(min, share * pair));
		const sizes = [...at.sizes];
		sizes[index - 1] = first;
		sizes[index] = pair - first;
		return { ...at, sizes };
	};
	return walk(node);
}

/** The pane goes and its neighbours take its room; the last pane stays. Its tabs go with it unless `into` takes them. */
export function closePane(node: PaneNode, paneId: string, into?: string): PaneNode {
	const panes = panesOf(node);
	const pane = panes.find((at) => at.id === paneId);
	if (!pane || panes.length < 2) return node;
	const target = into && into !== paneId ? into : null;
	return (
		mapTree(node, (at) => {
			if (at.kind !== "pane") return at;
			if (at.id === paneId) return null;
			if (at.id === target) return { ...at, tabs: [...at.tabs, ...pane.tabs.filter((key) => !at.tabs.includes(key))] };
			return at;
		}) ?? node
	);
}

/** One pane again with every tab, in the panes' order; it shows what the focused pane showed. */
export function resetLayout(node: PaneNode, focused: string | null): PaneLeaf {
	const panes = panesOf(node);
	const active = (focused ? paneById(node, focused) : null)?.active ?? panes[0]?.active ?? null;
	return single([...new Set(panes.flatMap((pane) => pane.tabs))], active, panes[0]?.id ?? "p1");
}

/** `key` into pane `paneId`, before `beforeKey` (else at the end), shown there; it leaves the pane it was in. */
export function moveTab(node: PaneNode, key: string, paneId: string, beforeKey?: string | null): PaneNode {
	if (!paneById(node, paneId)) return node;
	const from = paneOfTab(node, key);
	if (from?.id === paneId && !beforeKey) return setActive(node, paneId, key);
	const moved = from && from.id !== paneId ? withoutTabs(node, [key], paneId) : node;
	return (
		updatePane(moved, paneId, (pane) => {
			const tabs = pane.tabs.filter((other) => other !== key);
			const at = beforeKey ? tabs.indexOf(beforeKey) : -1;
			tabs.splice(at < 0 ? tabs.length : at, 0, key);
			return { ...pane, tabs, active: key };
		}) ?? node
	);
}

/** The tab `from` becomes `to`, in its place in its pane's strip (the pane keeps showing it when it did). */
export function renameTab(node: PaneNode, from: string, to: string): PaneNode {
	const pane = paneOfTab(node, from);
	if (!pane || from === to) return node;
	return updatePane(node, pane.id, (at) => ({ ...at, tabs: at.tabs.map((key) => (key === from ? to : key)), active: at.active === from ? to : at.active })) ?? node;
}

export function setActive(node: PaneNode, paneId: string, key: string | null): PaneNode {
	return updatePane(node, paneId, (pane) => (pane.active === key ? pane : { ...pane, active: key, tabs: key && !pane.tabs.includes(key) ? [...pane.tabs, key] : pane.tabs })) ?? node;
}

/**
 * The tree after the open tabs changed: a tab that was closed leaves its pane (which shows its neighbour, and goes
 * when it was its last, unless it is the only pane), a new one joins `focused`. With one pane, its tabs are `keys` in
 * their order, as the strip always was.
 */
export function syncTabs(node: PaneNode, keys: string[], focused: string): PaneNode {
	const open = new Set(keys);
	const panes = panesOf(node);
	if (panes.length === 1) {
		const pane = panes[0]!;
		const active = pane.active && !open.has(pane.active) ? neighbourIn(pane.tabs, pane.active, open) : pane.active;
		return same(pane.tabs, keys) && active === pane.active ? node : { ...pane, tabs: [...keys], active };
	}
	const placed = new Set(panes.flatMap((pane) => pane.tabs));
	const added = keys.filter((key) => !placed.has(key));
	const target = paneById(node, focused) ? focused : panes[0]!.id;
	let changed = added.length > 0;
	const next = mapTree(node, (at) => {
		if (at.kind !== "pane") return at;
		const tabs = at.tabs.filter((key) => open.has(key));
		const plus = at.id === target ? added : [];
		if (tabs.length === at.tabs.length && !plus.length) return at;
		changed = true;
		if (!tabs.length && !plus.length) return null;
		const active = at.active && !open.has(at.active) ? neighbourIn(at.tabs, at.active, open) : at.active;
		return { ...at, tabs: [...tabs, ...plus], active };
	});
	if (!changed) return node;
	return next ?? single([], null, target);
}

function neighbourIn(tabs: string[], key: string, open: Set<string>): string | null {
	return pickAfter(tabs, key, new Set(tabs.filter((other) => !open.has(other))));
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((key, i) => key === b[i]);

/**
 * Where a point in a pane's body falls: a band along each edge (a share of its width or height, kept between `min`
 * and `max` pixels) is that side; the rest is the middle. The nearest edge wins in a corner.
 */
export function zoneAt(rect: { left: number; top: number; width: number; height: number }, x: number, y: number, band = { share: 0.2, min: 32, max: 120 }): PaneSide | "middle" | null {
	const dx = x - rect.left;
	const dy = y - rect.top;
	if (dx < 0 || dy < 0 || dx > rect.width || dy > rect.height) return null;
	const across = Math.min(band.max, Math.max(band.min, rect.width * band.share));
	const down = Math.min(band.max, Math.max(band.min, rect.height * band.share));
	const near: [PaneSide, number][] = [
		["left", dx / across],
		["right", (rect.width - dx) / across],
		["top", dy / down],
		["bottom", (rect.height - dy) / down],
	];
	const [side, depth] = near.reduce((a, b) => (b[1] < a[1] ? b : a));
	return depth <= 1 ? side : "middle";
}

/** What a drop at a side makes, in words: "a new column on the right". */
export function sideWords(side: PaneSide): string {
	return side === "left" ? "a new column on the left" : side === "right" ? "a new column on the right" : side === "top" ? "a new row above" : "a new row below";
}

// ── Stored ────────────────────────────────────────────────────────────

function readNode(value: unknown, depth: number, seen: Set<string>): PaneNode | null {
	if (!value || typeof value !== "object" || depth > MAX_DEPTH) return null;
	const node = value as Record<string, unknown>;
	if (typeof node.id !== "string" || !/^[ps]\d{1,4}$/.test(node.id) || seen.has(node.id)) return null;
	seen.add(node.id);
	if (node.kind === "pane") {
		const tabs = Array.isArray(node.tabs) ? [...new Set(node.tabs.filter((key): key is string => typeof key === "string" && key.length > 0 && key.length < 600))] : [];
		const active = typeof node.active === "string" && tabs.includes(node.active) ? node.active : null;
		return { kind: "pane", id: node.id, tabs, active };
	}
	if (node.kind !== "split" || (node.axis !== "x" && node.axis !== "y") || !Array.isArray(node.children) || !Array.isArray(node.sizes)) return null;
	if (node.children.length < 2 || node.children.length !== node.sizes.length) return null;
	const children: PaneNode[] = [];
	for (const child of node.children) {
		const read = readNode(child, depth + 1, seen);
		if (!read) return null;
		children.push(read);
	}
	const sizes = node.sizes.map((size) => (typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0));
	if (!sizes.some((size) => size > 0)) return null;
	return tidy({ kind: "split", id: node.id, axis: node.axis, children, sizes });
}

/** A stored layout as far as it can be trusted: anything off and it is one pane again. A tab is kept in one pane only. */
export function readLayout(raw: string | null): { tree: PaneNode; focused: string; zoom?: PaneZooms } | null {
	try {
		const value = JSON.parse(raw ?? "null") as { tree?: unknown; focused?: unknown; zoom?: unknown } | null;
		if (!value || typeof value !== "object") return null;
		const tree = readNode(value.tree, 0, new Set());
		if (!tree || panesOf(tree).length > MAX_PANES) return null;
		const seen = new Set<string>();
		const unique = mapTree(tree, (at) => {
			if (at.kind !== "pane") return at;
			const tabs = at.tabs.filter((key) => !seen.has(key) && (seen.add(key), true));
			return { ...at, tabs, active: at.active && tabs.includes(at.active) ? at.active : null };
		})!;
		const panes = panesOf(unique);
		const focused = typeof value.focused === "string" && panes.some((pane) => pane.id === value.focused) ? value.focused : panes[0]!.id;
		const zoom = tidyZooms(value.zoom, unique);
		return Object.keys(zoom).length ? { tree: unique, focused, zoom } : { tree: unique, focused };
	} catch {
		return null;
	}
}

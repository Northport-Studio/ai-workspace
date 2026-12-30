/*
 * The selection model shared by List, Table and Tree (F19). Pure functions over the ids in the order they are shown:
 * the component calls `selectionKey` from its keydown and `selectionClick` from a row's click, and hands the result
 * to its caller (`onselectionchange`), which keeps it. Nothing here holds state.
 *
 *   ArrowDown / ArrowUp    move the cursor and select that row alone
 *   Shift+ArrowDown / Up   extend the range from the anchor to the new cursor (multi)
 *   Home / End             first and last row (with Shift: the range to it)
 *   Mod+A                  select every row (multi)
 *   Space                  toggle the cursor row in the selection (multi), or select it
 *   Escape                 clear the selection
 */
import { getContext, setContext } from "svelte";
import type { IconName } from "../icons.ts";

export interface Selection {
	/** The selected ids, in the order they are shown. */
	ids: string[];
	/** Where a Shift range starts: the last row picked without Shift. */
	anchor: string | null;
	/** The row the keyboard is on. */
	cursor: string | null;
}

export const EMPTY_SELECTION: Selection = { ids: [], anchor: null, cursor: null };

/** The keys of a keydown that the model reads. `mod` is Cmd on a Mac, Ctrl elsewhere. */
export interface SelectionKey {
	key: string;
	shift?: boolean;
	mod?: boolean;
}

/** A keyboard event's keys for `selectionKey`. */
export function keyOf(e: Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey">): SelectionKey {
	return { key: e.key, shift: e.shiftKey, mod: e.metaKey || e.ctrlKey };
}

/** The ids from `a` to `b` (either order), inclusive, in the order shown. */
export function rangeBetween(order: string[], a: string, b: string): string[] {
	const i = order.indexOf(a);
	const j = order.indexOf(b);
	if (i < 0 || j < 0) return j >= 0 ? [b] : [];
	const [lo, hi] = i <= j ? [i, j] : [j, i];
	return order.slice(lo, hi + 1);
}

const inOrder = (order: string[], ids: Iterable<string>) => {
	const set = new Set(ids);
	return order.filter((id) => set.has(id));
};

/**
 * The selection after a key, or null when the key is not one the model handles (the caller then lets it through).
 * `multi` allows ranges, Mod+A and Space toggles; without it the selection is always one row.
 */
export function selectionKey(sel: Selection, k: SelectionKey, order: string[], multi = false): Selection | null {
	if (!order.length) return null;
	if (k.key === "Escape") return sel.ids.length ? { ...EMPTY_SELECTION, cursor: sel.cursor } : null;
	if (k.mod && (k.key === "a" || k.key === "A")) {
		if (!multi) return null;
		return { ids: [...order], anchor: order[0]!, cursor: sel.cursor ?? order[0]! };
	}
	const at = sel.cursor ? order.indexOf(sel.cursor) : -1;
	if (k.key === " " || k.key === "Spacebar") {
		const id = at >= 0 ? order[at]! : order[0]!;
		if (!multi) return { ids: [id], anchor: id, cursor: id };
		const ids = sel.ids.includes(id) ? sel.ids.filter((x) => x !== id) : inOrder(order, [...sel.ids, id]);
		return { ids, anchor: id, cursor: id };
	}
	let next: number;
	switch (k.key) {
		case "ArrowDown":
			next = at < 0 ? 0 : Math.min(order.length - 1, at + 1);
			break;
		case "ArrowUp":
			next = at < 0 ? order.length - 1 : Math.max(0, at - 1);
			break;
		case "Home":
			next = 0;
			break;
		case "End":
			next = order.length - 1;
			break;
		default:
			return null;
	}
	const id = order[next]!;
	if (multi && k.shift) {
		const anchor = sel.anchor && order.includes(sel.anchor) ? sel.anchor : (sel.cursor ?? id);
		return { ids: rangeBetween(order, anchor, id), anchor, cursor: id };
	}
	return { ids: [id], anchor: id, cursor: id };
}

/** The selection after a click on `id`: alone, Shift extends the range from the anchor, Mod toggles it (multi). */
export function selectionClick(sel: Selection, id: string, k: { shift?: boolean; mod?: boolean }, order: string[], multi = false): Selection {
	if (multi && k.shift && sel.anchor && order.includes(sel.anchor)) return { ids: rangeBetween(order, sel.anchor, id), anchor: sel.anchor, cursor: id };
	if (multi && k.mod) {
		const ids = sel.ids.includes(id) ? sel.ids.filter((x) => x !== id) : inOrder(order, [...sel.ids, id]);
		return { ids, anchor: id, cursor: id };
	}
	return { ids: [id], anchor: id, cursor: id };
}

/** A tree's node, as data. */
export interface TreeNode {
	id: string;
	label: string;
	/** A Lucide id; else a folder for a node with children and a file for one without. */
	icon?: IconName;
	children?: TreeNode[];
}

/** The ids a tree shows, top to bottom: a node's children only when it is expanded. */
export function visibleIds(nodes: TreeNode[], expanded: readonly string[]): string[] {
	const open = new Set(expanded);
	const out: string[] = [];
	const walk = (list: TreeNode[]) => {
		for (const n of list) {
			out.push(n.id);
			if (n.children?.length && open.has(n.id)) walk(n.children);
		}
	};
	walk(nodes);
	return out;
}

/** The parent of every node that has one. */
function parents(nodes: TreeNode[], into = new Map<string, string>(), parent?: string): Map<string, string> {
	for (const n of nodes) {
		if (parent) into.set(n.id, parent);
		if (n.children) parents(n.children, into, n.id);
	}
	return into;
}

function find(nodes: TreeNode[], id: string): TreeNode | undefined {
	for (const n of nodes) {
		if (n.id === id) return n;
		const hit = n.children && find(n.children, id);
		if (hit) return hit;
	}
	return undefined;
}

/**
 * What Left and Right do in a tree on `current`: Right opens a closed folder, else moves into its first child; Left
 * closes an open folder, else moves to the parent. Null for any other key, or when there is nothing to do.
 */
export function treeKey(nodes: TreeNode[], expanded: readonly string[], current: string | undefined, key: string): { toggle: string } | { select: string } | null {
	if (!current || (key !== "ArrowRight" && key !== "ArrowLeft")) return null;
	const node = find(nodes, current);
	if (!node) return null;
	const hasKids = !!node.children?.length;
	const open = expanded.includes(current);
	if (key === "ArrowRight") {
		if (hasKids && !open) return { toggle: current };
		if (hasKids && open) return { select: node.children![0]!.id };
		return null;
	}
	if (hasKids && open) return { toggle: current };
	const up = parents(nodes).get(current);
	return up ? { select: up } : null;
}

/** Rows that ask for the focused look tell their List, so it draws the solid selection even without focus. */
export interface ListContext {
	forced: number;
}

const KEY = Symbol("pane-list");
export const setListContext = (ctx: ListContext) => setContext(KEY, ctx);
export const getListContext = () => getContext<ListContext | undefined>(KEY);

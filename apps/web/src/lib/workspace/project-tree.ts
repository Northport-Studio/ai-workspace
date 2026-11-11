/**
 * Projects as a tree of sub-projects (`parentId`), for the sidebar's Active list, the Projects page and a project's
 * Sub-projects card. A project whose parent is not among those given (closed, or filtered out) is a root, so nothing
 * listed is ever lost under a parent that is not shown.
 */

export interface ProjectNode<T> {
	item: T;
	children: ProjectNode<T>[];
}

type Treeable = { id: string; parentId?: string | null };

/** The tree, in the order the items were given at every level. A cycle in the data cannot loop: each item is placed once. */
export function projectTree<T extends Treeable>(items: readonly T[]): ProjectNode<T>[] {
	const ids = new Set(items.map((item) => item.id));
	const placed = new Set<string>();
	const build = (item: T, seen: Set<string>): ProjectNode<T> => {
		placed.add(item.id);
		const next = new Set(seen).add(item.id);
		return { item, children: items.filter((one) => one.parentId === item.id && !next.has(one.id) && !placed.has(one.id)).map((one) => build(one, next)) };
	};
	const roots = items.filter((item) => !item.parentId || !ids.has(item.parentId)).map((item) => build(item, new Set()));
	// What a cycle left out still shows, at the top.
	for (const item of items) if (!placed.has(item.id)) roots.push(build(item, new Set()));
	return roots;
}

/** Every project under a node, itself not included. */
export function descendants<T>(node: ProjectNode<T>): T[] {
	return node.children.flatMap((child) => [child.item, ...descendants(child)]);
}

/** The most urgent of a node and everything under it, by `rank` (lower is more urgent). */
export function urgentRank<T>(node: ProjectNode<T>, rank: (item: T) => number): number {
	return Math.min(rank(node.item), ...node.children.map((child) => urgentRank(child, rank)));
}

/** Whether `id` is the node or under it. */
export function holds<T extends Treeable>(node: ProjectNode<T>, id: string | null | undefined): boolean {
	return !!id && (node.item.id === id || node.children.some((child) => holds(child, id)));
}

/** One line of a tree drawn as a list: the item, how deep, and whether it has (and shows) children. */
export interface ProjectLine<T> {
	item: T;
	depth: number;
	/** How many projects are under it, at every level. */
	count: number;
	open: boolean;
}

/** The tree as lines, top to bottom, unfolding only the nodes `isOpen` says. */
export function projectLines<T extends Treeable>(nodes: readonly ProjectNode<T>[], isOpen: (node: ProjectNode<T>) => boolean, depth = 0): ProjectLine<T>[] {
	return nodes.flatMap((node) => {
		const open = node.children.length > 0 && isOpen(node);
		return [{ item: node.item, depth, count: descendants(node).length, open }, ...(open ? projectLines(node.children, isOpen, depth + 1) : [])];
	});
}

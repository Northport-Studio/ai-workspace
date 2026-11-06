/**
 * The sidebar's panes, VS Code style: which there are, in what order by default, and how the open ones share the
 * height. Pure, so the sidebar component and the web app's tree read the same rules.
 */

export type NavPaneId = "workspace" | "projects" | "recent" | "resources";

/** The panes, in their default order. */
export const NAV_PANE_IDS: readonly NavPaneId[] = ["workspace", "projects", "recent", "resources"];

/** A pane's default share of the height the open panes split; one not listed takes 1. Workspace is as tall as its rows. */
export const PANE_DEFAULT_SIZE: Partial<Record<NavPaneId, number>> = { recent: 0.6 };

/** Whether a pane grows to share the height: every open pane but Workspace. */
export const paneGrows = (pane: { id: NavPaneId; folded: boolean }): boolean => pane.id !== "workspace" && !pane.folded;

/**
 * The flex-grow of each open pane: its share (or its default) over the sum of the open panes' shares, so the open
 * panes always fill the height whatever is folded, and keep their proportions to each other. Shares are written
 * among the panes open when an edge was dragged; once one folds, the others' shares add up to less than 1, and a
 * flex-grow total under 1 would hand out only that part of the free space.
 */
export function paneGrow(panes: readonly { id: NavPaneId; folded: boolean; size?: number }[]): Partial<Record<NavPaneId, number>> {
	const open = panes.filter(paneGrows);
	const share = (pane: { id: NavPaneId; size?: number }) => (pane.size && pane.size > 0 ? pane.size : (PANE_DEFAULT_SIZE[pane.id] ?? 1));
	const sum = open.reduce((all, pane) => all + share(pane), 0);
	const grow: Partial<Record<NavPaneId, number>> = {};
	for (const pane of open) grow[pane.id] = sum > 0 ? share(pane) / sum : 1;
	return grow;
}

/** The pane order with `id` moved before `before` (to the end when null). Unknown ids are left as they are. */
export function movePane(order: readonly NavPaneId[], id: NavPaneId, before: NavPaneId | null): NavPaneId[] {
	if (id === before) return [...order];
	const rest = order.filter((other) => other !== id);
	const at = before ? rest.indexOf(before) : -1;
	if (at < 0) return [...rest, id];
	rest.splice(at, 0, id);
	return rest;
}

/** A stored order made whole: known ids once each, in the order given, then any missing one in the default order. */
export function paneOrderOf(raw: unknown): NavPaneId[] {
	const given = Array.isArray(raw) ? raw.filter((id, at): id is NavPaneId => NAV_PANE_IDS.includes(id as NavPaneId) && raw.indexOf(id) === at) : [];
	return [...given, ...NAV_PANE_IDS.filter((id) => !given.includes(id))];
}

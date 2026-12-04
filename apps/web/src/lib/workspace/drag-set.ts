import type { NavDoc } from "@yard/shared/ui";

/**
 * What a drag of a sidebar row carries: the row alone, or, when it is one of two or more selected rows, every selected
 * row of its kind that can be dragged, the dragged row first and the others in the sidebar's order. Rows of another
 * kind (Pinned mixes kinds) and rows that cannot be dragged stay out.
 */
export function dragSet(item: NavDoc, selected: readonly NavDoc[], draggable: (row: NavDoc) => boolean): NavDoc[] {
	if (selected.length < 2 || !selected.some((row) => row.id === item.id)) return [item];
	const kind = item.kind ?? "doc";
	return [item, ...selected.filter((row) => row.id !== item.id && (row.kind ?? "doc") === kind && draggable(row))];
}

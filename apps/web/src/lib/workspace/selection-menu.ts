/*
 * Whether a row's menu (a right-click, or its ⋯ button) acts on the selection instead of on the row alone: when the
 * row is one of two or more selected, it offers what the selection bar offers. A row outside the selection, a
 * selection of one, or a person who cannot act on the selection keeps the row's own menu.
 */

/** What is selected where the menu opens: the ids picked, and whether there is anything to do to them. */
export interface PickedRows {
	ids: readonly string[];
	/** The selection bar has at least one action for these (none for a viewer). */
	actionable: boolean;
}

/** True when the menu of row `id` should be the selection's menu. */
export function actsOnSelection(id: string, picked: PickedRows): boolean {
	return picked.actionable && picked.ids.length >= 2 && picked.ids.includes(id);
}

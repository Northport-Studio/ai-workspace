/**
 * Where the "Add a stat" form opens: hanging from the toolbar's Add button when it was asked for from there, as a
 * sheet otherwise (a phone, the canvas menu's "Add here", "Change the question" on a stat that exists).
 */

/** The toolbar's Add button of the board on screen. */
export const STAT_ADD_BUTTON = "[data-canvas-topbar] [data-tool='add']";

/** The form hangs from the Add button: a new stat, not placed by the canvas menu, on a window that is not a phone's. */
export function statFormHangs(form: { blockId: string | null; at?: unknown } | null, phone: boolean): boolean {
	return !!form && !form.blockId && !form.at && !phone;
}

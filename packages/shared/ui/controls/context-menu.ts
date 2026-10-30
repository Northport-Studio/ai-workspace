/** Where a right-click opened a menu, in viewport pixels; the menu's top-left corner goes there. */
export interface MenuPoint {
	x: number;
	y: number;
}

/**
 * A right-click on something that has a ⋯ menu: opens that menu instead of the browser's own. It returns where to
 * draw it (the pointer, or `undefined` for the ContextMenu key, which draws it at the row as ⋯ does), or `null` to leave
 * the event to the browser: Shift held (its own menu, "Open in new tab" and the rest), a finger's long press (it
 * selects a row on a touch screen), a text field, or text selected under the pointer (Copy). When it returns anything
 * but `null`, the browser's menu is already cancelled.
 */
export function contextMenuAt(event: MouseEvent): { point?: MenuPoint } | null {
	if (event.shiftKey || event.defaultPrevented) return null;
	const pointer = (event as Partial<PointerEvent>).pointerType;
	const fromTouch = pointer === "touch" || (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents;
	if (fromTouch) return null;
	const target = event.target instanceof Element ? event.target : null;
	if (target?.closest("input, textarea, select, [contenteditable='true']")) return null;
	const selection = typeof window === "undefined" ? null : window.getSelection();
	if (selection && !selection.isCollapsed && target && selection.containsNode(target, true)) return null;
	event.preventDefault();
	event.stopPropagation();
	// The ContextMenu key (or Shift+F10) sends no pointer position.
	const keyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0;
	return keyboard ? {} : { point: { x: event.clientX, y: event.clientY } };
}

/**
 * Keyboard movement in the site's menus (the Product mega menu and Resources). Items are in DOM order, grouped in
 * columns: Up and Down move one item and wrap, Home and End go to the first and last, Left and Right go to the first
 * item of the previous or next column (a plain menu is one column). Esc and Tab are the caller's: they close the menu.
 */
export function menuMove(key: string, index: number, columns: number[]): number | null {
	const count = columns.reduce((sum, n) => sum + n, 0);
	if (count === 0) return null;
	const at = Math.min(Math.max(index, -1), count - 1);
	switch (key) {
		case "ArrowDown":
			return (at + 1) % count;
		case "ArrowUp":
			return at <= 0 ? count - 1 : at - 1;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		case "ArrowRight":
		case "ArrowLeft": {
			if (columns.length < 2) return null;
			const starts = columns.map((_, i) => columns.slice(0, i).reduce((sum, n) => sum + n, 0));
			let column = starts.findLastIndex((start) => start <= Math.max(at, 0));
			column = key === "ArrowRight" ? (column + 1) % columns.length : (column - 1 + columns.length) % columns.length;
			return starts[column] ?? null;
		}
		default:
			return null;
	}
}

/**
 * A menu's keydown: moves focus among its `[role=menuitem]` rows (columns are its `[data-menu-col]` children, or the
 * whole menu), and calls `close` on Esc (focus goes back to the button) and Tab (focus moves on).
 */
export function onMenuKey(event: KeyboardEvent, root: HTMLElement, close: (refocus: boolean) => void): void {
	if (event.key === "Escape") {
		event.preventDefault();
		close(true);
		return;
	}
	if (event.key === "Tab") {
		close(false);
		return;
	}
	const items = [...root.querySelectorAll<HTMLElement>("[role=menuitem]")];
	const cols = [...root.querySelectorAll<HTMLElement>("[data-menu-col]")];
	const columns = cols.length > 0 ? cols.map((col) => col.querySelectorAll("[role=menuitem]").length) : [items.length];
	const next = menuMove(event.key, items.indexOf(document.activeElement as HTMLElement), columns);
	if (next === null) return;
	event.preventDefault();
	items[next]?.focus();
}

/** Focuses a menu's first row once it is drawn. */
export function focusFirstItem(root: HTMLElement | undefined): void {
	root?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
}

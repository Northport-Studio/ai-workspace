/**
 * The keys of a menu (Menu, ContextMenu), as pure functions so they are tested without a browser. Each answers the
 * index of the item to focus next, or -1 when the key is not the menu's.
 */

/** Down and Up wrap around, Home and End go to the first and last item. `at` is -1 when no item has focus. */
export function menuMove(key: string, at: number, count: number): number {
	if (count === 0) return -1;
	switch (key) {
		case "ArrowDown":
			return at + 1 >= count ? 0 : at + 1;
		case "ArrowUp":
			return at <= 0 ? count - 1 : at - 1;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return -1;
	}
}

/** A key that types a letter or digit (no modifier): the menu jumps to the next item whose label starts with it. */
export function isTypeahead(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">): boolean {
	return event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * Type to jump: the first item after `at` whose label starts with `typed` (case and leading space ignored), wrapping
 * to the top. A repeated letter ("d", "d") cycles through the items that start with it.
 */
export function typeahead(labels: readonly string[], at: number, typed: string): number {
	const query = typed.toLocaleLowerCase();
	if (!query || labels.length === 0) return -1;
	const repeat = query.length > 1 && [...query].every((c) => c === query[0]);
	const want = repeat ? query[0]! : query;
	// A longer query keeps matching the item it is on; a single letter moves past it.
	const from = want.length > 1 ? Math.max(at, 0) : at + 1;
	for (let i = 0; i < labels.length; i++) {
		const index = (from + i) % labels.length;
		if (labels[index]!.trim().toLocaleLowerCase().startsWith(want)) return index;
	}
	return -1;
}

/** Shift+F10 and the Menu key open a context menu from the keyboard, at the focused row. */
export function opensContextMenu(event: Pick<KeyboardEvent, "key" | "shiftKey">): boolean {
	return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}

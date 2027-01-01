/**
 * Keyboard logic of the navigation components, kept out of the markup so it is tested on its own: the tablist
 * pattern of TabBar (arrows move and select, Home/End, disabled tabs skipped) and the editor keys of DocTabs.
 */

/** The parts of a keyboard event the helpers read. */
export interface KeyLike {
	key: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
}

/**
 * The tab a key moves to in a tablist of `count` tabs from `index`, or -1 when the key does not move. Arrows wrap;
 * `skip(i)` is true for a tab that cannot be chosen (disabled), which the arrows and Home/End step over.
 */
export function tabIndexFor(event: KeyLike, index: number, count: number, skip: (i: number) => boolean = () => false, orientation: "horizontal" | "vertical" = "horizontal"): number {
	if (count === 0) return -1;
	const next = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
	const prev = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
	const walk = (from: number, step: number): number => {
		for (let n = 1; n <= count; n++) {
			const i = (((from + step * n) % count) + count) % count;
			if (!skip(i)) return i;
		}
		return -1;
	};
	switch (event.key) {
		case next:
			return walk(index, 1);
		case prev:
			return walk(index, -1);
		case "Home":
			return walk(-1, 1);
		case "End":
			return walk(count, -1);
		default:
			return -1;
	}
}

/** What a key does in a row of document tabs. */
export type DocTabAction = { kind: "select"; id: string } | { kind: "focus"; id: string } | { kind: "close"; id: string } | { kind: "pin"; id: string };

/**
 * The DocTabs keys (Pane's component-api): Ctrl+Tab and Ctrl+Shift+Tab select the next and previous tab, Mod+W
 * closes the active one, Mod+Shift+P pins it, Delete closes the focused tab, and the arrows and Home/End move focus
 * within the list. `active` is the selected tab, `focused` the one that has focus (the active one when unknown).
 * Closing needs `closable`; null when the key does nothing here.
 */
export function docTabAction(event: KeyLike, ids: string[], active: string, focused: string = active, closable = true): DocTabAction | null {
	if (!ids.length) return null;
	const mod = !!(event.metaKey || event.ctrlKey);
	const at = Math.max(0, ids.indexOf(active));
	if (event.key === "Tab" && event.ctrlKey) {
		const step = event.shiftKey ? -1 : 1;
		return { kind: "select", id: ids[(at + step + ids.length) % ids.length]! };
	}
	if (mod && !event.shiftKey && (event.key === "w" || event.key === "W")) return closable ? { kind: "close", id: active } : null;
	if (mod && event.shiftKey && (event.key === "p" || event.key === "P")) return { kind: "pin", id: active };
	if (event.key === "Delete" && !mod) return closable ? { kind: "close", id: focused } : null;
	if (mod || event.altKey) return null;
	const i = tabIndexFor(event, Math.max(0, ids.indexOf(focused)), ids.length);
	return i < 0 ? null : { kind: "focus", id: ids[i]! };
}

/** Focus the `index`-th `[role="tab"]` of the tablist that holds `from`. */
export function focusTabAt(from: Element, index: number): void {
	const list = from.closest('[role="tablist"]') ?? from;
	list.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
}

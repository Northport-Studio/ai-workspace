/**
 * Arrow-key handling for a horizontal tablist: returns the index to move to,
 * or -1 when the key is not a navigation key.
 */
export function rovingIndex(event: KeyboardEvent, index: number, count: number): number {
	if (count === 0) return -1;
	switch (event.key) {
		case "ArrowRight":
		case "ArrowDown":
			return (index + 1) % count;
		case "ArrowLeft":
		case "ArrowUp":
			return (index - 1 + count) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return -1;
	}
}

/** Moves focus to the `index`-th tab inside the tablist or radio group that contains `from`. */
export function focusTab(from: HTMLElement, index: number): void {
	const tabs = from.closest('[role="tablist"], [role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="tab"], [role="radio"]');
	tabs?.[index]?.focus();
}

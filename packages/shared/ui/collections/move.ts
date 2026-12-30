/*
 * The DOM side of List, Table and Tree keys, for the lists that do not hand their selection to the model in
 * list-context.ts: the arrows click the neighbouring row, so each row keeps its own `onpress`.
 */

const STEP: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };

/** The index the key moves to among `count` rows from `current` (-1: none yet), or null for a key it does not move on. */
export function stepIndex(key: string, current: number, count: number): number | null {
	const d = STEP[key];
	if (d === undefined || count === 0) return null;
	if (d === -Infinity) return 0;
	if (d === Infinity) return count - 1;
	if (current < 0) return d > 0 ? 0 : count - 1;
	return Math.max(0, Math.min(count - 1, current + d));
}

/** Arrow keys, Home and End click the row they move to (`.is-selected` marks the current one). */
export function moveByClick(e: KeyboardEvent, container: HTMLElement, rowSelector: string): void {
	const rows = [...container.querySelectorAll<HTMLElement>(rowSelector)].filter((r) => r.offsetParent !== null && !r.classList.contains("is-disabled"));
	const next = stepIndex(
		e.key,
		rows.findIndex((r) => r.classList.contains("is-selected")),
		rows.length,
	);
	if (next === null) return;
	e.preventDefault();
	rows[next]!.click();
	rows[next]!.scrollIntoView({ block: "nearest" });
}

/** Brings the row with `data-id` into view. */
export function scrollToId(container: HTMLElement, id: string | null): void {
	if (id) container.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
}

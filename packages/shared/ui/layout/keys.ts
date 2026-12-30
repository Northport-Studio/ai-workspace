/**
 * The layout keyboard, as pure functions (F22): what a key does on a `Resize` separator and how F6 cycles the panes
 * of a `SplitView`. The components call these from `onkeydown`; the tests call them directly.
 */

export type ResizeOrientation = "vertical" | "horizontal";

export interface ResizeRange {
	value: number;
	min: number;
	max: number;
	/** Arrow step in px (Pane default 8). */
	step?: number;
	/** Shift+arrow step in px (Pane default 40). */
	bigStep?: number;
}

/** What a key on a separator asks for: a new size, a reset, or nothing. */
export type ResizeAction = { kind: "set"; value: number } | { kind: "reset" } | null;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * The key's effect on a separator. A vertical separator (between columns) moves with Left/Right, a horizontal one
 * (between rows) with Up/Down; Shift takes the big step; Home/End go to min/max; Enter resets.
 */
export function resizeKey(key: string, shift: boolean, orientation: ResizeOrientation, range: ResizeRange): ResizeAction {
	const step = shift ? (range.bigStep ?? 40) : (range.step ?? 8);
	const [less, more] = orientation === "vertical" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
	const set = (v: number): ResizeAction => {
		const value = clamp(v, range.min, range.max);
		return value === range.value ? null : { kind: "set", value };
	};
	switch (key) {
		case less:
			return set(range.value - step);
		case more:
			return set(range.value + step);
		case "Home":
			return set(range.min);
		case "End":
			return set(range.max);
		case "Enter":
			return { kind: "reset" };
		default:
			return null;
	}
}

/** F6 moves focus to the next pane, Shift+F6 to the previous one, wrapping; -1 when the key is not F6. */
export function cyclePane(key: string, shift: boolean, index: number, count: number): number {
	if (key !== "F6" || count === 0) return -1;
	const from = index < 0 ? (shift ? 0 : -1) : index;
	return (((from + (shift ? -1 : 1)) % count) + count) % count;
}

/** The fractions after the first pane is dragged to `px` of a `total` px track, kept above each pane's min. */
export function splitSizes(px: number, total: number, min: readonly number[] = []): number[] {
	if (total <= 0) return [0.5, 0.5];
	const a = clamp(px, min[0] ?? 0, total - (min[1] ?? 0));
	return [a / total, 1 - a / total];
}

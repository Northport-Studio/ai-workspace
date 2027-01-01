/**
 * The inputs' keyboard, as pure functions (F17): what a key does in a segmented control or radio group, a slider and
 * an inline edit. The components call these from `onkeydown`; the tests call them directly.
 */

/**
 * Roving focus in a one-Tab-stop group (Segmented, RadioGroup): the index the key moves to, wrapping at the ends and
 * skipping disabled choices, or -1 when the key does not move (or every other choice is disabled).
 */
export function rovingNext(key: string, index: number, count: number, disabled: readonly boolean[] = []): number {
	if (count === 0) return -1;
	const on = (i: number) => !disabled[i];
	const scan = (from: number, step: 1 | -1) => {
		for (let n = 1; n <= count; n++) {
			const i = (((from + step * n) % count) + count) % count;
			if (on(i)) return i;
		}
		return -1;
	};
	switch (key) {
		case "ArrowRight":
		case "ArrowDown":
			return scan(index, 1);
		case "ArrowLeft":
		case "ArrowUp":
			return scan(index, -1);
		case "Home":
			return scan(-1, 1);
		case "End":
			return scan(count, -1);
		default:
			return -1;
	}
}

export interface SliderRange {
	min: number;
	max: number;
	step: number;
}

/**
 * A slider's value after a key: arrows one step, Shift+arrows and PageUp/PageDown ten, Home/End the ends. Clamped to
 * the range and rounded to the step. `null` for a key the slider leaves alone.
 */
export function sliderKey(key: string, shift: boolean, value: number, { min, max, step }: SliderRange): number | null {
	const big = step * 10;
	let next: number;
	switch (key) {
		case "ArrowRight":
		case "ArrowUp":
			next = value + (shift ? big : step);
			break;
		case "ArrowLeft":
		case "ArrowDown":
			next = value - (shift ? big : step);
			break;
		case "PageUp":
			next = value + big;
			break;
		case "PageDown":
			next = value - big;
			break;
		case "Home":
			next = min;
			break;
		case "End":
			next = max;
			break;
		default:
			return null;
	}
	const snapped = min + Math.round((next - min) / step) * step;
	return Math.min(max, Math.max(min, Number(snapped.toFixed(10))));
}

/** A slider's fill, as the `--v` percentage Pane's `.p-range` draws. */
export function sliderFill(value: number, min: number, max: number): string {
	if (max <= min) return "0%";
	return `${Math.round(((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 1000) / 10}%`;
}

export type InlineEditAction = "start" | "commit" | "cancel" | null;

/**
 * What a key does to an inline edit. Idle: Enter or F2 starts. Editing: Esc cancels and restores; Enter commits
 * (Mod+Enter when it is multiline, where a plain Enter is a new line).
 */
export function inlineEditKey(key: string, { editing, multiline = false, mod = false }: { editing: boolean; multiline?: boolean; mod?: boolean }): InlineEditAction {
	if (!editing) return key === "Enter" || key === "F2" ? "start" : null;
	if (key === "Escape") return "cancel";
	if (key === "Enter" && (!multiline || mod)) return "commit";
	return null;
}

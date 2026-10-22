/** The fills and strokes charts use, darkest first (`faint` for the rest of a stack); `accent` sets a second thing apart from the first; `previous` is the period before. */
export type ChartTone = "darkest" | "dark" | "mid" | "light" | "faint" | "accent" | "previous";

export const BG: Record<ChartTone, string> = { darkest: "bg-gray-12", dark: "bg-gray-10", mid: "bg-gray-8", light: "bg-gray-6", faint: "bg-gray-4", accent: "bg-accent-text", previous: "bg-gray-6" };
export const FILL: Record<ChartTone, string> = { darkest: "fill-gray-12", dark: "fill-gray-10", mid: "fill-gray-8", light: "fill-gray-6", faint: "fill-gray-4", accent: "fill-accent-text", previous: "fill-gray-6" };
export const STROKE: Record<ChartTone, string> = { darkest: "stroke-gray-12", dark: "stroke-gray-10", mid: "stroke-gray-8", light: "stroke-gray-6", faint: "stroke-gray-4", accent: "stroke-accent-text", previous: "stroke-gray-8" };

/** Round steps for an axis that starts at zero: about four lines up to a round top. */
export function ticks(max: number, count = 4): number[] {
	if (!(max > 0)) return [0, 1];
	const raw = max / count;
	const mag = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
	const top = Math.ceil(max / step) * step;
	return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => +(i * step).toPrecision(12));
}

/** Which of `n` points get an axis label: the first, the last and about three between. */
export function axisIndexes(n: number, want = 5): number[] {
	if (n <= want) return Array.from({ length: n }, (_, i) => i);
	const step = (n - 1) / (want - 1);
	return Array.from({ length: want }, (_, i) => Math.round(i * step));
}

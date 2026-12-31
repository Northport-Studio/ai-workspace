/**
 * Chart's pure parts (F plan F26): scales, nice ticks, line, area and bar geometry, stacking and donut arcs. Chart.svelte
 * and Sparkline.svelte draw what these return, on Pane's `.p-chart` classes and the `--chart-1..8` tokens.
 */

export type ChartKind = "line" | "bar" | "area" | "sparkline" | "donut";
export type ChartColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ChartSeries {
	id: string;
	label: string;
	/** One per x; null is a gap. */
	values: (number | null)[];
	/** `--chart-N`; the default is the series' place (1, 2, ...), wrapping after 8. */
	color?: ChartColor;
}

/** A note over the columns `from`..`to` (x indexes, inclusive), e.g. "Studio closed". */
export interface ChartAnnotation {
	from: number;
	to: number;
	label: string;
}

/** The series' colour class: `c1`..`c8`. */
export const colorClass = (s: Pick<ChartSeries, "color">, index: number): string => `c${s.color ?? ((index % 8) + 1)}`;

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** A linear scale from `domain` onto `range`. */
export function linearScale([d0, d1]: [number, number], [r0, r1]: [number, number]): (v: number) => number {
	const span = d1 - d0 || 1;
	return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** A 1, 2 or 5 times power of ten step that splits `span` into about `count` parts. */
export function niceStep(span: number, count = 4): number {
	if (!(span > 0)) return 1;
	const raw = span / Math.max(1, count);
	const pow = 10 ** Math.floor(Math.log10(raw));
	const f = raw / pow;
	return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

/** The domain widened to whole steps, and the ticks on it (inclusive). */
export function niceTicks(min: number, max: number, count = 4, integer = false): { domain: [number, number]; ticks: number[] } {
	if (min === max) max = min + 1;
	// Counts never step by halves: a whole-number axis steps by 1 at least.
	const step = integer ? Math.max(1, niceStep(max - min, count)) : niceStep(max - min, count);
	const lo = Math.floor(min / step) * step;
	const hi = Math.ceil(max / step) * step;
	const ticks: number[] = [];
	for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
	return { domain: [lo, hi], ticks };
}

/** Running totals per x, series by series (the top edge of each stacked band). */
export function stackValues(series: readonly ChartSeries[]): number[][] {
	const n = Math.max(0, ...series.map((s) => s.values.length));
	const sum = new Array<number>(n).fill(0);
	return series.map((s) =>
		Array.from({ length: n }, (_, i) => {
			const v = s.values[i];
			if (finite(v)) sum[i]! += v;
			return sum[i]!;
		}),
	);
}

/** The y domain: always includes 0, then niced. Stacked bars and areas count the totals. */
export function yDomain(series: readonly ChartSeries[], stacked = false, count = 4, integer = false): { domain: [number, number]; ticks: number[] } {
	const values = stacked ? stackValues(series).flat() : series.flatMap((s) => s.values.filter(finite));
	if (!values.length) return niceTicks(0, 1, count, integer);
	return niceTicks(Math.min(0, ...values), Math.max(0, ...values), count, integer);
}

/** x of point `i` of `n` for lines and areas: the first and last point sit on the edges. */
export const pointX = (i: number, n: number, left: number, width: number): number => (n > 1 ? left + (i / (n - 1)) * width : left + width / 2);

/** An SVG path through the values; a null lifts the pen, so a gap stays a gap. */
export function linePath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
	let d = "";
	let pen = false;
	values.forEach((v, i) => {
		if (!finite(v)) {
			pen = false;
			return;
		}
		d += `${pen ? "L" : "M"}${round(x(i))} ${round(y(v))} `;
		pen = true;
	});
	return d.trim();
}

/** The closed area under a line down to `base` (a number, or one per x for stacked bands). Gaps split it. */
export function areaPath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number, base: number | readonly number[]): string {
	const at = (i: number) => (typeof base === "number" ? base : (base[i] ?? 0));
	const runs: number[][] = [];
	let run: number[] = [];
	values.forEach((v, i) => {
		if (finite(v)) run.push(i);
		else if (run.length) {
			runs.push(run);
			run = [];
		}
	});
	if (run.length) runs.push(run);
	return runs
		.map((r) => {
			const top = r.map((i, k) => `${k ? "L" : "M"}${round(x(i))} ${round(y(values[i]!))}`).join(" ");
			const bottom = [...r].reverse().map((i) => `L${round(x(i))} ${round(y(at(i)))}`).join(" ");
			return `${top} ${bottom} Z`;
		})
		.join(" ");
}

/** Bar slots: each x gets `slot` px; grouped bars share it, stacked bars fill one. */
export function barLayout(n: number, seriesCount: number, width: number, stacked = false): { slot: number; bar: number; x: (i: number, si: number) => number } {
	const slot = n ? width / n : width;
	const groups = stacked ? 1 : Math.max(1, seriesCount);
	const inner = Math.max(2, Math.min(slot * 0.72, 28 * groups));
	const bar = Math.max(1, inner / groups - (groups > 1 ? 1 : 0));
	return { slot, bar, x: (i, si) => i * slot + (slot - inner) / 2 + (stacked ? 0 : si * (inner / groups)) };
}

/** The x index a pointer at `px` (from the plot's left) is nearest. */
export function hoverIndex(px: number, n: number, width: number, kind: ChartKind): number | null {
	if (n <= 0 || width <= 0) return null;
	const i = kind === "bar" ? Math.floor((px / width) * n) : Math.round((px / width) * (n - 1));
	return Math.max(0, Math.min(n - 1, i));
}

/** Left/Right move the hover column, Home/End jump to the ends. Null: not a chart key. */
export function chartKey(key: string, at: number | null, n: number): number | null {
	if (n <= 0) return null;
	const now = at ?? -1;
	if (key === "ArrowRight") return Math.min(n - 1, now + 1);
	if (key === "ArrowLeft") return Math.max(0, now < 0 ? n - 1 : now - 1);
	if (key === "Home") return 0;
	if (key === "End") return n - 1;
	return null;
}

export interface DonutArc {
	id: string;
	/** `stroke-dasharray`: the arc's length then the rest of the circle. */
	dash: string;
	/** `stroke-dashoffset`, so arcs follow one another from twelve o'clock. */
	offset: number;
	share: number;
}

/** Donut segments for each series' total, as dashes on a circle of radius `r`. */
export function donutArcs(series: readonly ChartSeries[], r: number): DonutArc[] {
	const totals = series.map((s) => s.values.filter(finite).reduce((a, b) => a + Math.max(0, b), 0));
	const all = totals.reduce((a, b) => a + b, 0);
	const c = 2 * Math.PI * r;
	let used = 0;
	return series.map((s, i) => {
		const share = all ? totals[i]! / all : 0;
		const len = share * c;
		const arc = { id: s.id, dash: `${round(len)} ${round(c - len)}`, offset: round(c / 4 - used), share };
		used += len;
		return arc;
	});
}

const round = (v: number) => Math.round(v * 10) / 10;

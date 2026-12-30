/**
 * Timeline's pure parts (F plan F26): time to position, axis ticks on round steps, zoom about a point and the
 * keyboard moves between lanes and items. Timeline.svelte draws them on Pane's `.p-timeline` classes.
 */

export type TimeLike = number | string | Date;

export interface TimelineLane {
	id: string;
	label: string;
	icon?: string;
}

export type TimelineTone = "accent" | "success" | "warning" | "danger";

export interface TimelineEvent {
	id: string;
	lane: string;
	at: TimeLike;
	tone?: TimelineTone;
	label: string;
}

export interface TimelineRange {
	id: string;
	lane: string;
	start: TimeLike;
	end: TimeLike;
	tone?: TimelineTone;
	label: string;
}

export const ms = (t: TimeLike): number => (typeof t === "number" ? t : new Date(t).getTime());

/** Where `t` sits between `start` and `end`, 0..1 (clamped). */
export function fraction(t: TimeLike, start: TimeLike, end: TimeLike): number {
	const a = ms(start);
	const span = ms(end) - a || 1;
	return Math.max(0, Math.min(1, (ms(t) - a) / span));
}

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Round steps an axis may use, smallest first. */
export const STEPS = [SEC, 5 * SEC, 15 * SEC, 30 * SEC, MIN, 5 * MIN, 15 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 30 * DAY];

/** The smallest round step giving at most `count` ticks over the span. */
export function tickStep(span: number, count = 6): number {
	return STEPS.find((s) => span / s <= count) ?? Math.ceil(span / count / DAY) * DAY;
}

/** Tick times inside [start, end], on whole multiples of the step (in local time for day steps). */
export function axisTicks(start: TimeLike, end: TimeLike, count = 6): { at: number; label: string }[] {
	const a = ms(start);
	const b = ms(end);
	if (!(b > a)) return [];
	const step = tickStep(b - a, count);
	const offset = step >= DAY ? new Date(a).getTimezoneOffset() * MIN : 0;
	const first = Math.ceil((a - offset) / step) * step + offset;
	const out: { at: number; label: string }[] = [];
	for (let t = first; t <= b; t += step) out.push({ at: t, label: tickLabel(t, step) });
	return out;
}

export function tickLabel(t: number, step: number): string {
	const d = new Date(t);
	if (step >= DAY) return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
	if (step >= MIN) return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	return d.toLocaleTimeString(undefined, { minute: "2-digit", second: "2-digit" });
}

/** Zooms by `factor` (2 is in, 0.5 out) about `at` (0..1 of the span), keeping that point still. */
export function zoomRange(start: TimeLike, end: TimeLike, factor: number, at = 0.5): { start: number; end: number } {
	const a = ms(start);
	const span = ms(end) - a;
	const next = Math.max(SEC, span / factor);
	const pivot = a + span * at;
	return { start: Math.round(pivot - next * at), end: Math.round(pivot - next * at + next) };
}

/** A lane's items (ranges and events) in time order, for Left/Right. */
export function laneItems(lane: string, events: readonly TimelineEvent[], ranges: readonly TimelineRange[]): { id: string; at: number }[] {
	return [...events.filter((e) => e.lane === lane).map((e) => ({ id: e.id, at: ms(e.at) })), ...ranges.filter((r) => r.lane === lane).map((r) => ({ id: r.id, at: ms(r.start) }))].sort((x, y) => x.at - y.at);
}

export interface TimelineSpot {
	lane: number;
	item: number;
}

/** Up/Down lanes (keeping the nearest item), Left/Right items in a lane, Home/End the lane's ends. */
export function timelineMove(key: string, at: TimelineSpot, sizes: readonly number[]): TimelineSpot | null {
	const clampItem = (lane: number, item: number) => Math.max(0, Math.min(Math.max(0, (sizes[lane] ?? 0) - 1), item));
	switch (key) {
		case "ArrowUp":
			return at.lane > 0 ? { lane: at.lane - 1, item: clampItem(at.lane - 1, at.item) } : at;
		case "ArrowDown":
			return at.lane < sizes.length - 1 ? { lane: at.lane + 1, item: clampItem(at.lane + 1, at.item) } : at;
		case "ArrowLeft":
			return { lane: at.lane, item: clampItem(at.lane, at.item - 1) };
		case "ArrowRight":
			return { lane: at.lane, item: clampItem(at.lane, at.item + 1) };
		case "Home":
			return { lane: at.lane, item: 0 };
		case "End":
			return { lane: at.lane, item: clampItem(at.lane, Infinity) };
		default:
			return null;
	}
}

/** `--x` and `--w` for a range, in percent of the lane. */
export function rangeBox(r: Pick<TimelineRange, "start" | "end">, start: TimeLike, end: TimeLike): { x: string; w: string } {
	const a = fraction(r.start, start, end);
	const b = fraction(r.end, start, end);
	return { x: pct(a), w: pct(Math.max(0.004, b - a)) };
}

export const pct = (f: number): string => `${Math.round(f * 10000) / 100}%`;

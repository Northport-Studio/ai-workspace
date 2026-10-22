import type { components } from "@yard/shared/client";

type Range = components["schemas"]["AdminInsightRange"];

export const PERIODS = [
	{ value: "1", label: "24 hours" },
	{ value: "7", label: "7 days" },
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
];

/** What a period is read against, said for the picker: "Previous 30 days". */
export const compareOptions = (days: number) => [
	{ value: "previous", label: days === 1 ? "Previous 24 hours" : `Previous ${days} days` },
	{ value: "year", label: "Same days last year" },
];

/** "Last 30 days" and "30 days before", for legends. */
export const periodName = (days: number) => (days === 1 ? "Last 24 hours" : `Last ${days} days`);
export const beforeName = (days: number, compare: "previous" | "year") => (compare === "year" ? "A year before" : days === 1 ? "24 hours before" : `${days} days before`);

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const hour = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

/** "23 Sep – 22 Oct against 24 Aug – 22 Sep" (UTC, as the API counts). */
export function rangeText(r: Range): string {
	const span = (from: string, to: string) => {
		const a = new Date(from);
		const b = new Date(new Date(to).getTime() - 1);
		return r.bucket === "hour" ? `${day(a)} ${hour(a)} – ${day(b)} ${hour(new Date(b.getTime() + 1))}` : day(a) === day(b) ? day(a) : `${day(a)} – ${day(b)}`;
	};
	return `${span(r.from, r.to)} against ${span(r.previousFrom, r.previousTo)}`;
}

/** Each bucket in words, for tooltips ("Wed 15 Oct", "14:00") and under the axis ("15 Oct"). */
export function bucketLabels(r: Range): { labels: string[]; axis: string[] } {
	const dates = r.buckets.map((b) => new Date(b));
	if (r.bucket === "hour") return { labels: dates.map((d) => `${day(d)}, ${hour(d)}`), axis: dates.map(hour) };
	return { labels: dates.map((d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })), axis: dates.map(day) };
}

export const weekLabel = (iso: string) => day(new Date(`${iso}T00:00:00Z`));

export const n = (v: number) => Math.round(v).toLocaleString("en-US");
/** 915M, 12.4k, 640. */
export function compact(v: number): string {
	const a = Math.abs(v);
	if (a >= 1e9) return `${+(v / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
	if (a >= 1e6) return `${+(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
	if (a >= 1e4) return `${+(v / 1e3).toFixed(0)}k`;
	return n(v);
}
/** Whole dollars from $100 up, cents below, three places under ten cents: "$1,743", "$12.40", "$0.064". */
export function usd(v: number): string {
	const a = Math.abs(v);
	if (a >= 100) return `$${Math.round(v).toLocaleString("en-US")}`;
	if (a >= 0.1 || a === 0) return `$${v.toFixed(2)}`;
	return `$${v.toFixed(3)}`;
}
export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;
export const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
export const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);

/** Totals' cache hit rate: what came from the provider's cache of all that was read in. */
export const cacheHit = (t: { inputTokens: number; cacheReadTokens: number }) => ratio(t.cacheReadTokens, t.inputTokens + t.cacheReadTokens);

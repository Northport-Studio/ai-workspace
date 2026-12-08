/** `1 file` / `3 files`: a count with its noun; `many` defaults to the noun plus `s`. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * A file size: `812 B`, `4.2 KB` (one decimal under 10 KB), `37 KB`, `3.4 MB`. Anything that is not a size (not a
 * finite number, or below zero) reads as `empty`.
 */
export function formatBytes(bytes: unknown, empty = ""): string {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return empty;
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** How each unit of `timeAgo` reads after its number, smallest first (seconds, minutes, hours, days). */
const AGO_UNITS = {
	/** `5m`, `3h`, `2d`. */
	short: ["s", "m", "h", "d"],
	/** `5 min`, `3 h`, `2 d`. */
	spaced: [" s", " min", " h", " d"],
	/** `5 m`, `3 h`, `2 d`: the run chips. */
	chip: [" s", " m", " h", " d"],
	/** `5m`, `3h`, then `yesterday` and `4 days`. */
	days: ["s", "m", "h", " days"],
} as const;

export interface AgoOptions {
	now?: number;
	units?: keyof typeof AGO_UNITS;
	/** How each unit is made from the one below it: rounded down (default), or `Math.round`. */
	round?: (n: number) => number;
	/** After the amount (default ` ago`). */
	suffix?: string;
	/** What under a minute reads (default `just now`); null: the seconds (`12 s ago`). */
	recent?: string | null;
	/** From this many days on: the date (`Oct 3, 2026`) instead. */
	dateFrom?: number;
}

/** How long ago a time was, in its largest whole unit: `just now`, `5m ago`, `3h ago`, `2d ago`. Empty for no time, or one that does not parse. */
export function timeAgo(at: string | number | null | undefined, o: AgoOptions = {}): string {
	const t = typeof at === "number" ? at : Date.parse(at ?? "");
	if (Number.isNaN(t)) return "";
	const { now = Date.now(), round = Math.floor, suffix = " ago", recent = "just now", units = "short" } = o;
	let n = round(Math.max(0, now - t) / 1000);
	let unit = 0;
	for (const size of [60, 60, 24]) {
		if (n < size) break;
		n = round(n / size);
		unit++;
	}
	if (unit === 0 && recent !== null) return recent;
	if (unit === 3 && o.dateFrom !== undefined && n >= o.dateFrom) return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
	if (unit === 3 && n === 1 && units === "days") return "yesterday";
	return `${n}${AGO_UNITS[units][unit]}${suffix}`;
}

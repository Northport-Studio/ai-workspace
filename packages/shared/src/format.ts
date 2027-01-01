/** `1 file` / `3 files` / `1,204 rows`: a count with its noun; `many` defaults to the noun plus `s`. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"];

/**
 * A file size: `812 B`, `4.2 KB`, `37 KB`, `3.4 MB`, `2 GB`: binary steps, one decimal below ten (none when it is
 * `.0`). Anything that is not a size (not a finite number, or below zero) reads as `empty`.
 */
export function formatBytes(bytes: unknown, empty = ""): string {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return empty;
	let n = bytes;
	let unit = 0;
	while (n >= 1024 && unit < BYTE_UNITS.length - 1) {
		n /= 1024;
		unit++;
	}
	return `${unit === 0 || n >= 10 ? Math.round(n) : Number(n.toFixed(1))} ${BYTE_UNITS[unit]}`;
}

/** How each unit of `formatDuration` reads after its number, smallest first (seconds, minutes, hours, days). */
const DURATION_UNITS = {
	/** `38s`, `4m 12s`, `1h 5m`, `2d 3h`. */
	short: ["s", "m", "h", "d"],
	/** `12 min`, `1 h 30 min`, `2 d 3 h`: whole minutes, `Under a minute` below one (`from: "s"`: `42 s`, `2 min 10 s`). */
	spaced: [" s", " min", " h", " d"],
} as const;

export interface DurationOptions {
	units?: keyof typeof DURATION_UNITS;
	/** What no duration (null, not finite, below zero) reads (default `—`). */
	empty?: string;
	/**
	 * The smallest unit shown: `s` (the default for `short`), `min` (the default for `spaced`), or `ms`, which reads
	 * `212 ms` below a second and `1.4 s` below ten, then as `s` does.
	 */
	from?: "ms" | "s" | "min";
}

/** A length of time in milliseconds, in its two largest units: `38s`, `4m 12s`, `1h 5m`; `—` for none. */
export function formatDuration(ms: number | null | undefined, o: DurationOptions = {}): string {
	const { units = "short", empty = "—" } = o;
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return empty;
	const names = DURATION_UNITS[units];
	const from = o.from ?? (units === "spaced" ? "min" : "s");
	if (from === "ms" && ms < 1000) return `${Math.round(ms)}${units === "spaced" ? " " : ""}ms`;
	if (from === "ms" && ms < 10_000) return `${Number((ms / 1000).toFixed(1))}${names[0]}`;
	let unit = from === "min" ? 1 : 0;
	let n = Math.round(ms / (unit ? 60_000 : 1000));
	if (unit && n < 1) return "Under a minute";
	let rest = 0;
	for (const size of [60, 60, 24].slice(unit)) {
		if (n < size) break;
		rest = n % size;
		n = Math.floor(n / size);
		unit++;
	}
	const big = `${n}${names[unit]}`;
	return rest ? `${big} ${rest}${names[unit - 1]}` : big;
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

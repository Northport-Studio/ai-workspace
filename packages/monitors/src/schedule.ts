// Schedules shared by flows and cron monitors: a simple interval ("30s",
// "5m", "1h") or a 5-field cron expression evaluated in a timezone. Ported
// from Internalize's utils/schedule.ts; the cron evaluator is our own so the
// box bundle and the API carry no dependency for it.

export type ParsedSchedule =
	| { kind: "interval"; intervalMs: number }
	| { kind: "cron"; expression: string; fields: CronFields };

export const DEFAULT_TIMEZONE = "UTC";
/** The floor for flow schedules. */
export const MIN_INTERVAL_SECONDS = 30;

export interface CronFields {
	minute: Set<number>;
	hour: Set<number>;
	day: Set<number>;
	month: Set<number>;
	weekday: Set<number>;
	/** Day-of-month and day-of-week are OR'ed when both are restricted (Vixie cron). */
	dayRestricted: boolean;
	weekdayRestricted: boolean;
}

export function parseIntervalMs(schedule: string): number | null {
	const match = schedule.match(/^(\d+)(s|m|h)$/);
	if (!match) return null;
	const value = parseInt(match[1]!, 10);
	if (value <= 0) return null;
	if (match[2] === "s") return value * 1000;
	if (match[2] === "m") return value * 60 * 1000;
	return value * 60 * 60 * 1000;
}

export function isValidTimezone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function parseField(raw: string, min: number, max: number, names?: string[]): Set<number> | null {
	const out = new Set<number>();
	const value = (token: string): number | null => {
		const lower = token.toLowerCase();
		if (names) {
			const at = names.indexOf(lower);
			if (at !== -1) return at + min;
		}
		if (!/^\d+$/.test(token)) return null;
		return parseInt(token, 10);
	};
	for (const part of raw.split(",")) {
		const [range, stepRaw] = part.split("/") as [string, string | undefined];
		const step = stepRaw === undefined ? 1 : /^\d+$/.test(stepRaw) ? parseInt(stepRaw, 10) : NaN;
		if (!Number.isFinite(step) || step < 1) return null;
		let lo: number;
		let hi: number;
		if (range === "*") {
			lo = min;
			hi = max;
		} else if (range.includes("-")) {
			const [a, b] = range.split("-");
			const va = value(a ?? "");
			const vb = value(b ?? "");
			if (va === null || vb === null) return null;
			lo = va;
			hi = vb;
		} else {
			const v = value(range);
			if (v === null) return null;
			lo = v;
			hi = stepRaw === undefined ? v : max;
		}
		if (lo < min || hi > max || lo > hi) return null;
		for (let v = lo; v <= hi; v += step) out.add(v);
	}
	return out.size ? out : null;
}

export function parseCron(expression: string): CronFields | null {
	const parts = expression.trim().split(/\s+/);
	if (parts.length !== 5) return null;
	const [m, h, d, mo, wd] = parts as [string, string, string, string, string];
	const minute = parseField(m, 0, 59);
	const hour = parseField(h, 0, 23);
	const day = parseField(d, 1, 31);
	const month = parseField(mo, 1, 12, MONTHS);
	const weekdayRaw = parseField(wd, 0, 7, DAYS);
	if (!minute || !hour || !day || !month || !weekdayRaw) return null;
	const weekday = new Set([...weekdayRaw].map((v) => (v === 7 ? 0 : v)));
	return { minute, hour, day, month, weekday, dayRestricted: d !== "*", weekdayRestricted: wd !== "*" };
}

export function parseSchedule(schedule: string): ParsedSchedule | null {
	const trimmed = schedule.trim();
	const intervalMs = parseIntervalMs(trimmed);
	if (intervalMs) return { kind: "interval", intervalMs };
	// 5-field cron only: a seconds field could undercut the interval floor.
	const fields = parseCron(trimmed);
	return fields ? { kind: "cron", expression: trimmed, fields } : null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(date: Date, timezone: string) {
	let fmt = formatters.get(timezone);
	if (!fmt) {
		fmt = new Intl.DateTimeFormat("en-US", {
			timeZone: timezone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
			weekday: "short",
		});
		formatters.set(timezone, fmt);
	}
	const parts: Record<string, string> = {};
	for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
	return {
		month: Number(parts.month),
		day: Number(parts.day),
		hour: Number(parts.hour) % 24,
		minute: Number(parts.minute),
		weekday: DAYS.indexOf((parts.weekday ?? "").slice(0, 3).toLowerCase()),
	};
}

function dayMatches(fields: CronFields, day: number, weekday: number): boolean {
	const d = fields.day.has(day);
	const w = fields.weekday.has(weekday);
	if (fields.dayRestricted && fields.weekdayRestricted) return d || w;
	return d && w;
}

const MINUTE = 60_000;
/** Search limit: a valid expression fires within about four years (Feb 29). */
const SEARCH_LIMIT_MS = 1_470 * 24 * 60 * MINUTE;

function nextCron(fields: CronFields, from: Date, timezone: string): Date | null {
	let t = Math.floor(from.getTime() / MINUTE) * MINUTE + MINUTE;
	const end = t + SEARCH_LIMIT_MS;
	while (t < end) {
		const p = localParts(new Date(t), timezone);
		if (!fields.month.has(p.month) || !dayMatches(fields, p.day, p.weekday)) {
			t += (24 * 60 - (p.hour * 60 + p.minute)) * MINUTE;
			continue;
		}
		if (!fields.hour.has(p.hour)) {
			t += (60 - p.minute) * MINUTE;
			continue;
		}
		if (!fields.minute.has(p.minute)) {
			t += MINUTE;
			continue;
		}
		return new Date(t);
	}
	return null;
}

export function nextFireTimes(
	schedule: string,
	opts: { from?: Date; timezone?: string; count?: number } = {},
): Date[] {
	const parsed = parseSchedule(schedule);
	if (!parsed) return [];
	const from = opts.from ?? new Date();
	const count = opts.count ?? 1;
	if (parsed.kind === "interval") {
		return Array.from({ length: count }, (_, i) => new Date(from.getTime() + parsed.intervalMs * (i + 1)));
	}
	const tz = opts.timezone && isValidTimezone(opts.timezone) ? opts.timezone : DEFAULT_TIMEZONE;
	const out: Date[] = [];
	let cursor = from;
	for (let i = 0; i < count; i++) {
		const next = nextCron(parsed.fields, cursor, tz);
		if (!next) break;
		out.push(next);
		cursor = next;
	}
	return out;
}

export function nextFireAt(schedule: string, opts: { from?: Date; timezone?: string } = {}): Date | null {
	return nextFireTimes(schedule, { ...opts, count: 1 })[0] ?? null;
}

/** Smallest gap (seconds) the schedule produces over the next `sample` runs. */
export function tightestGapSeconds(schedule: string, timezone = DEFAULT_TIMEZONE, sample = 100): number | null {
	const parsed = parseSchedule(schedule);
	if (!parsed) return null;
	if (parsed.kind === "interval") return Math.round(parsed.intervalMs / 1000);
	const times = nextFireTimes(schedule, { timezone, count: sample });
	if (times.length < 2) return null;
	let min = Infinity;
	for (let i = 1; i < times.length; i += 1) {
		min = Math.min(min, (times[i]!.getTime() - times[i - 1]!.getTime()) / 1000);
	}
	return Number.isFinite(min) ? Math.round(min) : null;
}

/** Expected gap between runs, for staleness and lateness (seconds). */
export function expectedIntervalSeconds(schedule: string, timezone = DEFAULT_TIMEZONE): number | null {
	const parsed = parseSchedule(schedule);
	if (!parsed) return null;
	if (parsed.kind === "interval") return Math.round(parsed.intervalMs / 1000);
	const times = nextFireTimes(schedule, { timezone, count: 2 });
	if (times.length < 2) return null;
	return Math.round((times[1]!.getTime() - times[0]!.getTime()) / 1000);
}

/** Why a schedule is refused, or null when it is valid and not tighter than `minSeconds`. */
export function scheduleProblem(schedule: string, timezone = DEFAULT_TIMEZONE, minSeconds = MIN_INTERVAL_SECONDS): string | null {
	if (!parseSchedule(schedule)) return "Use an interval like 30s, 5m or 1h, or a 5-field cron expression";
	if (!isValidTimezone(timezone)) return `Unknown timezone ${timezone}`;
	const gap = tightestGapSeconds(schedule, timezone);
	if (gap !== null && gap < minSeconds) return `Runs at most every ${minSeconds} seconds`;
	return null;
}

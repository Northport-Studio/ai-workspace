/**
 * The date picker's calendar math and keyboard (F23), as pure functions on local dates (the time of day is ignored).
 * The component calls these; the tests call them directly.
 */

/** A copy of `d` at local midnight. */
export function day(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** `n` months on, clamped to the month's last day (Jan 31 + 1 month is Feb 28 or 29). */
export function addMonths(d: Date, n: number): Date {
	const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
	const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
	return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last));
}

export function sameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
	return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** The 42 days (six weeks) a month view shows, starting on `weekStart` (0 Sunday, 1 Monday). */
export function monthGrid(year: number, month: number, weekStart: 0 | 1 = 1): Date[] {
	const first = new Date(year, month, 1);
	const lead = (first.getDay() - weekStart + 7) % 7;
	return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - lead + i));
}

/** Weekday initials in the grid's order. */
export function weekdays(weekStart: 0 | 1 = 1, locale?: string): string[] {
	const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
	return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 7 + weekStart + i)));
}

/**
 * The day a key moves the focus to: arrows a day or a week, PageUp/PageDown a month (Shift a year), Home/End the
 * week's start and end. Null when the key is not the grid's.
 */
export function dateKey(key: string, shift: boolean, focus: Date, weekStart: 0 | 1 = 1): Date | null {
	switch (key) {
		case "ArrowLeft":
			return addDays(focus, -1);
		case "ArrowRight":
			return addDays(focus, 1);
		case "ArrowUp":
			return addDays(focus, -7);
		case "ArrowDown":
			return addDays(focus, 7);
		case "PageUp":
			return addMonths(focus, shift ? -12 : -1);
		case "PageDown":
			return addMonths(focus, shift ? 12 : 1);
		case "Home":
			return addDays(focus, -((focus.getDay() - weekStart + 7) % 7));
		case "End":
			return addDays(focus, 6 - ((focus.getDay() - weekStart + 7) % 7));
		default:
			return null;
	}
}

/** Keep `d` inside [min, max]. */
export function clampDay(d: Date, min?: Date, max?: Date): Date {
	if (min && d < day(min)) return day(min);
	if (max && d > day(max)) return day(max);
	return d;
}

const UNITS: Record<string, (d: Date, n: number) => Date> = {
	day: addDays,
	week: (d, n) => addDays(d, 7 * n),
	month: addMonths,
	year: (d, n) => addMonths(d, 12 * n),
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * A typed date or phrase as a day, or null: "today", "tomorrow", "yesterday", "in 3 days", "in 2 weeks",
 * "3 days ago", "next week", "next month", "friday" / "next friday" (the coming one), "2027-01-05", or anything
 * `Date` reads ("Jan 5 2027").
 */
export function parseDate(text: string, today: Date = new Date()): Date | null {
	const t = text.trim().toLowerCase().replace(/\s+/g, " ");
	const now = day(today);
	if (!t) return null;
	if (t === "today" || t === "now") return now;
	if (t === "tomorrow") return addDays(now, 1);
	if (t === "yesterday") return addDays(now, -1);
	let m = /^in (\d+|a|an|one) (day|week|month|year)s?$/.exec(t);
	if (m) return UNITS[m[2]!]!(now, /^\d+$/.test(m[1]!) ? Number(m[1]) : 1);
	m = /^(\d+|a|an|one) (day|week|month|year)s? ago$/.exec(t);
	if (m) return UNITS[m[2]!]!(now, -(/^\d+$/.test(m[1]!) ? Number(m[1]) : 1));
	m = /^next (week|month|year)$/.exec(t);
	if (m) return UNITS[m[1]!]!(now, 1);
	m = /^(?:next )?([a-z]+)$/.exec(t);
	if (m) {
		const w = WEEKDAYS.findIndex((name) => m![1]!.length >= 3 && name.startsWith(m![1]!));
		if (w >= 0) return addDays(now, ((w - now.getDay() + 7) % 7) || 7);
	}
	m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
	if (m) {
		const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
		return d.getMonth() === Number(m[2]) - 1 ? d : null;
	}
	if (!/[a-z]{3}|\d+[/.]\d+/.test(t)) return null;
	const parsed = new Date(text);
	return Number.isNaN(parsed.getTime()) ? null : day(parsed);
}

/** A day as `YYYY-MM-DD`. */
export function isoDay(d: Date): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

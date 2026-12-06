/*
 * Days as the calendar, `@` and date mentions read and write them: `YYYY-MM-DD`, shown as "Wed 16 Dec". Pure, so the
 * editor can offer a date without loading the calendar.
 */
const DAY = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const today = (): string => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** A day as people read it: "Tue 16 Dec". */
export const dayLabel = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** `[[date:2026-12-16]](Tue 16 Dec)`: what a mention of a day writes. */
export const dateMention = (day: string): string => `[[date:${day}]](${dayLabel(day)})`;

/** A typed day, read the way people write it: `2026-12-16`, `16 Dec`, `Dec 16`, `today`, `tomorrow`. */
export function readDay(text: string, now: string = today()): string | null {
	const t = text.trim().toLowerCase();
	if (t === "today") return now;
	if (t === "tomorrow") return addDays(now, 1);
	if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return Number.isNaN(Date.parse(t)) ? null : t;
	const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
	const dayFirst = /^(\d{1,2})\s+([a-z]{3})[a-z]*$/.exec(t);
	const monthFirst = /^([a-z]{3})[a-z]*\s+(\d{1,2})$/.exec(t);
	if (!dayFirst && !monthFirst) return null;
	const month = months.indexOf(dayFirst ? dayFirst[2]! : monthFirst![1]!);
	const date = Number(dayFirst ? dayFirst[1] : monthFirst![2]);
	if (month < 0 || date < 1 || date > 31) return null;
	let year = Number(now.slice(0, 4));
	const iso = (y: number) => `${y}-${String(month + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
	if (iso(year) < addDays(now, -60)) year++; // "3 Jan" in December is next January
	return iso(year);
}


import type { CycleNameStyle, CyclePreview, Phase, PhaseTemplate, ScheduleRule } from "../contract/plan.ts";

/**
 * The dates of a workspace's cycles, from its schedule. Pure: the API makes cycles with it, and the settings page
 * and the empty state preview them with it, so they always agree. Days are `YYYY-MM-DD`, counted in UTC.
 */

export interface CycleSpan {
	startsOn: string;
	endsOn: string;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const NTH = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" } as Record<number, string>;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Days since 1970-01-01 for a `YYYY-MM-DD`. */
export function dayNumber(day: string): number {
	return Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}
export function fromDayNumber(n: number): string {
	return new Date(n * DAY_MS).toISOString().slice(0, 10);
}
export function addDays(day: string, n: number): string {
	return fromDayNumber(dayNumber(day) + n);
}
/** 1–7, Monday is 1. */
export function weekdayOf(day: string): number {
	return ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}
/** Days in a span, both ends counted. */
export function spanLength(span: CycleSpan): number {
	return dayNumber(span.endsOn) - dayNumber(span.startsOn) + 1;
}

/** Months since year 0 for a day (`2026-12-06` → 2026 * 12 + 11). */
function monthIndex(day: string): number {
	return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}
function daysInMonth(month: number): number {
	return new Date(Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0)).getUTCDate();
}
function dayOfMonth(month: number, date: number): string {
	return new Date(Date.UTC(Math.floor(month / 12), month % 12, date)).toISOString().slice(0, 10);
}

/** The day a monthly cycle starts in `month`. */
function monthStart(rule: ScheduleRule, month: number): string {
	if (rule.cadence === "monthly_date") return dayOfMonth(month, Math.min(rule.monthDay ?? 1, daysInMonth(month)));
	const weekday = rule.weekday ?? 1;
	const nth = rule.nth ?? 1;
	if (nth === -1) {
		const last = dayOfMonth(month, daysInMonth(month));
		return addDays(last, -((weekdayOf(last) - weekday + 7) % 7));
	}
	const first = dayOfMonth(month, 1);
	return addDays(first, ((weekday - weekdayOf(first) + 7) % 7) + (nth - 1) * 7);
}

/** The first day of a weekly schedule on or after its anchor: every cycle starts a whole number of periods from it. */
function weeklyAnchor(rule: ScheduleRule): number {
	const anchor = rule.anchorOn;
	return dayNumber(anchor) + (((rule.weekday ?? 1) - weekdayOf(anchor) + 7) % 7);
}

/** The cycle that contains `day`. */
export function cycleAt(rule: ScheduleRule, day: string): CycleSpan {
	const every = Math.max(1, rule.every);
	if (rule.cadence === "weekly") {
		const period = 7 * every;
		const anchor = weeklyAnchor(rule);
		const k = Math.floor((dayNumber(day) - anchor) / period);
		const start = anchor + k * period;
		return { startsOn: fromDayNumber(start), endsOn: fromDayNumber(start + period - 1) };
	}
	const anchor = monthIndex(rule.anchorOn);
	let k = Math.floor((monthIndex(day) - anchor) / every);
	if (day < monthStart(rule, anchor + k * every)) k -= 1;
	const startsOn = monthStart(rule, anchor + k * every);
	const next = monthStart(rule, anchor + (k + 1) * every);
	return { startsOn, endsOn: addDays(next, -1) };
}

/** `n` cycles in a row, from the one that contains `day`. */
export function cyclesFrom(rule: ScheduleRule, day: string, n: number): CycleSpan[] {
	const out: CycleSpan[] = [];
	let at = day;
	for (let i = 0; i < n; i++) {
		const span = cycleAt(rule, at);
		out.push(span);
		at = addDays(span.endsOn, 1);
	}
	return out;
}

/** "Every 2 weeks, starting Monday", "Monthly on the 1st", "Monthly on the first Thursday". */
export function describe(rule: ScheduleRule): string {
	const every = Math.max(1, rule.every);
	const weekday = WEEKDAYS[(rule.weekday ?? 1) - 1];
	if (rule.cadence === "weekly") return every === 1 ? `Every week, starting ${weekday}` : `Every ${every} weeks, starting ${weekday}`;
	const head = every === 1 ? "Monthly" : `Every ${every} months`;
	if (rule.cadence === "monthly_date") return `${head} on the ${ordinal(rule.monthDay ?? 1)}`;
	return `${head} on the ${NTH[rule.nth ?? 1]} ${weekday}`;
}

export function ordinal(n: number): string {
	const tens = n % 100;
	if (tens >= 11 && tens <= 13) return `${n}th`;
	return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

/** "Dec 14" */
export function shortDay(day: string): string {
	return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
}

/** "Cycle 24", or the dates: "Nov 30 – Dec 13". */
export function cycleName(style: CycleNameStyle, number: number, span: CycleSpan): string {
	return style === "number" ? `Cycle ${number}` : `${shortDay(span.startsOn)} – ${shortDay(span.endsOn)}`;
}

/** The next `n` cycles a schedule makes from `day`, named as they would be. */
export function preview(rule: ScheduleRule, style: CycleNameStyle, firstNumber: number, day: string, n = 3): CyclePreview[] {
	return cyclesFrom(rule, day, n).map((span, i) => ({ ...span, name: cycleName(style, firstNumber + i, span) }));
}

/** A template's phases for a cycle: days of the cycle become dates, clamped to the cycle. */
export function applyTemplate(template: PhaseTemplate[], span: CycleSpan): Phase[] {
	const length = spanLength(span);
	const at = (n: number) => addDays(span.startsOn, Math.min(Math.max(n, 1), length) - 1);
	return template.map((t, i) => {
		const phase: Phase = { id: `p${i + 1}`, kind: t.kind, name: t.name, from: at(t.fromDay) };
		if (t.kind === "phase") phase.to = at(Math.max(t.toDay ?? t.fromDay, t.fromDay));
		if (t.kind === "point" && t.at) phase.at = t.at;
		return phase;
	});
}

/** A cycle's phases as a template, by day of the cycle. */
export function toTemplate(phases: Phase[], span: CycleSpan): PhaseTemplate[] {
	const length = spanLength(span);
	const dayOf = (d: string) => Math.min(Math.max(dayNumber(d) - dayNumber(span.startsOn) + 1, 1), length);
	return phases.map((p) => {
		const t: PhaseTemplate = { kind: p.kind, name: p.name, fromDay: dayOf(p.from) };
		if (p.kind === "phase") t.toDay = Math.max(dayOf(p.to ?? p.from), t.fromDay);
		if (p.kind === "point" && p.at) t.at = p.at;
		return t;
	});
}

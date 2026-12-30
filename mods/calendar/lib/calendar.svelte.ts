/*
 * Calendar: my entries and shared ones, with what the workspace already knows about days — cycle key dates, the due
 * dates of my tasks, and days that docs and messages mention. Week and month views; changes arrive as
 * `calendar.changed` (shared entries on the workspace channel, private ones on mine) or `plan.changed`.
 */
import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { hub } from "@yard/web/lib/realtime/hub.ts";
import { addDays, today } from "@yard/web/lib/plan/plan.svelte.ts";
import { dayLabel } from "@yard/web/lib/calendar/days.ts";

export { dateMention, dayLabel, readDay } from "@yard/web/lib/calendar/days.ts";

export type CalendarView = "week" | "month";
export type CalendarScope = "all" | "mine" | "workspace";
export type EntryInput = { title: string; notes?: string | null; startsAt: string; endsAt: string; allDay?: boolean; visibility?: "private" | "workspace" };

const weekday = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday 0

/** The Monday of a day's week. */
export const mondayOf = (day: string): string => addDays(day, -weekday(day));
/** The seven days of a day's week, Monday first. */
export const weekDays = (day: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(day), i));
/** A month's grid: whole weeks, Monday first, from the week of its 1st to the week of its last day. */
export function monthGrid(day: string): string[][] {
	const first = `${day.slice(0, 7)}-01`;
	const [y, m] = first.split("-").map(Number) as [number, number];
	const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
	const weeks: string[][] = [];
	for (let from = mondayOf(first); from <= last; from = addDays(from, 7)) weeks.push(weekDays(from));
	return weeks;
}
/** The days a view shows. */
export const rangeOf = (view: CalendarView, day: string): { from: string; to: string } => {
	const days = view === "week" ? weekDays(day) : monthGrid(day).flat();
	return { from: days[0]!, to: days.at(-1)! };
};
/** The local day of a moment. */
export const localDay = (iso: string): string => {
	const at = new Date(iso);
	return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** Entries on a day: those that start on it, or span it. */
export const entriesOn = (entries: CalendarEntryDto[], day: string): CalendarEntryDto[] => entries.filter((e) => localDay(e.startsAt) <= day && localDay(e.endsAt) >= day);
export const datesOn = (dates: CalendarDate[], day: string): CalendarDate[] => dates.filter((d) => d.on === day);

/** One cell of the month grid: the day, whether it is in the month or today, and what it shows (at most `max` lines). */
export interface MonthCell {
	day: string;
	/** The day of the month, 1–31. */
	date: number;
	inMonth: boolean;
	isToday: boolean;
	dates: CalendarDate[];
	entries: CalendarEntryDto[];
	/** Lines that do not fit: "+N more". */
	more: number;
	/** Everything on the day, for the dots on a phone. */
	total: number;
}

/** The month grid as weeks of cells: key dates first, then entries, `max` lines a cell. */
export function monthCells(day: string, now: string, entries: CalendarEntryDto[], dates: CalendarDate[], max = 3): MonthCell[][] {
	const month = day.slice(0, 7);
	return monthGrid(day).map((week) =>
		week.map((d) => {
			const onDates = datesOn(dates, d);
			const onEntries = entriesOn(entries, d);
			const total = onDates.length + onEntries.length;
			const shownDates = onDates.slice(0, max);
			const shownEntries = onEntries.slice(0, Math.max(0, max - shownDates.length));
			return { day: d, date: Number(d.slice(8)), inMonth: d.slice(0, 7) === month, isToday: d === now, dates: shownDates, entries: shownEntries, more: total - shownDates.length - shownEntries.length, total };
		}),
	);
}
export class CalendarState {
	view = $state<CalendarView>("week");
	scope = $state<CalendarScope>("all");
	day = $state(today());
	entries = $state<CalendarEntryDto[]>([]);
	dates = $state<CalendarDate[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly range = $derived(rangeOf(this.view, this.day));

	constructor(
		readonly workspaceId: string,
		readonly userId: string,
	) {}

	start(): () => void {
		hub.start();
		const on = (event: { name: string }) => (event.name === "calendar.changed" || event.name === "plan.changed") && void this.load();
		const offs = [hub.subscribe(`ws:${this.workspaceId}`, on, { onReady: () => void this.load() }), hub.subscribe(`user:${this.userId}`, on)];
		return () => offs.forEach((off) => off());
	}

	async load(): Promise<void> {
		const { from, to } = this.range;
		const answer = await this.#try(() => unwrap(api.GET("/v1/workspaces/{ws}/calendar", { params: { path: { ws: this.workspaceId }, query: { from, to, scope: this.scope } } })));
		if (!answer) return;
		this.entries = answer.entries;
		this.dates = answer.dates;
		this.loaded = true;
	}

	go(step: -1 | 0 | 1): void {
		if (step === 0) this.day = today();
		else if (this.view === "week") this.day = addDays(this.day, 7 * step);
		else {
			const [y, m] = this.day.split("-").map(Number) as [number, number];
			this.day = new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
		}
		void this.load();
	}
	show(view: CalendarView, scope: CalendarScope = this.scope): void {
		this.view = view;
		this.scope = scope;
		void this.load();
	}

	async create(body: EntryInput): Promise<CalendarEntryDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/calendar/entries", { params: { path: { ws: this.workspaceId } }, body })));
		if (made) await this.load();
		return made;
	}
	async update(id: string, body: Partial<EntryInput>): Promise<CalendarEntryDto | null> {
		const next = await this.#try(() => unwrap(api.PATCH("/v1/calendar-entries/{id}", { params: { path: { id } }, body })));
		if (next) this.entries = this.entries.map((e) => (e.id === id ? next : e));
		return next;
	}
	async remove(id: string): Promise<void> {
		if (await this.#try(() => unwrap(api.DELETE("/v1/calendar-entries/{id}", { params: { path: { id } } })))) this.entries = this.entries.filter((e) => e.id !== id);
	}

	async #try<T>(run: () => Promise<T>): Promise<T | null> {
		try {
			this.error = null;
			return await run();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			return null;
		}
	}
}

/*
 * Calendar: my entries and shared ones, with what the workspace already knows about days — cycle key dates, the due
 * dates of my tasks, and days that docs and messages mention. Day, week and month views; changes arrive as
 * `calendar.changed` (shared entries on the workspace channel, private ones on mine) or `plan.changed`.
 *
 * Timed entries sit on an hour grid (`placeTimed`); all-day entries and entries that run past midnight sit in the
 * all-day lane above it (`spansDays`), with the key dates, due dates and mentions.
 */
import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { addDays, today } from "#lib/plan/plan.svelte.ts";
import { dayLabel } from "./days.ts";

export { dateMention, dayLabel, readDay } from "./days.ts";

export type CalendarView = "day" | "week" | "month";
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
export const daysOf = (view: CalendarView, day: string): string[] => (view === "day" ? [day] : view === "week" ? weekDays(day) : monthGrid(day).flat());
/** The first and last day a view shows. */
export const rangeOf = (view: CalendarView, day: string): { from: string; to: string } => {
	const days = daysOf(view, day);
	return { from: days[0]!, to: days.at(-1)! };
};
/** The day one step before or after, in a view's unit: a day, a week, or the 1st of the month. */
export function stepDay(view: CalendarView, day: string, step: -1 | 1): string {
	if (view === "day") return addDays(day, step);
	if (view === "week") return addDays(day, 7 * step);
	const [y, m] = day.split("-").map(Number) as [number, number];
	return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}
/** What the view shows, as its heading: "16 – 22 Dec 2026", "Wednesday 16 December 2026", "December 2026". */
export function viewTitle(view: CalendarView, day: string): string {
	const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
	if (view === "month") return fmt(day, { month: "long", year: "numeric" });
	if (view === "day") return `${fmt(day, { weekday: "long" })} ${fmt(day, { day: "numeric", month: "long", year: "numeric" })}`;
	const [from, to] = [mondayOf(day), addDays(mondayOf(day), 6)];
	if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
	if (from.slice(0, 4) === to.slice(0, 4)) return `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
	return `${fmt(from, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** The local day of a moment. */
export const localDay = (iso: string): string => {
	const at = new Date(iso);
	return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** Minutes after local midnight of a moment. */
export const localMinutes = (iso: string): number => {
	const at = new Date(iso);
	return at.getHours() * 60 + at.getMinutes();
};
/** Entries on a day: those that start on it, or span it. */
export const entriesOn = (entries: CalendarEntryDto[], day: string): CalendarEntryDto[] => entries.filter((e) => localDay(e.startsAt) <= day && localDay(e.endsAt) >= day);
export const datesOn = (dates: CalendarDate[], day: string): CalendarDate[] => dates.filter((d) => d.on === day);
/** An entry for the all-day lane: marked all day, or running past midnight (an end at midnight exactly stays on its day). */
export const spansDays = (entry: CalendarEntryDto): boolean => {
	if (entry.allDay) return true;
	const end = new Date(Date.parse(entry.endsAt) - 1).toISOString();
	return localDay(entry.startsAt) !== localDay(end);
};
/** Earliest first, all-day ones before timed ones. */
export const byStart = (a: CalendarEntryDto, b: CalendarEntryDto): number => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt) || a.title.localeCompare(b.title);

/** A timed entry on the hour grid: minutes from midnight, and its column among the entries it overlaps. */
export type Placed = { entry: CalendarEntryDto; start: number; end: number; col: number; cols: number };
/** The shortest an entry is drawn, in minutes, so a short one still reads. */
export const MIN_SPAN = 20;

/**
 * The timed entries of a day, placed on the hour grid. Entries that overlap share the width: each goes in the
 * first column free at its start, and every entry of a cluster (entries linked by overlaps) gets the cluster's
 * column count.
 */
export function placeTimed(entries: CalendarEntryDto[], day: string): Placed[] {
	const timed = entriesOn(entries, day)
		.filter((e) => !spansDays(e))
		.map((entry) => {
			const start = localMinutes(entry.startsAt);
			return { entry, start, end: Math.min(24 * 60, Math.max(start + MIN_SPAN, localMinutes(entry.endsAt) || 24 * 60)), col: 0, cols: 1 };
		})
		.sort((a, b) => a.start - b.start || b.end - a.end);
	let cluster: Placed[] = [];
	let colEnds: number[] = [];
	let reach = -1;
	const close = () => cluster.forEach((p) => (p.cols = colEnds.length));
	for (const p of timed) {
		if (p.start >= reach) {
			close();
			cluster = [];
			colEnds = [];
		}
		const free = colEnds.findIndex((end) => end <= p.start);
		p.col = free === -1 ? colEnds.length : free;
		colEnds[p.col] = p.end;
		cluster.push(p);
		reach = Math.max(reach, p.end);
	}
	close();
	return timed;
}

/** A new entry's times: the next whole hour today, else nine in the morning; an hour long. */
export function nextSlot(day: string, now: Date = new Date()): { start: string; end: string } {
	const isToday = day === localDay(now.toISOString());
	const hour = isToday ? Math.min(now.getHours() + 1, 23) : 9;
	const hm = (h: number) => `${String(h).padStart(2, "0")}:00`;
	return { start: hm(hour), end: hour === 23 ? "23:59" : hm(hour + 1) };
}
/** `HH:MM` of minutes after midnight. */
export const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export class CalendarState {
	view = $state<CalendarView>("week");
	scope = $state<CalendarScope>("all");
	day = $state(today());
	entries = $state<CalendarEntryDto[]>([]);
	dates = $state<CalendarDate[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly range = $derived(rangeOf(this.view, this.day));
	readonly title = $derived(viewTitle(this.view, this.day));
	/** What the view's heading says when read aloud or shown in a tab. */
	readonly label = $derived(this.view === "week" ? `Week of ${dayLabel(mondayOf(this.day))}` : this.title);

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
		this.day = step === 0 ? today() : stepDay(this.view, this.day, step);
		void this.load();
	}
	/** Pick a day: the view stays, and loads again only when the day is outside what it shows. */
	select(day: string): void {
		const { from, to } = this.range;
		this.day = day;
		if (day < from || day > to) void this.load();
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
	async remove(id: string): Promise<boolean> {
		const gone = await this.#try(() => unwrap(api.DELETE("/v1/calendar-entries/{id}", { params: { path: { id } } })));
		if (gone) this.entries = this.entries.filter((e) => e.id !== id);
		return Boolean(gone);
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

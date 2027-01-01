/*
 * Calendar (a core feature, spec D5; Settings › Features can switch it off): my entries and shared ones, with what
 * the project already knows about days — cycle key dates, the due dates of my items, and days that docs and messages
 * mention. Day, week and month views; changes arrive as `calendar.changed` (shared entries on the project's channel,
 * private ones on mine) or `plan.changed`. `CalendarState` reads and writes; `CalendarEditor` is the entry open in
 * the form (new on a day, one of mine) or shown read-only (someone else's).
 */
import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { addDays, today } from "#lib/plan/plan.svelte.ts";
import { dayLabel } from "./days.ts";

export { dateMention, dayLabel, readDay } from "./days.ts";
export { today };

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
/** The days a view reads. A day view reads its week, so stepping a day inside it needs no new read. */
export const rangeOf = (view: CalendarView, day: string): { from: string; to: string } => {
	const days = view === "month" ? monthGrid(day).flat() : weekDays(day);
	return { from: days[0]!, to: days.at(-1)! };
};
/** The day a step from `day` lands on: a day, a week or the 1st of the next month. */
export function stepDay(view: CalendarView, day: string, step: -1 | 1): string {
	if (view === "day") return addDays(day, step);
	if (view === "week") return addDays(day, 7 * step);
	const [y, m] = day.split("-").map(Number) as [number, number];
	return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}
/** The view's title: the day, the week's first and last day, or the month. */
export function viewTitle(view: CalendarView, day: string): string {
	if (view === "day") return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
	if (view === "week") {
		const days = weekDays(day);
		return `${dayLabel(days[0]!)} – ${dayLabel(days[6]!)}`;
	}
	return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}
/** The local day of a moment. */
export const localDay = (iso: string): string => {
	const at = new Date(iso);
	return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** Entries on a day: those that start on it, or span it; all-day ones first, then by start. */
export const entriesOn = (entries: CalendarEntryDto[], day: string): CalendarEntryDto[] =>
	entries.filter((e) => localDay(e.startsAt) <= day && localDay(e.endsAt) >= day).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt));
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
	/** The day has a cycle key date: its dot on a phone is the accent's. */
	keyDate: boolean;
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
			return { day: d, date: Number(d.slice(8)), inMonth: d.slice(0, 7) === month, isToday: d === now, dates: shownDates, entries: shownEntries, more: total - shownDates.length - shownEntries.length, total, keyDate: onDates.some((x) => x.kind === "milestone") };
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
	#read = "";

	constructor(
		/** The project's id: the `{ws}` the calendar routes take. */
		readonly projectId: string,
		readonly userId: string,
		view: CalendarView = "week",
	) {
		this.view = view;
	}

	start(): () => void {
		hub.start();
		const on = (event: { name: string }) => (event.name === "calendar.changed" || event.name === "plan.changed") && void this.load(true);
		const offs = [hub.subscribe(`ws:${this.projectId}`, on, { onReady: () => void this.load(true) }), hub.subscribe(`user:${this.userId}`, on)];
		return () => offs.forEach((off) => off());
	}

	/** Reads the view's days; `again` reads them even when they are the ones read last. */
	async load(again = false): Promise<void> {
		const { from, to } = this.range;
		const key = `${from}|${to}|${this.scope}`;
		if (!again && this.loaded && key === this.#read) return;
		this.#read = key;
		const answer = await this.#try(() => unwrap(api.GET("/v1/workspaces/{ws}/calendar", { params: { path: { ws: this.projectId }, query: { from, to, scope: this.scope } } })));
		if (!answer) return;
		this.entries = answer.entries;
		this.dates = answer.dates;
		this.loaded = true;
	}

	go(step: -1 | 0 | 1): void {
		this.day = step === 0 ? today() : stepDay(this.view, this.day, step);
		void this.load();
	}
	show(view: CalendarView, scope: CalendarScope = this.scope): void {
		this.view = view;
		this.scope = scope;
		void this.load();
	}
	/** A day picked in the grid: it becomes the day in view (the phone's month shows its agenda under the grid). */
	pick(day: string, view: CalendarView = this.view): void {
		this.day = day;
		this.show(view);
	}

	async create(body: EntryInput): Promise<CalendarEntryDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/calendar/entries", { params: { path: { ws: this.projectId } }, body })));
		if (made) await this.load(true);
		return made;
	}
	async update(id: string, body: Partial<EntryInput>): Promise<CalendarEntryDto | null> {
		const next = await this.#try(() => unwrap(api.PATCH("/v1/calendar-entries/{id}", { params: { path: { id } }, body })));
		if (next) this.entries = this.entries.map((e) => (e.id === id ? next : e));
		return next;
	}
	async remove(id: string): Promise<boolean> {
		const done = await this.#try(() => unwrap(api.DELETE("/v1/calendar-entries/{id}", { params: { path: { id } } })));
		if (done) this.entries = this.entries.filter((e) => e.id !== id);
		return !!done;
	}
	/** An entry by its id (a search hit, a backlink): its day comes into view. */
	async openRef(id: string): Promise<CalendarEntryDto | null> {
		const entry = await this.#try(() => unwrap(api.GET("/v1/calendar-entries/{id}", { params: { path: { id } } })));
		if (!entry) {
			this.error = "That calendar entry is not yours to see, or no longer exists.";
			return null;
		}
		this.day = localDay(entry.startsAt);
		await this.load();
		return entry;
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

/** The entry form's fields. */
export type EntryDraft = { id: string | null; title: string; notes: string; day: string; start: string; end: string; allDay: boolean; shared: boolean };

export const blankDraft = (day: string): EntryDraft => ({ id: null, title: "", notes: "", day, start: "09:00", end: "10:00", allDay: false, shared: false });

/** An entry's fields as the form edits them, in local time. */
export function draftOf(entry: CalendarEntryDto): EntryDraft {
	const hm = (iso: string) => new Date(iso).toTimeString().slice(0, 5);
	return { id: entry.id, title: entry.title, notes: entry.notes ?? "", day: localDay(entry.startsAt), start: hm(entry.startsAt), end: hm(entry.endsAt), allDay: entry.allDay, shared: entry.visibility === "workspace" };
}

/** What the API takes for a draft: an all-day entry runs 00:00–23:59; an end before the start moves to the start. */
export function inputOf(draft: EntryDraft): EntryInput {
	const at = (hm: string) => new Date(`${draft.day}T${hm}:00`).toISOString();
	const start = draft.allDay ? "00:00" : draft.start;
	const end = draft.allDay ? "23:59" : draft.end < draft.start ? draft.start : draft.end;
	return { title: draft.title.trim(), notes: draft.notes.trim() || null, startsAt: at(start), endsAt: at(end), allDay: draft.allDay, visibility: draft.shared ? "workspace" : "private" };
}

/** The entry open on the page: in the form (`draft`), or someone else's shown read-only (`open`). */
export class CalendarEditor {
	draft = $state<EntryDraft | null>(null);
	open = $state<CalendarEntryDto | null>(null);
	saving = $state(false);

	constructor(private readonly cal: () => CalendarState | null) {}

	/** The entry whose links the Linked panel shows. */
	get entryId(): string | null {
		return this.draft?.id ?? this.open?.id ?? null;
	}
	get entryTitle(): string {
		return this.draft?.id ? this.draft.title : (this.open?.title ?? "");
	}

	add(day: string): void {
		this.open = null;
		this.draft = blankDraft(day);
	}
	edit(entry: CalendarEntryDto): void {
		if (!entry.mine) {
			this.open = entry;
			this.draft = null;
			return;
		}
		this.open = null;
		this.draft = draftOf(entry);
	}
	set(change: Partial<EntryDraft>): void {
		if (this.draft) this.draft = { ...this.draft, ...change };
	}
	close(): void {
		this.draft = null;
		this.open = null;
	}

	async save(): Promise<void> {
		const cal = this.cal();
		const draft = this.draft;
		if (!cal || !draft?.title.trim() || this.saving) return;
		this.saving = true;
		try {
			const body = inputOf(draft);
			const done = draft.id ? await cal.update(draft.id, body) : await cal.create(body);
			if (done) {
				this.draft = null;
				// The new entry's day comes into view.
				if (!draft.id && cal.view === "day") cal.pick(draft.day);
			}
		} finally {
			this.saving = false;
		}
	}
	async remove(): Promise<void> {
		const cal = this.cal();
		const id = this.draft?.id;
		if (cal && id && (await cal.remove(id))) this.draft = null;
	}
}

import { z } from "zod";

/**
 * Calendar: each person's entries (private unless shared with the workspace), and dates computed from the rest of
 * the workspace — cycle and event key dates, the due dates of my tasks, and days that docs and messages mention
 * (`[[date:2026-12-16]](Tue 16 Dec)`). Days are `YYYY-MM-DD`; times ISO 8601.
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A date: YYYY-MM-DD.");

export const CalendarVisibility = z.enum(["private", "workspace"]).meta({ id: "CalendarVisibility" });

export const CalendarEntryDto = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		owner: z.object({ id: z.string(), name: z.string() }),
		title: z.string(),
		notes: z.string().nullable(),
		startsAt: z.string(),
		endsAt: z.string(),
		allDay: z.boolean(),
		/** `private`: only its owner sees it. `workspace`: everyone in the workspace. */
		visibility: CalendarVisibility,
		mine: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "CalendarEntry" });
export type CalendarEntryDto = z.infer<typeof CalendarEntryDto>;

/** A date the calendar shows without storing it: a cycle's point or phase, a due date, or a mention of the day. */
export const CalendarDate = z
	.object({
		on: Day,
		/** `point`: a dated point of a cycle or event. `phase`: the first day of one of its phases. `due`: a task assigned to me. `mention`: a doc or message mentions the day. */
		kind: z.enum(["point", "phase", "due", "mention"]),
		label: z.string(),
		/** A point's time, `HH:MM`. */
		at: z.string().nullable().optional(),
		/** What it comes from, as an entity key (`cycle:cyc_…`, `task:tsk_…`, `doc:…`, `conversation-message:…`). */
		ref: z.string(),
		/** The cycle, the task's number, or the doc's or conversation's name. */
		detail: z.string().nullable(),
	})
	.meta({ id: "CalendarDate" });
export type CalendarDate = z.infer<typeof CalendarDate>;

export const CalendarDto = z.object({ entries: z.array(CalendarEntryDto), dates: z.array(CalendarDate) }).meta({ id: "Calendar" });
export type CalendarDto = z.infer<typeof CalendarDto>;

export const CalendarQuery = z.object({
	from: Day,
	to: Day,
	/** `all` (default): mine, shared and plan dates. `mine`: my entries and my due dates. `workspace`: shared entries and plan dates. */
	scope: z.enum(["all", "mine", "workspace"]).optional(),
});

export const CreateCalendarEntryBody = z
	.object({
		title: z.string().trim().min(1).max(200),
		notes: z.string().max(20_000).nullable().optional(),
		startsAt: z.iso.datetime({ offset: true }),
		endsAt: z.iso.datetime({ offset: true }),
		allDay: z.boolean().optional(),
		visibility: CalendarVisibility.optional(),
	})
	.meta({ id: "CreateCalendarEntryBody" });
export const UpdateCalendarEntryBody = CreateCalendarEntryBody.partial().meta({ id: "UpdateCalendarEntryBody" });

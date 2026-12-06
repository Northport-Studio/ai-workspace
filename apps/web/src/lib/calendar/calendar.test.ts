// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CalendarEntryDto } from "@yard/shared/contract";
import { dateMention, dayLabel, entriesOn, hhmm, monthGrid, mondayOf, placeTimed, rangeOf, readDay, spansDays, stepDay, viewTitle, weekDays } from "./calendar.svelte.ts";

describe("calendar days", () => {
	test("weeks start on Monday; a month is whole weeks", () => {
		expect(mondayOf("2026-12-16")).toBe("2026-12-14");
		expect(mondayOf("2026-12-14")).toBe("2026-12-14");
		expect(weekDays("2026-12-20")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
		const dec = monthGrid("2026-12-16");
		expect(dec).toHaveLength(5);
		expect(dec[0]![0]).toBe("2026-11-30");
		expect(dec.at(-1)!.at(-1)).toBe("2027-01-03");
		expect(rangeOf("week", "2026-12-16")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
		expect(rangeOf("month", "2026-12-16")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
	});

	test("a day reads as a mention and from what people type", () => {
		expect(dayLabel("2026-12-16")).toBe("Wed 16 Dec");
		expect(dateMention("2026-12-16")).toBe("[[date:2026-12-16]](Wed 16 Dec)");
		expect(readDay("16 Dec", "2026-12-04")).toBe("2026-12-16");
		expect(readDay("Dec 16", "2026-12-04")).toBe("2026-12-16");
		expect(readDay("3 january", "2026-12-04")).toBe("2027-01-03");
		expect(readDay("tomorrow", "2026-12-04")).toBe("2026-12-05");
		expect(readDay("2026-12-16")).toBe("2026-12-16");
		expect(readDay("menu")).toBeNull();
		expect(readDay("40 Dec")).toBeNull();
	});

	test("an entry shows on every day it spans", () => {
		const entry = { id: "cal_1", startsAt: "2026-12-16T12:00:00Z", endsAt: "2026-12-18T12:00:00Z" } as CalendarEntryDto;
		expect(["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"].map((d) => entriesOn([entry], d).length)).toEqual([0, 1, 1, 1, 0]);
	});

	test("a day view steps a day, a week a week, a month to the next 1st; headings name the range", () => {
		expect(rangeOf("day", "2026-12-16")).toEqual({ from: "2026-12-16", to: "2026-12-16" });
		expect(stepDay("day", "2026-12-31", 1)).toBe("2027-01-01");
		expect(stepDay("week", "2026-12-16", -1)).toBe("2026-12-09");
		expect(stepDay("month", "2026-01-31", 1)).toBe("2026-02-01");
		expect(viewTitle("week", "2026-12-16")).toBe("14 – 20 Dec 2026");
		expect(viewTitle("week", "2026-12-02")).toBe("30 Nov – 6 Dec 2026");
		expect(viewTitle("week", "2026-12-30")).toBe("28 Dec 2026 – 3 Jan 2027");
		expect(viewTitle("month", "2026-12-16")).toBe("December 2026");
		expect(viewTitle("day", "2026-12-16")).toBe("Wednesday 16 December 2026");
		expect(hhmm(9 * 60 + 5)).toBe("09:05");
	});

	test("timed entries share the width only with the ones they overlap; long and all-day ones go to the lane", () => {
		// Local times, so the test holds in any time zone.
		const at = (day: string, hm: string) => new Date(`${day}T${hm}:00`).toISOString();
		const entry = (id: string, from: string, to: string, more: Partial<CalendarEntryDto> = {}) => ({ id, title: id, allDay: false, startsAt: at("2026-12-16", from), endsAt: at("2026-12-16", to), ...more }) as CalendarEntryDto;
		const entries = [entry("a", "09:00", "10:00"), entry("b", "09:30", "11:00"), entry("c", "10:00", "10:30"), entry("d", "12:00", "12:05"), entry("all", "00:00", "23:59", { allDay: true }), entry("late", "22:00", "02:00", { endsAt: at("2026-12-17", "02:00") })];
		const placed = Object.fromEntries(placeTimed(entries, "2026-12-16").map((p) => [p.entry.id, [p.start, p.end, p.col, p.cols]]));
		expect(placed).toEqual({ a: [540, 600, 0, 2], b: [570, 660, 1, 2], c: [600, 630, 0, 2], d: [720, 740, 0, 1] });
		expect(entries.filter(spansDays).map((e) => e.id)).toEqual(["all", "late"]);
		expect(spansDays(entry("to-midnight", "23:00", "00:00", { endsAt: at("2026-12-17", "00:00") }))).toBe(false);
		expect(placeTimed([entry("to-midnight", "23:00", "00:00", { endsAt: at("2026-12-17", "00:00") })], "2026-12-16")[0]!.end).toBe(1440);
	});
});

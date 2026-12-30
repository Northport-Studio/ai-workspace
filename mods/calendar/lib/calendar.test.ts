// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
import { dateMention, dayLabel, entriesOn, monthCells, monthGrid, mondayOf, rangeOf, readDay, weekDays } from "./calendar.svelte.ts";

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

	test("month cells: in the month, today, and at most `max` lines with the rest as more", () => {
		const dates = [
			{ kind: "milestone", on: "2026-12-16", label: "Beta", detail: "Cycle 4", ref: "cycle:c1" },
			{ kind: "due", on: "2026-12-16", label: "Ship crops", detail: "YARD-1", ref: "item:i1" },
		] as CalendarDate[];
		const entry = (id: string, from: string, to: string) => ({ id, startsAt: `${from}T12:00:00Z`, endsAt: `${to}T12:00:00Z` }) as CalendarEntryDto;
		const entries = [entry("a", "2026-12-16", "2026-12-16"), entry("b", "2026-12-15", "2026-12-17")];
		const weeks = monthCells("2026-12-03", "2026-12-16", entries, dates, 3);
		expect(weeks).toHaveLength(5);
		expect(weeks.every((w) => w.length === 7)).toBe(true);
		const cells = weeks.flat();
		const first = cells[0]!;
		expect(first).toMatchObject({ day: "2026-11-30", date: 30, inMonth: false, isToday: false, total: 0, more: 0 });
		const wed = cells.find((c) => c.day === "2026-12-16")!;
		expect(wed.isToday).toBe(true);
		expect(wed.inMonth).toBe(true);
		expect(wed.total).toBe(4);
		expect(wed.dates.map((d) => d.label)).toEqual(["Beta", "Ship crops"]);
		expect(wed.entries.map((e) => e.id)).toEqual(["a"]);
		expect(wed.more).toBe(1);
		const thu = cells.find((c) => c.day === "2026-12-17")!;
		expect(thu).toMatchObject({ total: 1, more: 0 });
		expect(thu.entries.map((e) => e.id)).toEqual(["b"]);
		expect(cells.filter((c) => c.isToday)).toHaveLength(1);
		// A month that starts on a Monday has no leading days from the month before.
		expect(monthCells("2027-02-10", "2026-12-16", [], [])[0]![0]!.day).toBe("2027-02-01");
	});

	test("an entry shows on every day it spans", () => {
		const entry = { id: "cal_1", startsAt: "2026-12-16T12:00:00Z", endsAt: "2026-12-18T12:00:00Z" } as CalendarEntryDto;
		expect(["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"].map((d) => entriesOn([entry], d).length)).toEqual([0, 1, 1, 1, 0]);
	});
});

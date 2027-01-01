import { describe, expect, test } from "bun:test";
import { addMonths, clampDay, dateKey, isoDay, monthGrid, parseDate } from "./dates.ts";

// Wednesday 30 December 2026.
const today = new Date(2026, 11, 30, 15, 20);
const iso = (d: Date | null) => (d ? isoDay(d) : null);

describe("monthGrid", () => {
	test("six weeks starting on the week start", () => {
		const grid = monthGrid(2026, 11, 1);
		expect(grid).toHaveLength(42);
		expect(isoDay(grid[0]!)).toBe("2026-11-30"); // the Monday before Tue 1 Dec
		expect(isoDay(monthGrid(2026, 11, 0)[0]!)).toBe("2026-11-29"); // the Sunday
	});
});

describe("dateKey", () => {
	const focus = new Date(2026, 11, 30);
	test("arrows move a day or a week", () => {
		expect(iso(dateKey("ArrowRight", false, focus))).toBe("2026-12-31");
		expect(iso(dateKey("ArrowLeft", false, focus))).toBe("2026-12-29");
		expect(iso(dateKey("ArrowDown", false, focus))).toBe("2027-01-06");
		expect(iso(dateKey("ArrowUp", false, focus))).toBe("2026-12-23");
	});
	test("PageUp and PageDown move a month, Shift a year, clamped to the month's end", () => {
		expect(iso(dateKey("PageDown", false, focus))).toBe("2027-01-30");
		expect(iso(dateKey("PageUp", true, focus))).toBe("2025-12-30");
		expect(isoDay(addMonths(new Date(2027, 0, 31), 1))).toBe("2027-02-28");
	});
	test("Home and End go to the week's start and end", () => {
		expect(iso(dateKey("Home", false, focus, 1))).toBe("2026-12-28");
		expect(iso(dateKey("End", false, focus, 1))).toBe("2027-01-03");
		expect(iso(dateKey("Home", false, focus, 0))).toBe("2026-12-27");
	});
	test("other keys are not the grid's", () => {
		expect(dateKey("a", false, focus)).toBeNull();
	});
});

describe("parseDate", () => {
	test("phrases", () => {
		expect(iso(parseDate("today", today))).toBe("2026-12-30");
		expect(iso(parseDate("Tomorrow", today))).toBe("2026-12-31");
		expect(iso(parseDate("yesterday", today))).toBe("2026-12-29");
		expect(iso(parseDate("in 3 days", today))).toBe("2027-01-02");
		expect(iso(parseDate("in a week", today))).toBe("2027-01-06");
		expect(iso(parseDate("2 weeks ago", today))).toBe("2026-12-16");
		expect(iso(parseDate("next month", today))).toBe("2027-01-30");
		expect(iso(parseDate("friday", today))).toBe("2027-01-01");
		expect(iso(parseDate("next wed", today))).toBe("2027-01-06");
	});
	test("dates", () => {
		expect(iso(parseDate("2027-01-05", today))).toBe("2027-01-05");
		expect(iso(parseDate("2027-02-30", today))).toBeNull();
		expect(iso(parseDate("Jan 5 2027", today))).toBe("2027-01-05");
	});
	test("nonsense is null", () => {
		expect(parseDate("", today)).toBeNull();
		expect(parseDate("soon", today)).toBeNull();
		expect(parseDate("42", today)).toBeNull();
	});
});

describe("clampDay", () => {
	test("keeps the day inside min and max", () => {
		expect(isoDay(clampDay(new Date(2026, 0, 1), new Date(2026, 5, 1)))).toBe("2026-06-01");
		expect(isoDay(clampDay(new Date(2027, 0, 1), undefined, new Date(2026, 5, 1, 12)))).toBe("2026-06-01");
	});
});

import { describe as group, expect, test } from "bun:test";
import type { ScheduleRule } from "../contract/plan.ts";
import { applyTemplate, cycleAt, cycleName, cyclesFrom, describe, preview, toTemplate } from "./schedule.ts";

const rule = (r: Partial<ScheduleRule>): ScheduleRule => ({ cadence: "weekly", every: 1, weekday: 1, monthDay: null, nth: null, anchorOn: "2026-11-30", ...r });

group("weekly", () => {
	test("every week from Monday", () => {
		expect(cycleAt(rule({}), "2026-12-06")).toEqual({ startsOn: "2026-11-30", endsOn: "2026-12-06" });
		expect(cycleAt(rule({}), "2026-12-07")).toEqual({ startsOn: "2026-12-07", endsOn: "2026-12-13" });
	});

	test("every 2 weeks counts from the anchor, before and after it", () => {
		const r = rule({ every: 2 });
		expect(cycleAt(r, "2026-12-06")).toEqual({ startsOn: "2026-11-30", endsOn: "2026-12-13" });
		expect(cycleAt(r, "2026-12-14")).toEqual({ startsOn: "2026-12-14", endsOn: "2026-12-27" });
		expect(cycleAt(r, "2026-11-29")).toEqual({ startsOn: "2026-11-16", endsOn: "2026-11-29" });
	});

	test("every 2 weeks across a year boundary", () => {
		const spans = cyclesFrom(rule({ every: 2 }), "2026-12-20", 3);
		expect(spans.map((s) => s.startsOn)).toEqual(["2026-12-14", "2026-12-28", "2027-01-11"]);
		expect(spans[1]!.endsOn).toBe("2027-01-10");
	});

	test("an anchor on another weekday moves to the next start day", () => {
		expect(cycleAt(rule({ weekday: 4, anchorOn: "2026-12-01" }), "2026-12-03")).toEqual({ startsOn: "2026-12-03", endsOn: "2026-12-09" });
	});
});

group("monthly on a date", () => {
	test("on the 1st", () => {
		expect(cycleAt(rule({ cadence: "monthly_date", monthDay: 1 }), "2026-12-06")).toEqual({ startsOn: "2026-12-01", endsOn: "2026-12-31" });
	});

	test("the 31st clamps to short months, and the 29th in February", () => {
		const r = rule({ cadence: "monthly_date", monthDay: 31, anchorOn: "2027-01-31" });
		const spans = cyclesFrom(r, "2027-01-31", 4);
		expect(spans.map((s) => s.startsOn)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
		expect(spans[0]!.endsOn).toBe("2027-02-27");
		const leap = rule({ cadence: "monthly_date", monthDay: 29, anchorOn: "2028-01-29" });
		expect(cycleAt(leap, "2028-03-01")).toEqual({ startsOn: "2028-02-29", endsOn: "2028-03-28" });
		expect(cycleAt(rule({ cadence: "monthly_date", monthDay: 30, anchorOn: "2027-01-30" }), "2027-02-28")).toEqual({ startsOn: "2027-02-28", endsOn: "2027-03-29" });
	});

	test("a day before this month's start is in last month's cycle", () => {
		expect(cycleAt(rule({ cadence: "monthly_date", monthDay: 15 }), "2026-12-06")).toEqual({ startsOn: "2026-11-15", endsOn: "2026-12-14" });
	});

	test("every 2 months counts from the anchor's month across a year boundary", () => {
		const r = rule({ cadence: "monthly_date", monthDay: 1, every: 2, anchorOn: "2026-11-01" });
		expect(cyclesFrom(r, "2026-12-06", 3).map((s) => s.startsOn)).toEqual(["2026-11-01", "2027-01-01", "2027-03-01"]);
	});
});

group("monthly on a weekday", () => {
	test("the first Thursday", () => {
		const r = rule({ cadence: "monthly_weekday", weekday: 4, nth: 1, anchorOn: "2026-12-03" });
		expect(cycleAt(r, "2026-12-06")).toEqual({ startsOn: "2026-12-03", endsOn: "2027-01-06" });
		expect(cycleAt(r, "2026-12-02")).toEqual({ startsOn: "2026-11-05", endsOn: "2026-12-02" });
	});

	test("the last Friday", () => {
		const r = rule({ cadence: "monthly_weekday", weekday: 5, nth: -1, anchorOn: "2026-11-27" });
		expect(cyclesFrom(r, "2026-12-06", 3).map((s) => s.startsOn)).toEqual(["2026-11-27", "2026-12-25", "2027-01-29"]);
	});

	test("the third Monday, every 3 months", () => {
		const r = rule({ cadence: "monthly_weekday", weekday: 1, nth: 3, every: 3, anchorOn: "2026-10-19" });
		expect(cyclesFrom(r, "2026-12-06", 2).map((s) => s.startsOn)).toEqual(["2026-10-19", "2027-01-18"]);
	});
});

test("describe", () => {
	expect(describe(rule({ every: 2 }))).toBe("Every 2 weeks, starting Monday");
	expect(describe(rule({}))).toBe("Every week, starting Monday");
	expect(describe(rule({ cadence: "monthly_date", monthDay: 1 }))).toBe("Monthly on the 1st");
	expect(describe(rule({ cadence: "monthly_date", monthDay: 22, every: 2 }))).toBe("Every 2 months on the 22nd");
	expect(describe(rule({ cadence: "monthly_weekday", weekday: 4, nth: 1 }))).toBe("Monthly on the first Thursday");
	expect(describe(rule({ cadence: "monthly_weekday", weekday: 5, nth: -1 }))).toBe("Monthly on the last Friday");
});

test("names and preview", () => {
	expect(cycleName("dates", 3, { startsOn: "2026-11-30", endsOn: "2026-12-13" })).toBe("Nov 30 – Dec 13");
	expect(preview(rule({ every: 2 }), "number", 24, "2026-12-06").map((c) => c.name)).toEqual(["Cycle 24", "Cycle 25", "Cycle 26"]);
});

test("a template becomes dates, clamped to the cycle, and back", () => {
	const span = { startsOn: "2026-11-30", endsOn: "2026-12-13" };
	const phases = applyTemplate(
		[
			{ kind: "phase", name: "Build", fromDay: 1, toDay: 9 },
			{ kind: "phase", name: "Release", fromDay: 12, toDay: 20 },
			{ kind: "point", name: "Demo", fromDay: 11, at: "15:00" },
		],
		span,
	);
	expect(phases).toEqual([
		{ id: "p1", kind: "phase", name: "Build", from: "2026-11-30", to: "2026-12-08" },
		{ id: "p2", kind: "phase", name: "Release", from: "2026-12-11", to: "2026-12-13" },
		{ id: "p3", kind: "point", name: "Demo", from: "2026-12-10", at: "15:00" },
	]);
	expect(toTemplate(phases, span)).toEqual([
		{ kind: "phase", name: "Build", fromDay: 1, toDay: 9 },
		{ kind: "phase", name: "Release", fromDay: 12, toDay: 14 },
		{ kind: "point", name: "Demo", fromDay: 11, at: "15:00" },
	]);
});

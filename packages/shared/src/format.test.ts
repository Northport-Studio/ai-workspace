import { describe, expect, test } from "bun:test";
import { timeAgo } from "./format.ts";

const now = Date.parse("2026-03-10T12:00:00Z");
const before = (ms: number) => now - ms;
const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

describe("timeAgo", () => {
	test("short units, rounded down, with a recent word", () => {
		expect(timeAgo(before(30 * S), { now })).toBe("just now");
		expect(timeAgo(before(119 * S), { now })).toBe("1m ago");
		expect(timeAgo(before(5 * H), { now })).toBe("5h ago");
		expect(timeAgo(before(3 * D), { now })).toBe("3d ago");
		expect(timeAgo(new Date(before(2 * M)).toISOString(), { now })).toBe("2m ago");
	});

	test("unit sets and suffix", () => {
		expect(timeAgo(before(5 * M), { now, units: "spaced" })).toBe("5 min ago");
		expect(timeAgo(before(5 * H), { now, units: "chip", suffix: "" })).toBe("5 h");
		expect(timeAgo(before(5 * M), { now, suffix: " old" })).toBe("5m old");
		expect(timeAgo(before(3 * D), { now, units: "days" })).toBe("3 days ago");
		expect(timeAgo(before(D), { now, units: "days" })).toBe("yesterday");
	});

	test("rounding cascades through the units", () => {
		expect(timeAgo(before(90 * S), { now, round: Math.round })).toBe("2m ago");
		expect(timeAgo(before(90 * S), { now })).toBe("1m ago");
	});

	test("seconds when there is no recent word", () => {
		expect(timeAgo(before(5 * S), { now, units: "spaced", recent: null })).toBe("5 s ago");
	});

	test("a date past dateFrom days", () => {
		const at = before(20 * D);
		expect(timeAgo(at, { now, dateFrom: 14 })).toBe(new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }));
		expect(timeAgo(at, { now, dateFrom: 30 })).toBe("20d ago");
	});

	test("nothing for a missing or unreadable time; never negative", () => {
		expect(timeAgo(null)).toBe("");
		expect(timeAgo("not a date")).toBe("");
		expect(timeAgo(now + H, { now })).toBe("just now");
	});
});

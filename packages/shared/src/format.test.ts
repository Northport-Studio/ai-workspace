import { describe, expect, test } from "bun:test";
import { formatBytes, formatDuration, plural, timeAgo } from "./format.ts";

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

describe("plural", () => {
	test("the count with its word", () => {
		expect(plural(1, "step")).toBe("1 step");
		expect(plural(0, "run")).toBe("0 runs");
		expect(plural(1204, "row")).toBe("1,204 rows");
		expect(plural(2, "entry", "entries")).toBe("2 entries");
	});
});

describe("formatBytes", () => {
	test("binary steps, one decimal under ten", () => {
		expect(formatBytes(812)).toBe("812 B");
		expect(formatBytes(1536)).toBe("1.5 KB");
		expect(formatBytes(3.4 * 1024 * 1024)).toBe("3.4 MB");
		expect(formatBytes(37 * 1024 * 1024)).toBe("37 MB");
		expect(formatBytes(2 * 1024 ** 3)).toBe("2 GB");
	});

	test("the empty text for nothing to show", () => {
		expect(formatBytes(null)).toBe("");
		expect(formatBytes(-1, "None")).toBe("None");
		expect(formatBytes(Number.NaN, "–")).toBe("–");
	});
});

describe("formatDuration", () => {
	test("short units, the two largest", () => {
		expect(formatDuration(38_000)).toBe("38s");
		expect(formatDuration(252_000)).toBe("4m 12s");
		expect(formatDuration(3_900_000)).toBe("1h 5m");
		expect(formatDuration(null)).toBe("—");
	});

	test("spaced units count whole minutes", () => {
		expect(formatDuration(20_000, { units: "spaced" })).toBe("Under a minute");
		expect(formatDuration(90 * 60_000, { units: "spaced" })).toBe("1 h 30 min");
		expect(formatDuration((51 * 60 + 5) * 60_000, { units: "spaced" })).toBe("2 d 3 h");
		expect(formatDuration(undefined, { empty: "Ongoing" })).toBe("Ongoing");
	});

	test("from seconds or milliseconds, spaced", () => {
		const s = { units: "spaced", from: "s" } as const;
		expect(formatDuration(1000, s)).toBe("1 s");
		expect(formatDuration(130_000, s)).toBe("2 min 10 s");
		expect(formatDuration(3_600_000, s)).toBe("1 h");
		expect(formatDuration(3_900_000, s)).toBe("1 h 5 min");
		const ms = { units: "spaced", from: "ms" } as const;
		expect(formatDuration(212, ms)).toBe("212 ms");
		expect(formatDuration(1104, ms)).toBe("1.1 s");
		expect(formatDuration(42_400, ms)).toBe("42 s");
		expect(formatDuration(252_000, ms)).toBe("4 min 12 s");
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { estimateOf, FIRST, follow, GAP, indexAt, roomOf, SMALL, spanOf, windowOf } from "./feed-window.ts";

const ids = (count: number) => Array.from({ length: count }, (_, i) => `m${i}`);

describe("the window of a long chat", () => {
	test("a short chat is drawn whole; a long one opens on its newest messages", () => {
		expect(spanOf(ids(SMALL), { from: "m40", to: "m50" })).toEqual({ start: 0, end: SMALL });
		expect(spanOf(ids(2000), null)).toEqual({ start: 2000 - FIRST, end: 2000 });
	});

	test("kept by ids: older messages put in above and new ones added below do not move it, and an open end takes the new ones", () => {
		const window = windowOf(ids(500), 100, 150);
		expect(window).toEqual({ from: "m100", to: "m149" });
		const withOlder = [...Array.from({ length: 200 }, (_, i) => `old${i}`), ...ids(500)];
		expect(spanOf(withOlder, window)).toEqual({ start: 300, end: 350 });
		expect(spanOf([...ids(500), "new"], window)).toEqual({ start: 100, end: 150 });
		const atEnd = windowOf(ids(500), 480, 500);
		expect(atEnd.to).toBeNull();
		expect(spanOf([...ids(500), "new"], atEnd)).toEqual({ start: 480, end: 501 });
		// Its messages gone (the chat was cleared and refilled): the newest again.
		expect(spanOf(ids(300), { from: "x", to: null })).toEqual({ start: 300 - FIRST, end: 300 });
	});

	test("the room for messages not drawn: measured heights, the average for the rest, a gap between each, none for one drawn as nothing", () => {
		const heights = new Map([
			["m0", 100],
			["m1", 0],
			["m2", 50],
		]);
		expect(estimateOf(heights)).toBe(75);
		expect(estimateOf(new Map())).toBeGreaterThan(0);
		expect(roomOf(["m0", "m1", "m2"], heights, 75)).toBe(100 + GAP + 50);
		expect(roomOf(["m0", "m3"], heights, 75)).toBe(100 + GAP + 75);
		expect(roomOf([], heights, 75)).toBe(0);
		// 10px into m2 (m0 and its gap are 111, m1 takes nothing).
		expect(indexAt(["m0", "m1", "m2", "m3"], 0, 121, heights, 75)).toBe(2);
		expect(indexAt(["m0", "m1", "m2", "m3"], 0, 99_999, heights, 75)).toBe(3);
	});

	test("moves only when what is in view comes near an end of what is drawn, or far from it", () => {
		const span = { start: 100, end: 140 };
		// Well inside: nothing new.
		expect(follow(2000, span, 112, 128, 10)).toBeNull();
		// Near the top: more above, the end stays.
		expect(follow(2000, span, 103, 120, 10)).toEqual({ start: 93, end: 140 });
		// Far above what is in view: the top is let go.
		expect(follow(2000, span, 128, 130, 10)).toEqual({ start: 118, end: 140 });
		// Jumped far away: drawn around it.
		expect(follow(2000, span, 900, 905, 10)).toEqual({ start: 890, end: 916 });
		// Never past either end.
		expect(follow(2000, { start: 0, end: 30 }, 0, 5, 10)).toEqual({ start: 0, end: 16 });
		expect(follow(2000, { start: 1950, end: 2000 }, 1995, 1999, 10)).toEqual({ start: 1985, end: 2000 });
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { RAIL_HOVER_CLOSE_MS, RAIL_HOVER_OPEN_MS, RailHover } from "./rail-hover.svelte.ts";

/* F38: the rail's hover card shows after a rest, stays while the pointer is on it, goes a moment after it leaves. */

function hover() {
	const timers: { fn: () => void; ms: number }[] = [];
	const opened: string[] = [];
	const h = new RailHover({
		cards: ["items"],
		onopen: (id) => opened.push(id),
		setTimer: (fn, ms) => timers.push({ fn, ms }) - 1,
		clearTimer: (t) => void (timers[t as number] = { fn: () => {}, ms: -1 }),
	});
	const run = () => timers.splice(0).forEach((t) => t.fn());
	return { h, timers, opened, run };
}

describe("rail hover card", () => {
	test("shows after a rest on the button, reading its card first", () => {
		const { h, timers, opened, run } = hover();
		h.enter("items", 120);
		expect(h.shown).toBeNull();
		expect(timers[0]?.ms).toBe(RAIL_HOVER_OPEN_MS);
		run();
		expect(h.shown).toEqual({ id: "items", top: 120 });
		expect(opened).toEqual(["items"]);
	});

	test("an app without a card shows nothing; passing over the button and away shows nothing", () => {
		const { h, run } = hover();
		h.enter("chat", 40);
		run();
		expect(h.shown).toBeNull();
		h.enter("items", 120);
		h.leave();
		run();
		expect(h.shown).toBeNull();
	});

	test("the pointer moving onto the card keeps it; leaving both hides it a moment later; a click at once", () => {
		const { h, timers, run } = hover();
		h.enter("items", 120);
		run();
		h.leave();
		expect(timers.at(-1)?.ms).toBe(RAIL_HOVER_CLOSE_MS);
		h.keep();
		run();
		expect(h.shown?.id).toBe("items");
		h.leave();
		run();
		expect(h.shown).toBeNull();
		h.enter("items", 120);
		run();
		h.close();
		expect(h.shown).toBeNull();
	});
});

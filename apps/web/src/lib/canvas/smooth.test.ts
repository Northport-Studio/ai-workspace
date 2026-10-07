// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { Smoother as SmootherType, SmoothOptions } from "./smooth.svelte.ts";

let Smoother: typeof SmootherType;
beforeAll(async () => {
	({ Smoother } = await import("./smooth.svelte.ts"));
});

/** A smoother on a hand-driven clock: `tick(ms)` runs the one pending frame `ms` later. */
function driven(options: SmoothOptions = {}) {
	let now = 0;
	let pending: ((now: number) => void) | null = null;
	let scheduled = 0;
	const smoother = new Smoother({
		now: () => now,
		frame: (step) => {
			pending = step;
			scheduled++;
		},
		reduced: () => false,
		...options,
	});
	return {
		smoother,
		get scheduled() {
			return scheduled;
		},
		tick(ms = 16) {
			now += ms;
			const step = pending;
			pending = null;
			step?.(now);
			return step !== null;
		},
	};
}

describe("Smoother", () => {
	test("a key seen for the first time is shown at its target at once", () => {
		const { smoother } = driven();
		expect(smoother.value("a", { x: 100, y: 40 })).toEqual({ x: 100, y: 40 });
		expect(smoother.running).toBe(false);
	});

	test("a new target is approached over several frames and ends exactly on it", () => {
		const clock = driven();
		const { smoother } = clock;
		smoother.value("a", { x: 0, y: 0 });
		expect(smoother.value("a", { x: 100, y: 0 })).toEqual({ x: 0, y: 0 });
		clock.tick(16);
		const first = smoother.value("a", { x: 100, y: 0 })!;
		expect(first.x).toBeGreaterThan(0);
		expect(first.x).toBeLessThan(50);
		let frames = 0;
		while (clock.tick(16)) frames++;
		expect(frames).toBeGreaterThan(5);
		expect(smoother.value("a", { x: 100, y: 0 })).toEqual({ x: 100, y: 0 });
	});

	test("the easing does not depend on the frame rate", () => {
		const fast = driven();
		const slow = driven();
		for (const c of [fast, slow]) {
			c.smoother.value("a", { x: 0, y: 0 });
			c.smoother.value("a", { x: 1000, y: 0 });
		}
		for (let i = 0; i < 6; i++) fast.tick(8);
		for (let i = 0; i < 3; i++) slow.tick(16);
		expect(fast.smoother.value("a", { x: 1000, y: 0 })!.x).toBeCloseTo(slow.smoother.value("a", { x: 1000, y: 0 })!.x, 6);
	});

	test("a very large jump, or a key coming back after null, is not animated", () => {
		const { smoother } = driven();
		smoother.value("a", { x: 0, y: 0 });
		expect(smoother.value("a", { x: 5000, y: 0 })).toEqual({ x: 5000, y: 0 });
		expect(smoother.value("a", null)).toBeNull();
		expect(smoother.value("a", { x: 10, y: 10 })).toEqual({ x: 10, y: 10 });
		smoother.value("b", { x: 0, y: 0 });
		smoother.retain(["a"]);
		expect(smoother.value("b", { x: 300, y: 0 })).toEqual({ x: 300, y: 0 });
	});

	test("the loop stops once everything has settled and does no work while idle", () => {
		const clock = driven();
		const { smoother } = clock;
		smoother.value("a", { x: 0, y: 0 });
		smoother.value("a", { x: 40, y: 0 });
		while (clock.tick(16));
		expect(smoother.running).toBe(false);
		const scheduled = clock.scheduled;
		smoother.value("a", { x: 40, y: 0 });
		expect(clock.tick(16)).toBe(false);
		expect(clock.scheduled).toBe(scheduled);
	});

	test("with reduced motion every value is put on its target at once", () => {
		const { smoother } = driven({ reduced: () => true });
		smoother.value("a", { x: 0, y: 0 });
		expect(smoother.value("a", { x: 80, y: 20 })).toEqual({ x: 80, y: 20 });
		expect(smoother.running).toBe(false);
	});
});

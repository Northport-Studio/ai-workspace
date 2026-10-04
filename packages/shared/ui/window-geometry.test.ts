import { describe, expect, test } from "bun:test";
import { centered, clampRect, moveRect, resizeRect } from "./window-geometry.ts";

describe("window geometry", () => {
	test("a window opens centred at its default size", () => {
		expect(centered(600, 400, 1440, 900)).toEqual({ x: 420, y: 250, w: 600, h: 400 });
	});

	test("a window larger than the screen shrinks to fit", () => {
		expect(centered(2000, 2000, 800, 600)).toEqual({ x: 24, y: 24, w: 752, h: 552 });
	});

	test("at most half of a window leaves the screen", () => {
		const r = { x: 0, y: 0, w: 400, h: 200 };
		expect(moveRect(r, -1000, 0, 1440, 900).x).toBe(-200);
		expect(moveRect(r, 5000, 0, 1440, 900).x).toBe(1240);
		expect(moveRect(r, 0, 5000, 1440, 900).y).toBe(800);
	});

	test("the header never goes above the screen", () => {
		expect(clampRect({ x: 10, y: -50, w: 400, h: 200 }, 1440, 900).y).toBe(0);
	});

	test("resizing stops at the minimum size and keeps the opposite edge", () => {
		const r = resizeRect({ x: 100, y: 100, w: 400, h: 300 }, "nw", 500, 500, { w: 320, h: 200 }, 1440, 900);
		expect(r).toEqual({ x: 180, y: 200, w: 320, h: 200 });
	});
});

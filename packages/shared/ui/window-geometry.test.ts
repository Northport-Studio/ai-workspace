import { describe, expect, test } from "bun:test";
import { centered, centeredIn, clampRect, moveRect, resizeRect } from "./window-geometry.ts";

describe("window geometry", () => {
	test("a window opens centred at its default size", () => {
		expect(centered(600, 400, 1440, 900)).toEqual({ x: 420, y: 250, w: 600, h: 400 });
	});

	test("a window larger than the screen shrinks to fit", () => {
		expect(centered(2000, 2000, 800, 600)).toEqual({ x: 24, y: 24, w: 752, h: 552 });
	});

	test("a window opened over a part of the page stays centred in the viewport as far as it can and inset from that part's edges", () => {
		// A canvas right of a 264px sidebar and under a 194px head: centred sideways, pushed down and shrunk to fit.
		expect(centeredIn(1100, 780, 1920, 1080, { x: 264, y: 194, w: 1656, h: 806 })).toEqual({ x: 410, y: 218, w: 1100, h: 758 });
		// Room enough: just centred.
		expect(centeredIn(600, 400, 1440, 900, { x: 0, y: 100, w: 1440, h: 800 })).toEqual({ x: 420, y: 250, w: 600, h: 400 });
		// A narrow area: kept inside it rather than centred on the page.
		expect(centeredIn(800, 400, 1440, 900, { x: 900, y: 0, w: 540, h: 900 })).toEqual({ x: 924, y: 250, w: 492, h: 400 });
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

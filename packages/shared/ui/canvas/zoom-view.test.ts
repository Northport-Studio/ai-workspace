import { describe, expect, test } from "bun:test";
import { clampView, fittedSize, fittedView, isFitted, minScale, movable, zoomAt } from "./zoom-view.ts";

// A frame of 800 by 500.
const tall = { w: 800, h: 500, pw: 1440, ph: 4000 };
const wide = { w: 800, h: 500, pw: 4000, ph: 1000 };

describe("zoom view", () => {
	test("a tall picture opens fitted to the frame's width, centred, and moves up and down", () => {
		expect(fittedSize(tall)).toEqual({ w: 800, h: (4000 * 800) / 1440 });
		const view = fittedView(tall);
		expect(view.scale).toBe(1);
		expect(view.x).toBe(0);
		expect(view.y).toBeCloseTo((500 - (4000 * 800) / 1440) / 2);
		expect(movable(view, tall)).toEqual({ x: false, y: true });
	});

	test("a wide picture opens fitted to the frame's height, centred, and moves sideways", () => {
		expect(fittedSize(wide)).toEqual({ w: 2000, h: 500 });
		expect(fittedView(wide)).toEqual({ scale: 1, x: -600, y: 0 });
		expect(movable(fittedView(wide), wide)).toEqual({ x: true, y: false });
	});

	test("the picture is never moved off its frame", () => {
		expect(clampView({ scale: 1, x: 300, y: 40 }, wide)).toEqual({ scale: 1, x: 0, y: 0 });
		expect(clampView({ scale: 1, x: -5000, y: 0 }, wide)).toEqual({ scale: 1, x: -1200, y: 0 });
	});

	test("zooming out stops at the whole picture, which is then centred", () => {
		expect(minScale(wide)).toBeCloseTo(0.4);
		const out = zoomAt(fittedView(wide), 0.1, 400, 250, wide);
		expect(out.scale).toBeCloseTo(0.4);
		expect(out.x).toBeCloseTo(0);
		expect(out.y).toBeCloseTo(150);
		expect(movable(out, wide)).toEqual({ x: false, y: false });
	});

	test("zooming keeps the point under the pointer still", () => {
		const view = zoomAt(fittedView(wide), 2, 400, 250, wide);
		expect(view).toEqual({ scale: 2, x: -1600, y: -250 });
		expect(isFitted(view, wide)).toBe(false);
		expect(isFitted(fittedView(wide), wide)).toBe(true);
	});

	test("before the picture's size is known it fills the frame", () => {
		const box = { w: 800, h: 500, pw: 0, ph: 0 };
		expect(fittedView(box)).toEqual({ scale: 1, x: 0, y: 0 });
	});
});

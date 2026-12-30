// @ts-expect-error bun:test types are not in the web tsconfig
import { describe, expect, test } from "bun:test";
import { aspectRatio, clampRect, dragCrop, editOf, fitAspect, FULL, MIN_SIDE, nextTurn, rotatedCanvas, straightenScale, turnedSize } from "./crop.ts";

const frame = { width: 400, height: 300 };

describe("crop maths", () => {
	test("aspects", () => {
		expect(aspectRatio("free", frame)).toBeNull();
		expect(aspectRatio("16:9", frame)).toBeCloseTo(16 / 9);
		expect(aspectRatio("original", frame)).toBeCloseTo(4 / 3);
	});
	test("quarter turns", () => {
		expect(turnedSize(400, 300, 90)).toEqual({ width: 300, height: 400 });
		expect(turnedSize(400, 300, 180)).toEqual({ width: 400, height: 300 });
		expect(nextTurn(270)).toBe(0);
	});
	test("straighten keeps an upright rectangle inside the turned picture", () => {
		expect(straightenScale(400, 300, 0)).toBe(1);
		const s = straightenScale(400, 300, 10);
		expect(s).toBeLessThan(1);
		const canvas = rotatedCanvas(400 * s, 300 * s, 10);
		// Scaled down and turned by 10°, the picture needs no more room than the original had.
		expect(canvas.width).toBeLessThanOrEqual(400 + 1e-6);
		expect(canvas.height).toBeLessThanOrEqual(300 + 1e-6);
		expect(straightenScale(100, 100, 45)).toBeCloseTo(Math.SQRT1_2);
	});
	test("fit an aspect, centred", () => {
		const r = fitAspect(FULL, 1, frame);
		expect(r.w * frame.width).toBeCloseTo(r.h * frame.height);
		expect(r.h).toBeCloseTo(1);
		expect(r.x).toBeCloseTo(0.125);
		expect(fitAspect(FULL, null, frame)).toEqual(FULL);
	});
	test("drag a corner, keep the ratio, stay inside", () => {
		const r = dragCrop(FULL, "se", -0.5, -0.2, null, frame);
		expect(r).toEqual({ x: 0, y: 0, w: 0.5, h: 0.8 });
		const sq = dragCrop({ x: 0, y: 0, w: 0.5, h: 0.5 }, "se", 0.1, 0, 1, frame);
		expect(sq.w * frame.width).toBeCloseTo(sq.h * frame.height);
		const nw = dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "nw", -1, -1, null, frame);
		expect(nw).toEqual({ x: 0, y: 0, w: 0.7, h: 0.7 });
		expect(dragCrop({ x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, "move", 1, 1, null, frame)).toEqual({ x: 0.8, y: 0.8, w: 0.2, h: 0.2 });
		expect(clampRect({ x: -1, y: 0, w: 0, h: 2 })).toEqual({ x: 0, y: 0, w: MIN_SIDE, h: 1 });
	});
	test("the edit to send", () => {
		expect(editOf({ crop: FULL, rotate: 0, straighten: 0 }, "copy")).toBeNull();
		expect(editOf({ crop: FULL, rotate: 90, straighten: 0 }, "copy")).toEqual({ crop: null, rotate: 90, straighten: 0, save_as: "copy" });
		expect(editOf({ crop: { x: 0.123456, y: 0, w: 0.5, h: 1 }, rotate: 0, straighten: 2.34 }, "replace")).toEqual({ crop: { x: 0.1235, y: 0, w: 0.5, h: 1 }, rotate: 0, straighten: 2.3, save_as: "replace" });
	});
});

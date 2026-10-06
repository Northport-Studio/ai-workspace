// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { distanceToRect, intersects, nearestRect } from "./geometry.ts";

const box = { x: 0, y: 0, w: 100, h: 50 };

describe("intersects", () => {
	test("overlapping boxes do, boxes that only touch or lie apart do not", () => {
		expect(intersects(box, { x: 90, y: 40, w: 20, h: 20 })).toBe(true);
		expect(intersects(box, { x: 10, y: 10, w: 5, h: 5 })).toBe(true);
		expect(intersects(box, { x: 100, y: 0, w: 10, h: 10 })).toBe(false);
		expect(intersects(box, { x: 0, y: -20, w: 10, h: 20 })).toBe(false);
		expect(intersects(box, { x: 500, y: 500, w: 10, h: 10 })).toBe(false);
	});
});

describe("distanceToRect", () => {
	test("0 inside and on the edge", () => {
		expect(distanceToRect({ x: 50, y: 25 }, box)).toBe(0);
		expect(distanceToRect({ x: 100, y: 50 }, box)).toBe(0);
	});

	test("straight out from a side, and diagonally from a corner", () => {
		expect(distanceToRect({ x: 130, y: 25 }, box)).toBe(30);
		expect(distanceToRect({ x: 50, y: -10 }, box)).toBe(10);
		expect(distanceToRect({ x: -3, y: -4 }, box)).toBe(5);
		expect(distanceToRect({ x: 103, y: 54 }, box)).toBe(5);
	});
});

describe("nearestRect", () => {
	test("the box nearest the point, by its nearest edge rather than its centre", () => {
		const big = { x: 100, y: 0, w: 1000, h: 1000 };
		const small = { x: -150, y: 0, w: 10, h: 10 };
		expect(nearestRect({ x: 0, y: 0 }, [small, big])).toBe(1);
	});

	test("the first of equally near ones; -1 for none", () => {
		expect(nearestRect({ x: 0, y: 0 }, [{ x: 10, y: 0, w: 5, h: 5 }, { x: -15, y: 0, w: 5, h: 5 }])).toBe(0);
		expect(nearestRect({ x: 0, y: 0 }, [])).toBe(-1);
	});
});

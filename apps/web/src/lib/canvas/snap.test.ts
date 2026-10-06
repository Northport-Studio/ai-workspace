// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { bounds, snapMove, snapResize } from "./snap.ts";

describe("snapping a moved block", () => {
	const other = { x: 100, y: 100, w: 200, h: 100 };

	test("a left edge within reach of another's left edge snaps onto it, and a guide spans both", () => {
		const { dx, dy, guides } = snapMove({ x: 104, y: 300, w: 120, h: 60 }, [other], 6);
		expect(dx).toBe(-4);
		expect(dy).toBe(0);
		expect(guides).toEqual([{ axis: "x", at: 100, from: 100, to: 360 }]);
	});

	test("centres line up with centres, and the nearest line wins", () => {
		// The centre (x 200) is 3 away from the other's centre; the right edge is 5 away from nothing in reach.
		const { dx, guides } = snapMove({ x: 153, y: 300, w: 100, h: 40 }, [other], 6);
		expect(dx).toBe(-3);
		expect(guides.map((g) => g.at)).toEqual([200]);
	});

	test("a bottom edge snaps to another's top edge on the y axis", () => {
		const { dx, dy, guides } = snapMove({ x: 500, y: 38, w: 100, h: 60 }, [other], 6);
		expect(dx).toBe(0);
		expect(dy).toBe(2);
		expect(guides).toEqual([{ axis: "y", at: 100, from: 100, to: 600 }]);
	});

	test("out of reach nothing moves and nothing is drawn", () => {
		expect(snapMove({ x: 120, y: 300, w: 50, h: 50 }, [other], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
	});

	test("with a grid, an axis no block snapped goes to the grid", () => {
		const { dx, dy } = snapMove({ x: 527, y: 313, w: 100, h: 60 }, [other], 6, 20);
		expect(dx).toBe(-7);
		expect(dy).toBe(7);
		// A block line still wins over the grid.
		expect(snapMove({ x: 103, y: 313, w: 100, h: 60 }, [other], 6, 20).dx).toBe(-3);
	});
});

describe("snapping a resized block", () => {
	const other = { x: 400, y: 0, w: 100, h: 100 };

	test("only the side being pulled snaps; the opposite side stays", () => {
		const { rect, guides } = snapResize({ x: 100, y: 200, w: 296, h: 80 }, "e", [other], 6);
		expect(rect).toEqual({ x: 100, y: 200, w: 300, h: 80 });
		expect(guides).toEqual([{ axis: "x", at: 400, from: 0, to: 280 }]);
	});

	test("a west handle moves x and keeps the right edge", () => {
		const { rect } = snapResize({ x: 497, y: 200, w: 103, h: 80 }, "sw", [other], 6);
		expect(rect.x).toBe(500);
		expect(rect.x + rect.w).toBe(600);
	});

	test("never below the minimum size", () => {
		const { rect } = snapResize({ x: 395, y: 200, w: 9, h: 80 }, "e", [{ x: 399, y: 0, w: 1, h: 1 }], 6, undefined, { w: 8, h: 8 });
		expect(rect.w).toBeGreaterThanOrEqual(8);
	});
});

test("the box around several boxes", () => {
	expect(bounds([{ x: 10, y: 20, w: 10, h: 10 }, { x: 40, y: 0, w: 5, h: 5 }])).toEqual({ x: 10, y: 0, w: 35, h: 30 });
	expect(bounds([])).toBeNull();
});

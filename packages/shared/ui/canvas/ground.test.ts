import { describe, expect, test } from "bun:test";
import { arrowHead, connectorPath, facing, minimapLayout, minimapPan, viewBox } from "./ground.ts";

const a = { x: 0, y: 0, w: 100, h: 50 };

describe("canvas ground geometry", () => {
	test("a connector leaves the side that faces the other block and enters the side facing back", () => {
		const right = { x: 300, y: 0, w: 100, h: 50 };
		expect(facing(a, right)).toBe("right");
		const path = connectorPath(a, right);
		expect(path.d).toBe("M100 25 C200 25 200 25 300 25");
		expect(path.end).toEqual({ x: 300, y: 25, side: "left" });
		const below = { x: 0, y: 400, w: 100, h: 50 };
		expect(connectorPath(a, below).d).toBe("M50 50 C50 225 50 225 50 400");
		expect(connectorPath(below, a).end.side).toBe("bottom");
	});

	test("close blocks still bend: the handles are at least 24px", () => {
		expect(connectorPath(a, { x: 110, y: 0, w: 100, h: 50 }).d).toBe("M100 25 C124 25 86 25 110 25");
		expect(arrowHead({ x: 10, y: 10, side: "left" })).toBe("M10 10 L4 7 L4 13 Z");
	});

	test("the view box is the board's part on screen", () => {
		expect(viewBox({ x: -200, y: -100, zoom: 2 }, { w: 800, h: 600 })).toEqual({ x: 100, y: 50, w: 400, h: 300 });
	});

	test("the minimap keeps the aspect, holds blocks and view, and a press there centres the board", () => {
		const blocks = [a, { x: 900, y: 0, w: 100, h: 50 }];
		const layout = minimapLayout(blocks, { x: 0, y: 0, w: 500, h: 250 }, 140, 90);
		expect(layout.scale).toBeCloseTo(128 / 1000);
		expect(layout.blocks[0]!.x).toBeCloseTo(6);
		expect(layout.blocks[1]!.x + layout.blocks[1]!.w).toBeCloseTo(134);
		expect(layout.view!.w).toBeCloseTo(64);
		const pan = minimapPan(layout, { x: 70, y: 45 }, 1, { w: 800, h: 600 });
		// The minimap's middle is the board's middle (500, 125).
		expect(pan).toEqual({ x: -100, y: 175, zoom: 1 });
		expect(minimapLayout([], null, 140, 90).blocks).toEqual([]);
	});
});

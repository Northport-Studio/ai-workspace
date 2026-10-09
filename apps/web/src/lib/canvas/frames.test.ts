// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Block } from "@yard/shared/canvas";
import { FRAME_PAD, frameAt, frameFixes, growToHold, layoutFrames } from "./frames.ts";

const note = (id: string, x: number, y: number, parent?: string): Block => ({ id, type: "note", x, y, w: 200, h: 100, title: id, createdAt: `2026-01-01T00:00:0${id.length}Z`, ...(parent ? { parent } : {}) }) as Block;
const frame = (id: string, x: number, y: number, w: number, h: number, parent?: string): Block => ({ id, type: "context", x, y, w, h, title: id, ...(parent ? { parent } : {}) }) as Block;
const heightOf = (block: Block) => block.h ?? 100;

describe("frames", () => {
	test("a member is drawn at its frame's place plus its own; a frame inside a frame too", () => {
		const blocks = [frame("f", 100, 100, 600, 400), note("a", 20, 30, "f"), frame("g", 250, 40, 300, 200, "f"), note("b", 16, 16, "g")];
		const layout = layoutFrames(blocks, heightOf);
		expect(layout.legacy.size).toBe(0);
		expect(layout.abs.get("a")).toEqual({ x: 120, y: 130, w: 200, h: 100 });
		expect(layout.abs.get("b")).toEqual({ x: 366, y: 156, w: 200, h: 100 });
		expect(frameFixes(blocks, layout)).toEqual([]);
	});

	test("an older group, whose members kept their canvas places, is drawn around them and written down on its first change", () => {
		const blocks = [frame("f", 100, 100, 300, 220), note("a", 900, 500, "f"), note("bb", 1150, 500, "f")];
		const layout = layoutFrames(blocks, heightOf);
		expect([...layout.legacy]).toEqual(["f"]);
		expect(layout.abs.get("a")).toEqual({ x: 100 + FRAME_PAD, y: 100 + FRAME_PAD, w: 200, h: 100 });
		expect(layout.abs.get("bb")).toEqual({ x: 100 + FRAME_PAD + 250, y: 100 + FRAME_PAD, w: 200, h: 100 });
		expect(layout.abs.get("f")).toEqual({ x: 100, y: 100, w: 450 + 2 * FRAME_PAD, h: 100 + 2 * FRAME_PAD });
		expect(frameFixes(blocks, layout)).toEqual([
			{ id: "f", patch: { w: 450 + 2 * FRAME_PAD, h: 100 + 2 * FRAME_PAD } },
			{ id: "a", patch: { x: FRAME_PAD, y: FRAME_PAD } },
			{ id: "bb", patch: { x: FRAME_PAD + 250, y: FRAME_PAD } },
		]);
	});

	test("a frame grows to hold a member past its edge, moving its corner when that is the top or the left", () => {
		expect(growToHold({ w: 400, h: 300 }, [{ x: 40, y: 40, w: 100, h: 100 }])).toBeNull();
		expect(growToHold({ w: 400, h: 300 }, [{ x: 350, y: 40, w: 100, h: 100 }])).toEqual({ dx: 0, dy: 0, w: 450 + FRAME_PAD, h: 300 });
		expect(growToHold({ w: 400, h: 300 }, [{ x: -30, y: 40, w: 100, h: 100 }])).toEqual({ dx: -30 - FRAME_PAD, dy: 0, w: 400 + 30 + FRAME_PAD, h: 300 });
	});

	test("a block's centre picks the innermost frame it lies in", () => {
		const frames = [
			{ id: "outer", box: { x: 0, y: 0, w: 1000, h: 1000 }, depth: 0 },
			{ id: "inner", box: { x: 100, y: 100, w: 300, h: 300 }, depth: 1 },
		];
		expect(frameAt({ x: 200, y: 200 }, frames)).toBe("inner");
		expect(frameAt({ x: 600, y: 600 }, frames)).toBe("outer");
		expect(frameAt({ x: 1200, y: 200 }, frames)).toBeNull();
	});
});

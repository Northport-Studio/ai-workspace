import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { addBlock, type Block, boundsOf, getBlock, GROUP_GAP, groupBlocks, groupLayout, moveIntoContext, placeInGroup, readBlocks, usageCounts } from "./index.ts";

const height = () => 100;

function member(id: string, x: number, y: number, createdAt: string, w = 200): Block {
	return { id, type: "note", title: id, x, y, w, createdAt, parent: "grp" } as Block;
}

describe("usage counts", () => {
	test("a block inside a linked group is used by that project, at any depth, and a project counts once", () => {
		const blocks = [
			{ id: "outer" },
			{ id: "inner", parent: "outer" },
			{ id: "note", parent: "inner" },
			{ id: "beside", parent: "outer" },
			{ id: "loose" },
		];
		const counts = usageCounts([{ links: ["outer"] }, { links: ["note", "inner"] }, { links: ["loose", "loose"] }], blocks);
		expect(counts.get("outer")).toBe(1);
		expect(counts.get("beside")).toBe(1);
		expect(counts.get("inner")).toBe(2);
		expect(counts.get("note")).toBe(2);
		expect(counts.get("loose")).toBe(1);
		// Without the blocks only direct links count, as before.
		expect(usageCounts([{ links: ["outer"] }]).get("note")).toBeUndefined();
	});

	test("a loop in a broken document does not hang the count", () => {
		const counts = usageCounts([{ links: ["a"] }], [
			{ id: "a", parent: "b" },
			{ id: "b", parent: "a" },
		]);
		expect(counts.get("a")).toBe(1);
		expect(counts.get("b")).toBe(1);
	});
});

describe("group layout", () => {
	test("members that sit well keep their positions", () => {
		const layout = groupLayout([member("a", 0, 0, "1"), member("b", 240, 0, "2"), member("c", 0, 140, "3")], height);
		expect(layout.get("a")).toEqual({ x: 0, y: 0, w: 200, h: 100 });
		expect(layout.get("b")).toEqual({ x: 240, y: 0, w: 200, h: 100 });
		expect(layout.get("c")).toEqual({ x: 0, y: 140, w: 200, h: 100 });
	});

	test("members without a position of their own (all at 0,0, as a runner copies them) are laid out in rows", () => {
		const members = ["a", "b", "c", "d"].map((id, i) => member(id, 0, 0, String(i)));
		const layout = groupLayout(members, height);
		expect(layout.get("a")).toMatchObject({ x: 0, y: 0 });
		// The rest go below the one that kept its place, in rows at least 640 wide.
		expect(layout.get("b")).toMatchObject({ x: 0, y: 100 + GROUP_GAP });
		expect(layout.get("c")).toMatchObject({ x: 200 + GROUP_GAP, y: 100 + GROUP_GAP });
		expect(layout.get("d")).toMatchObject({ x: 0, y: 2 * (100 + GROUP_GAP) });
		// Nothing overlaps.
		const rects = [...layout.values()];
		for (const a of rects) for (const b of rects) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
	});

	test("a member that kept a canvas position far from the others is brought back to them; a slight overlap is left alone", () => {
		const layout = groupLayout([member("a", 0, 0, "1"), member("b", 150, 40, "2"), member("far", 9000, 7000, "3")], height);
		expect(layout.get("b")).toMatchObject({ x: 150, y: 40 });
		const box = boundsOf([layout.get("a")!, layout.get("b")!])!;
		expect(layout.get("far")).toMatchObject({ x: box.x, y: box.y + box.h + GROUP_GAP });
	});

	test("blocks moved into a group go beside what it holds, keeping their arrangement, or where they were dropped", () => {
		const doc = new Y.Doc();
		const a = addBlock(doc, { type: "note", x: 100, y: 100, title: "A" });
		const b = addBlock(doc, { type: "note", x: 500, y: 100, title: "B" });
		const group = groupBlocks(doc, [a.id, b.id])!;
		// A new group keeps its members where they were: their arrangement is the group's.
		expect(getBlock(doc, a.id)).toMatchObject({ x: 100, y: 100, parent: group.id });
		const c = addBlock(doc, { type: "note", x: 4000, y: 3000, title: "C" });
		const d = addBlock(doc, { type: "note", x: 4000, y: 3200, title: "D" });
		moveIntoContext(doc, [c.id, d.id], group.id);
		placeInGroup(doc, [c.id, d.id], group.id, height);
		// Beside B (500 + 280 wide), top-aligned, and still one above the other.
		expect(getBlock(doc, c.id)).toMatchObject({ x: 780 + GROUP_GAP, y: 100 });
		expect(getBlock(doc, d.id)).toMatchObject({ x: 780 + GROUP_GAP, y: 300 });
		const e = addBlock(doc, { type: "note", x: 10, y: 10, title: "E" });
		moveIntoContext(doc, [e.id], group.id);
		placeInGroup(doc, [e.id], group.id, height, { x: 120, y: 400 });
		expect(getBlock(doc, e.id)).toMatchObject({ x: 120, y: 400 });
		expect(readBlocks(doc).filter((block) => block.parent === group.id).length).toBe(5);
	});
});

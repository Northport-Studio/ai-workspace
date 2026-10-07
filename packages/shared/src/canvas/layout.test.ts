import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { addBlock, arrange, arrangeTree, boxOf, connectBlocks, deleteBlocks, disconnect, edgesFor, groupBlocks, placeNew, readBlocks, readEdges, readSettings, setLayout, type Block, type CanvasLayout } from "./index.ts";

const overlapping = (blocks: Block[]) => {
	const top = blocks.filter((b) => !b.parent).map((b) => ({ id: b.id, ...boxOf(b) }));
	return top.flatMap((a, i) => top.slice(i + 1).filter((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).map((b) => `${a.id}~${b.id}`));
};

describe("placing new blocks by the canvas's layout", () => {
	for (const layout of ["free", "grid", "column", "radial", "tree"] as CanvasLayout[]) {
		test(`${layout}: twelve blocks added in a row, of mixed sizes, never overlap`, () => {
			const doc = new Y.Doc();
			for (let i = 0; i < 12; i++) {
				const w = [280, 480, 240][i % 3]!;
				const h = [120, 300, 90][i % 3]!;
				const spot = placeNew(readBlocks(doc), w, h, layout, { near: { x: 400, y: 300 } });
				addBlock(doc, { type: "note", title: `n${i}`, x: spot.x, y: spot.y, w, h });
			}
			expect(overlapping(readBlocks(doc))).toEqual([]);
		});
	}

	test("the layout is a setting of the canvas, free until set", () => {
		const doc = new Y.Doc();
		expect(readSettings(doc).layout).toBe("free");
		setLayout(doc, "grid");
		expect(readSettings(doc).layout).toBe("grid");
	});
});

describe("arranging what is there", () => {
	const scattered = () => {
		const doc = new Y.Doc();
		for (let i = 0; i < 7; i++) addBlock(doc, { type: "note", title: `n${i}`, x: (i * 137) % 500, y: (i * 89) % 300, w: 280, h: 100 + (i % 3) * 60 });
		return doc;
	};
	for (const layout of ["grid", "column", "radial"] as const) {
		test(`${layout} leaves nothing overlapping`, () => {
			const doc = scattered();
			const moves = arrange(readBlocks(doc), layout);
			expect(moves).toHaveLength(7);
			const placed = readBlocks(doc).map((b) => ({ ...b, ...moves.find((m) => m.id === b.id)! }));
			expect(overlapping(placed)).toEqual([]);
		});
	}

	test("tree from connectors: a column per level, roots are what nothing points at", () => {
		const doc = new Y.Doc();
		const [a, b, c, d] = ["a", "b", "c", "d"].map((title, i) => addBlock(doc, { type: "note", title, x: i * 50, y: i * 30, w: 200, h: 80 }));
		connectBlocks(doc, a!.id, b!.id);
		connectBlocks(doc, a!.id, c!.id);
		connectBlocks(doc, c!.id, d!.id);
		const { moves, links } = arrangeTree(readBlocks(doc), readEdges(doc));
		expect(links).toEqual([]);
		const at = new Map(moves.map((m) => [m.id, m]));
		expect(at.get(b!.id)!.x).toBe(at.get(c!.id)!.x);
		expect(at.get(d!.id)!.x).toBeGreaterThan(at.get(c!.id)!.x);
		expect(at.get(a!.id)!.x).toBeLessThan(at.get(b!.id)!.x);
	});

	test("tree from groups: each group's members are its children", () => {
		const doc = new Y.Doc();
		const notes = ["x", "y", "z"].map((title, i) => addBlock(doc, { type: "note", title, x: i * 300, y: 0, w: 200, h: 80 }));
		const group = groupBlocks(doc, [notes[0]!.id, notes[1]!.id], { title: "G" })!;
		const { links } = arrangeTree(readBlocks(doc), []);
		expect(links).toEqual([
			{ from: group.id, to: notes[0]!.id },
			{ from: group.id, to: notes[1]!.id },
		]);
	});
});

describe("connectors", () => {
	test("one per pair, gone with either block; a connector to a block in a group is drawn to the group", () => {
		const doc = new Y.Doc();
		const a = addBlock(doc, { type: "note", title: "a", x: 0, y: 0 });
		const b = addBlock(doc, { type: "note", title: "b", x: 400, y: 0 });
		const c = addBlock(doc, { type: "note", title: "c", x: 800, y: 0 });
		const first = connectBlocks(doc, a.id, b.id, { label: "uses" })!;
		expect(connectBlocks(doc, b.id, a.id)!.id).toBe(first.id);
		expect(readEdges(doc)).toHaveLength(1);
		expect(connectBlocks(doc, a.id, a.id)).toBeNull();
		connectBlocks(doc, a.id, c.id);
		const group = groupBlocks(doc, [c.id], { title: "G" })!;
		expect(edgesFor(readBlocks(doc), readEdges(doc)).filter((e) => e.kind === "link").map((e) => [e.from, e.to, e.label])).toEqual([
			[a.id, b.id, "uses"],
			[a.id, group.id, undefined],
		]);
		expect(disconnect(doc, { from: c.id, to: a.id })).toBe(1);
		deleteBlocks(doc, [b.id]);
		expect(readEdges(doc)).toEqual([]);
	});
});

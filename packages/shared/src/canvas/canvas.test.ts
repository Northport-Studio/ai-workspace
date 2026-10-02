import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { addBlock, blocksMap, deleteBlocks, docIds, edgesFor, emptySpot, getBlock, linkToContainer, moveBlocks, moveIntoContext, moveOutOfContext, parseDocId, readBlocks, updateBlock, usageCounts } from "./index.ts";

function seeded() {
	const doc = new Y.Doc();
	const note = addBlock(doc, { type: "note", x: 40, y: 60, title: "Bulk select" });
	const repo = addBlock(doc, { type: "repo", x: 640, y: 60, title: "northport/atlas", repoId: "rpo_1", slug: "atlas", branch: "main", highlights: [] });
	const code = addBlock(doc, { type: "code", x: 960, y: 70, repoBlockId: repo.id, repoId: "rpo_1", path: "src/users/BulkActionBar.tsx" });
	const context = addBlock(doc, { type: "context", x: 40, y: 330, title: "UI rules" });
	const container = addBlock(doc, { type: "container", x: 960, y: 300, title: "Billing banner copy", containerId: "ctr_1", slug: "billing-banner-copy", links: [] });
	return { doc, note, repo, code, context, container };
}

describe("canvas operations", () => {
	test("blocks get design defaults and replicate between documents", () => {
		const { doc, note, container } = seeded();
		expect(note).toMatchObject({ w: 280, type: "note" });
		expect(container).toMatchObject({ w: 440, h: 270 });
		const other = new Y.Doc();
		Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
		expect(readBlocks(other).length).toBe(5);
		moveBlocks(doc, [{ id: note.id, x: 100.4, y: 200.6 }]);
		Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
		expect(getBlock(other, note.id)).toMatchObject({ x: 100, y: 201 });
	});

	test("malformed blocks are skipped, and an update cannot change a block's id or type", () => {
		const { doc, note } = seeded();
		blocksMap(doc).set("junk", { nonsense: true } as never);
		expect(readBlocks(doc).length).toBe(5);
		expect(updateBlock(doc, note.id, { type: "repo", id: "other" } as never)).toMatchObject({ id: note.id, type: "note" });
	});

	test("linking keeps the block on the canvas and is idempotent; frames cannot be linked", () => {
		const { doc, note, context, container } = seeded();
		expect(linkToContainer(doc, container.id, [note.id, context.id, container.id])).toBe(2);
		expect(linkToContainer(doc, container.id, [note.id])).toBe(0);
		const blocks = readBlocks(doc);
		expect(usageCounts(blocks).get(note.id)).toBe(1);
		expect(edgesFor(blocks, new Set()).map((e) => e.kind)).toEqual(["source"]);
		expect(edgesFor(blocks, new Set([container.id])).filter((e) => e.kind === "link").length).toBe(2);
		expect(edgesFor(blocks, new Set([note.id])).filter((e) => e.kind === "link").map((e) => e.to)).toEqual([note.id]);
	});

	test("moving into a context hides the block from the canvas; its container link then points at the context", () => {
		const { doc, note, context, container } = seeded();
		linkToContainer(doc, container.id, [note.id]);
		expect(moveIntoContext(doc, [note.id, container.id, context.id], context.id)).toBe(1);
		expect(getBlock(doc, note.id)!.parent).toBe(context.id);
		const link = edgesFor(readBlocks(doc), new Set([container.id])).find((e) => e.kind === "link");
		expect(link?.to).toBe(context.id);
		moveOutOfContext(doc, note.id, 10, 20);
		expect(getBlock(doc, note.id)).toMatchObject({ x: 10, y: 20 });
		expect(getBlock(doc, note.id)!.parent).toBeUndefined();
	});

	test("deleting cascades to context children and code blocks, and cleans container links", () => {
		const { doc, note, repo, code, context, container } = seeded();
		linkToContainer(doc, container.id, [note.id, code.id]);
		moveIntoContext(doc, [note.id], context.id);
		const removed = deleteBlocks(doc, [context.id, repo.id]);
		expect(new Set(removed)).toEqual(new Set([context.id, note.id, repo.id, code.id]));
		expect(readBlocks(doc).map((b) => b.id)).toEqual([container.id]);
		expect((getBlock(doc, container.id) as { links: string[] }).links).toEqual([]);
	});

	test("document ids identify the workspace and container", () => {
		expect(parseDocId(docIds.workspace("ws_1"))).toEqual({ workspaceId: "ws_1", container: null });
		expect(parseDocId(docIds.container("ws_1", "bulk-select"))).toEqual({ workspaceId: "ws_1", container: "bulk-select" });
		expect(parseDocId("ws:")).toBeNull();
		expect(parseDocId("nope:ws_1")).toBeNull();
	});
});

describe("emptySpot", () => {
	const at = (x: number, y: number, w = 280, h?: number) => ({ id: `b${x}_${y}`, type: "note" as const, x, y, w, h, title: "" });

	test("an empty canvas starts at the corner; a full row sends the block to the right of everything", () => {
		expect(emptySpot([])).toEqual({ x: 60, y: 60 });
		expect(emptySpot([at(40, 60)])).toEqual({ x: 360, y: 60 });
	});

	test("the result never overlaps a block, and a gap inside the used area is preferred", () => {
		const blocks = [at(40, 60), at(680, 60), at(40, 400), at(360, 400), at(680, 400)];
		const spot = emptySpot(blocks, 280, 200);
		const overlaps = blocks.some((b) => spot.x < b.x + b.w && spot.x + 280 > b.x && spot.y < b.y + 220 && spot.y + 200 > b.y);
		expect(overlaps).toBe(false);
		// The hole between the two notes of the first row.
		expect(spot).toEqual({ x: 360, y: 60 });
	});
});

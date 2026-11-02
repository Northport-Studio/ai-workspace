import { newId } from "../ids.ts";
import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { treesToNotes, addBlock, ancestorsOf, archivedIds, blocksMap, blockTitle, deleteBlocks, docIds, edgesFor, emptySpot, getBlock, nearestFreeSpot, overlapsAny, groupBlocks, contextual, isOnCanvas, linkToContainer, moveBlocks, moveIntoContext, moveOutOfContext, noteSizeFor, parseDocId, readBlocks, ungroupBlocks, updateBlock, usageCounts } from "./index.ts";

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

	test("the only connector is a code block's tie to its repo; what projects link is counted from the projects, not from the document", () => {
		const { doc, note, repo, code, context, container } = seeded();
		// An old document's frame, links and all, draws nothing.
		linkToContainer(doc, container.id, [note.id, context.id]);
		expect(edgesFor(readBlocks(doc))).toEqual([{ id: `s:${code.id}`, kind: "source", from: repo.id, to: code.id }]);
		expect(readBlocks(doc).filter(isOnCanvas).map((b) => b.type)).not.toContain("container");
		const counts = usageCounts([{ links: [note.id, context.id] }, { links: [note.id, note.id] }, { links: [] }]);
		expect(counts.get(note.id)).toBe(2);
		expect(counts.get(context.id)).toBe(1);
		expect(counts.get(repo.id)).toBeUndefined();
		// Inside a group the code block is off the canvas, and so is its line.
		moveIntoContext(doc, [code.id], context.id);
		expect(edgesFor(readBlocks(doc))).toEqual([]);
	});

	test("moving into a context hides the block from the canvas, and moving out puts it back", () => {
		const { doc, note, context, container } = seeded();
		expect(moveIntoContext(doc, [note.id, container.id, context.id], context.id)).toBe(1);
		expect(getBlock(doc, note.id)!.parent).toBe(context.id);
		moveOutOfContext(doc, note.id, 10, 20);
		expect(getBlock(doc, note.id)).toMatchObject({ x: 10, y: 20 });
		expect(getBlock(doc, note.id)!.parent).toBeUndefined();
	});

	test("a group placeholder from an older document is an empty group: nothing is offered from other workspaces, and it is written as a group the next time it changes", () => {
		const doc = new Y.Doc();
		blocksMap(doc).set("blk_old", { id: "blk_old", type: "setup", kind: "context", x: 120, y: 80, w: 300, by: "Alex" } as never);
		blocksMap(doc).set("blk_repo", { id: "blk_repo", type: "setup", kind: "repo", x: 500, y: 80, w: 300 } as never);
		const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Inside" });
		expect(getBlock(doc, "blk_old")).toEqual({ id: "blk_old", type: "context", title: "Group", x: 120, y: 80, w: 300, h: 220, by: "Alex" });
		expect(readBlocks(doc).find((b) => b.id === "blk_old")?.type).toBe("context");
		// A repository placeholder is still one.
		expect(getBlock(doc, "blk_repo")).toMatchObject({ type: "setup", kind: "repo" });
		// It takes blocks like any group, and a rename stores it as one.
		expect(moveIntoContext(doc, [note.id], "blk_old")).toBe(1);
		expect(updateBlock(doc, "blk_old", { title: "Research" } as never)).toMatchObject({ type: "context", title: "Research" });
		expect(blocksMap(doc).get("blk_old")).toMatchObject({ type: "context", title: "Research" });
		expect((blocksMap(doc).get("blk_old") as { kind?: string }).kind).toBeUndefined();
		// The workspace an older group was copied from is kept in the document and ignored.
		const copied = addBlock(doc, { type: "context", x: 0, y: 400, title: "UI rules", source: "Design system" });
		expect(blockTitle(getBlock(doc, copied.id)!)).toBe("UI rules");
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

	test("a group can go into a group, but never into itself or into one of its own members", () => {
		const { doc, note, context, container } = seeded();
		const inner = addBlock(doc, { type: "context", x: 400, y: 330, title: "Colour" });
		const innermost = addBlock(doc, { type: "context", x: 700, y: 330, title: "Dark mode" });
		moveIntoContext(doc, [note.id], innermost.id);
		expect(moveIntoContext(doc, [inner.id], context.id)).toBe(1);
		expect(moveIntoContext(doc, [innermost.id], inner.id)).toBe(1);
		expect(ancestorsOf(doc, note.id)).toEqual([innermost.id, inner.id, context.id]);
		// Every move that would close a loop is refused: into itself, into its child, into its grandchild.
		expect(moveIntoContext(doc, [context.id], context.id)).toBe(0);
		expect(moveIntoContext(doc, [context.id], inner.id)).toBe(0);
		expect(moveIntoContext(doc, [context.id], innermost.id)).toBe(0);
		expect(moveIntoContext(doc, [inner.id], innermost.id)).toBe(0);
		expect(getBlock(doc, context.id)!.parent).toBeUndefined();
		for (const block of readBlocks(doc)) expect(ancestorsOf(doc, block.id)).not.toContain(block.id);
		// Moving in again is not a move.
		expect(moveIntoContext(doc, [inner.id], context.id)).toBe(0);
		linkToContainer(doc, container.id, [note.id]);
		// Deleting the outer group takes everything inside along, however deep.
		expect(new Set(deleteBlocks(doc, [context.id]))).toEqual(new Set([context.id, inner.id, innermost.id, note.id]));
		expect((getBlock(doc, container.id) as { links: string[] }).links).toEqual([]);
	});

	test("grouping puts a new group where the blocks were; ungrouping lays them out there again, and both undo in one step", () => {
		const { doc, note, repo, code, container } = seeded();
		const origin = { test: true };
		const undo = new Y.UndoManager([blocksMap(doc)], { trackedOrigins: new Set([origin]), captureTimeout: 0 });
		const group = groupBlocks(doc, [repo.id, note.id, container.id, code.id, "missing"], { title: "Sources", by: "Alex" }, origin)!;
		expect(group).toMatchObject({ type: "context", title: "Sources", x: 40, y: 60, by: "Alex" });
		// A project frame is not grouped; the rest is inside, off the canvas.
		expect(readBlocks(doc).filter((b) => b.parent === group.id).map((b) => b.id).sort()).toEqual([note.id, repo.id, code.id].sort());
		expect(getBlock(doc, container.id)!.parent).toBeUndefined();
		expect(groupBlocks(doc, [container.id], {}, origin)).toBeNull();

		undo.undo();
		expect(getBlock(doc, group.id)).toBeNull();
		expect(getBlock(doc, note.id)).toMatchObject({ x: 40, y: 60 });
		expect(getBlock(doc, note.id)!.parent).toBeUndefined();
		undo.redo();
		expect(getBlock(doc, note.id)!.parent).toBe(group.id);

		moveBlocks(doc, [{ id: group.id, x: 1000, y: 500 }], origin);
		undo.stopCapturing();
		const members = ungroupBlocks(doc, group.id, origin);
		expect(members.length).toBe(3);
		expect(getBlock(doc, group.id)).toBeNull();
		const placed = members.map((id) => getBlock(doc, id)!);
		expect(placed.every((b) => !b.parent)).toBe(true);
		// From the group's corner, side by side, none on top of another.
		expect(Math.min(...placed.map((b) => b.x))).toBe(1000);
		expect(Math.min(...placed.map((b) => b.y))).toBe(500);
		for (const a of placed) for (const b of placed) if (a !== b) expect(a.x === b.x && a.y === b.y).toBe(false);
		undo.undo();
		expect(getBlock(doc, note.id)!.parent).toBe(group.id);
		expect(getBlock(doc, group.id)).toMatchObject({ x: 1000, y: 500 });
	});

	test("ungrouping a group that sits in a group hands its members to the outer one", () => {
		const { doc, note, context } = seeded();
		const inner = addBlock(doc, { type: "context", x: 0, y: 0, title: "Inner" });
		moveIntoContext(doc, [note.id], inner.id);
		moveIntoContext(doc, [inner.id], context.id);
		expect(ungroupBlocks(doc, inner.id)).toEqual([note.id]);
		expect(getBlock(doc, note.id)!.parent).toBe(context.id);
		expect(ungroupBlocks(doc, note.id)).toEqual([]);
	});

	test("document ids identify the workspace and container", () => {
		expect(parseDocId(docIds.workspace("ws_1"))).toEqual({ workspaceId: "ws_1", container: null, sheet: null });
		expect(parseDocId(docIds.container("ws_1", "bulk-select"))).toEqual({ workspaceId: "ws_1", container: "bulk-select", sheet: null });
		expect(parseDocId("ws:")).toBeNull();
		expect(parseDocId("nope:ws_1")).toBeNull();
	});

	test("sheet document ids name the workspace and the sheet; the first sheet is the workspace canvas", () => {
		const sheet = newId("sht");
		expect(docIds.sheet("ws_1", sheet)).toBe(`sheet:ws_1:${sheet}`);
		expect(parseDocId(docIds.sheet("ws_1", sheet))).toEqual({ workspaceId: "ws_1", container: null, sheet });
		expect(docIds.sheet("ws_1", null)).toBe(docIds.workspace("ws_1"));
		// The sheet id becomes a directory name on the runner: anything but a real id is refused.
		for (const bad of ["sheet:ws_1:", "sheet:ws_1:../x", "sheet:ws_1:sht_ABC", `sheet:ws_1:${sheet}:x`, "sheet::sht_x", `sheet:ws_1:${sheet}/..`]) expect(parseDocId(bad)).toBeNull();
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

describe("nearestFreeSpot", () => {
	const at = (x: number, y: number, w = 280, h = 200, extra: { parent?: string } = {}) => ({ id: `b${x}_${y}`, type: "note" as const, x, y, w, h, title: "", ...extra });

	test("returns the wanted place when it is free, keeping the gap", () => {
		expect(nearestFreeSpot([], 400, 300, { x: 100, y: 100 })).toEqual({ x: 100, y: 100 });
		// 28 px clear of a block that ends at x=380.
		expect(nearestFreeSpot([at(100, 100)], 280, 200, { x: 420, y: 100 })).toEqual({ x: 420, y: 100 });
		expect(nearestFreeSpot([at(100, 100)], 280, 200, { x: 400, y: 100 })).not.toEqual({ x: 400, y: 100 });
	});

	test("an occupied place gives the closest one that covers nothing", () => {
		const blocks = [at(0, 0), at(320, 0), at(0, 240), at(320, 240, 280, 200, { parent: "g" })];
		const spot = nearestFreeSpot(blocks, 280, 200, { x: 300, y: 200 });
		expect(overlapsAny({ ...spot, w: 280, h: 200 }, blocks, 28)).toBe(false);
		// The hole at the bottom right: the block there sits in a group, so takes no room on the canvas.
		expect(Math.hypot(spot.x - 300, spot.y - 200)).toBeLessThanOrEqual(Math.hypot(40, 80));
		// Nothing at a 20 px step nearer is free.
		for (let dx = -60; dx <= 60; dx += 20) for (let dy = -60; dy <= 60; dy += 20) if (Math.hypot(dx, dy) < Math.hypot(spot.x - 300, spot.y - 200)) expect(overlapsAny({ x: 300 + dx, y: 200 + dy, w: 280, h: 200 }, blocks, 28)).toBe(true);
	});

	test("blocks in `without` take up no room; a custom gap is kept", () => {
		const blocks = [at(100, 100)];
		expect(nearestFreeSpot(blocks, 400, 400, { x: 100, y: 100 }, { without: new Set(["b100_100"]) })).toEqual({ x: 100, y: 100 });
		const spot = nearestFreeSpot(blocks, 280, 200, { x: 100, y: 100 }, { gap: 60 });
		expect(overlapsAny({ ...spot, w: 280, h: 200 }, blocks, 60)).toBe(false);
	});
});

describe("noteSizeFor", () => {
	test("a short note keeps the default width and sizes itself; a write-up with pictures opens wide and scrolls", () => {
		expect(noteSizeFor("# Short\n\nOne line.\n")).toEqual({ w: 280 });
		const design = ["# Design 4 · Components", "", "![Overview](uploads/design.png)", "", ...Array.from({ length: 30 }, (_, i) => `- \`apps/app/src/lib/components/design/Part${i}.svelte\`: page structure`)].join("\n");
		const size = noteSizeFor(design);
		expect(size.w).toBeGreaterThanOrEqual(480);
		expect(size.h).toBe(560);
		expect(noteSizeFor("| a | b |\n| - | - |\n| 1 | 2 |\n\n![x](uploads/x.png)\n").w).toBe(560);
	});
});

describe("archived blocks", () => {
	test("the flag parses and is kept; an archived block, and what is inside an archived group, is not context", () => {
		const { doc, note, context } = seeded();
		const inner = addBlock(doc, { type: "note", x: 0, y: 0, title: "Inside" });
		moveIntoContext(doc, [inner.id], context.id);
		updateBlock(doc, note.id, { archived: { at: "2026-10-05T10:00:00.000Z", by: "Ana", project: "Billing banner" } });
		updateBlock(doc, context.id, { archived: { at: "2026-10-05T10:00:00.000Z" } });
		const other = new Y.Doc();
		Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
		const archived = getBlock(other, note.id)!;
		expect(archived.archived).toEqual({ at: "2026-10-05T10:00:00.000Z", by: "Ana", project: "Billing banner" });
		expect(contextual(archived)).toBe(false);
		expect(contextual(getBlock(other, inner.id)!)).toBe(true);
		expect([...archivedIds(readBlocks(other))].sort()).toEqual([note.id, context.id, inner.id].sort());
		updateBlock(doc, note.id, { archived: undefined });
		expect(contextual(getBlock(doc, note.id)!)).toBe(true);
	});
});

describe("monitor blocks", () => {
	test("a monitor id is checked by its shape, and framing an environment with its flow keeps their connector", async () => {
		const { Block, connectBlocks, monitorBlockTypeOf, readEdges } = await import("./index.ts");
		expect(Block.safeParse({ id: "b1", type: "flow", x: 0, y: 0, w: 460, monitorId: "flw_0123456789abcdefghjkmnpqrs" }).success).toBe(true);
		expect(Block.safeParse({ id: "b1", type: "flow", x: 0, y: 0, w: 460, monitorId: "../../etc" }).success).toBe(false);
		expect(Block.safeParse({ id: "b1", type: "environment", x: 0, y: 0, w: 330, environmentId: "flw_0123456789abcdefghjkmnpqrs" }).success).toBe(false);
		expect(monitorBlockTypeOf("cmon_abcdef123")).toBe("cron");
		expect(monitorBlockTypeOf("blk_abcdef123")).toBeNull();

		const doc = new Y.Doc();
		const env = addBlock(doc, { type: "environment", x: 0, y: 0, w: 330, environmentId: "menv_0123456789abcdefghjkmnpq", title: "production" });
		const flow = addBlock(doc, { type: "flow", x: 400, y: 0, w: 460, monitorId: "flw_0123456789abcdefghjkmnpqrs", title: "Checkout" });
		connectBlocks(doc, env.id, flow.id);
		const frame = groupBlocks(doc, [env.id, flow.id], { title: "Production checks" });
		expect(frame).not.toBeNull();
		expect(readBlocks(doc).filter((b) => b.parent === frame!.id).map((b) => b.id).sort()).toEqual([env.id, flow.id].sort());
		expect(readEdges(doc).map((e) => [e.from, e.to])).toEqual([[env.id, flow.id]]);
	});
});

test("a tree block becomes a note holding its outline, with its id and place", () => {
	const doc = new Y.Doc();
	const tree = addBlock(doc, { type: "tree", x: 40, y: 60, title: "Plan", nodes: [{ id: "n1", title: "One", children: [{ id: "n2", title: "Two", children: [] }] }] });
	const written = new Map<string, string>();
	expect(treesToNotes(doc, (id, markdown) => written.set(id, markdown))).toBe(true);
	expect(readBlocks(doc).find((b) => b.id === tree.id)).toMatchObject({ type: "note", x: 40, y: 60 });
	expect(written.get(tree.id)).toBe("# Plan\n\n- One\n  - Two\n");
	expect(treesToNotes(doc, () => {})).toBe(false);
});

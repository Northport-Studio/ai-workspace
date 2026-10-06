import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment } from "../doc/index.ts";
import { type DocOpName, docOps, runDocOp } from "./doc-ops.ts";
import { SPEC_FRAGMENT, noteFragmentName } from "./model.ts";
import { addBlock, readBlocks } from "./ops.ts";

/** A document whose every piece of text is a canary: no operation may answer with any of it. */
function canaryDoc() {
	const doc = new Y.Doc();
	applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), "# CANARY-SPEC-TITLE\n\nCANARY-SPEC-BODY\n\n- [x] CANARY-DONE\n- [ ] CANARY-TODO\n", "t");
	const note = addBlock(doc, { type: "note", x: 0, y: 0, by: "Alex", pinned: true });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# CANARY-NOTE\n\nCANARY-NOTE-BODY\n", "t");
	const repo = addBlock(doc, { type: "repo", x: 300, y: 0, title: "northport/atlas", repoId: "rep_1", slug: "atlas", by: "Alex", highlights: [] });
	const group = addBlock(doc, { type: "context", x: 0, y: 300, w: 300, h: 200, title: "Group", by: "Alex" });
	const inner = addBlock(doc, { type: "code", x: 0, y: 0, repoBlockId: repo.id, repoId: "rep_2", path: "src/a.ts", by: "Alex", parent: group.id } as never);
	const mirror = addBlock(doc, { type: "mirror", x: 600, y: 0, source: { doc: "sheet:ws_1:sht_1", block: note.id }, by: "Alex" } as never);
	const frame = addBlock(doc, { type: "container", x: 900, y: 0, title: "Launch", containerId: "ctr_1", slug: "launch", links: ["blk_x"], by: "Alex" } as never);
	return { doc, note, repo, group, inner, mirror, frame };
}

describe("document operations", () => {
	test("a spec's stats are counts only", () => {
		const { doc } = canaryDoc();
		expect(runDocOp(doc, "spec.stats", {})).toEqual({ empty: false, done: 1, total: 2 });
	});

	test("a new project's place: what can be linked, the repositories inside, the mirrors", () => {
		const { doc, repo, group, mirror, note, frame } = canaryDoc();
		const placed = runDocOp(doc, "project.place", { blockIds: [repo.id, group.id, mirror.id, frame.id] });
		expect(placed.linkable).toEqual(expect.arrayContaining([repo.id, group.id, mirror.id, note.id]));
		expect(placed.linkable).not.toContain(frame.id);
		expect(placed.repoIds.sort()).toEqual(["rep_1", "rep_2"]);
		expect(placed.mirrors).toEqual([{ id: mirror.id, source: { doc: "sheet:ws_1:sht_1", block: note.id } }]);
	});

	test("edits change the document in one transaction and answer with ids", () => {
		const { doc, frame } = canaryDoc();
		const updates: unknown[] = [];
		doc.on("update", (_u: Uint8Array, origin: unknown) => updates.push(origin));
		const { blockId } = runDocOp(doc, "image.place", { file: "uploads/a.png", title: "a.png", by: "Alex", createdAt: "2026-10-06T00:00:00Z" }, "api");
		expect(readBlocks(doc).find((b) => b.id === blockId)?.type).toBe("image");
		expect(runDocOp(doc, "frame.remove", { blockId: frame.id }, "api")).toEqual({ links: ["blk_x"] });
		expect(readBlocks(doc).some((b) => b.id === frame.id)).toBe(false);
		expect(updates).toEqual(["api", "api"]);
	});

	test("no operation answers with text from the document", () => {
		const { doc, note, repo, group, mirror, frame } = canaryDoc();
		const args: { [N in DocOpName]: unknown } = {
			"blocks.present": {},
			"spec.stats": {},
			"project.place": { blockIds: [note.id, repo.id, group.id, mirror.id] },
			"mirror.repos": { blockIds: [note.id, group.id] },
			"container.syncTitle": { blockId: frame.id, chatLogBlockId: null, title: "Launch 2" },
			"blocks.delete": { ids: [mirror.id] },
			"frame.remove": { blockId: frame.id },
			"chatlog.place": { containerId: "ctr_1", frameId: null, title: "Launch" },
			"image.place": { file: "uploads/a.png", title: "a.png", by: "Alex", createdAt: "2026-10-06T00:00:00Z" },
		};
		for (const name of Object.keys(docOps) as DocOpName[]) {
			const result = JSON.stringify(runDocOp(doc, name, args[name]));
			expect(result).not.toContain("CANARY");
		}
	});

	test("arguments and results are checked", () => {
		const { doc } = canaryDoc();
		expect(() => runDocOp(doc, "blocks.delete", { ids: "nope" })).toThrow();
	});
});

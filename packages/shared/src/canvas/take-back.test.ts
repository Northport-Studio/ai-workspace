import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment, fragmentToMarkdown } from "../doc/markdown.ts";
import { addDoc, deleteDoc, pageFragment, readDocs, renameDoc } from "./docs.ts";
import { addBlock, connectBlocks, deleteBlocks, getBlock, readEdges } from "./ops.ts";
import { blocksScope, docsScope, recordTakeBack } from "./take-back.ts";

const origin = { canvas: true };

describe("recordTakeBack", () => {
	test("brings deleted docs back with their pages, and keeps what was done after", () => {
		const doc = new Y.Doc();
		const one = addDoc(doc, { title: "Launch" });
		const two = addDoc(doc, { title: "Pricing" });
		const three = addDoc(doc, { title: "Notes" });
		applyMarkdownToFragment(pageFragment(doc, one.id), "# Launch\n\nShip it on Monday.\n", origin);
		const ids = [one.id, two.id];
		const back = recordTakeBack(doc, docsScope(doc, ids), origin, () => {
			let changed = false;
			doc.transact(() => {
				for (const id of ids) changed = deleteDoc(doc, id, origin) || changed;
			}, origin);
			return changed;
		});
		expect(readDocs(doc).map((d) => d.title)).toEqual(["Notes"]);
		// Later steps, the person's own too, are not part of it.
		renameDoc(doc, three.id, "Notes 2", origin);
		expect(back!.undo()).toBe(true);
		expect(readDocs(doc).map((d) => d.title).sort()).toEqual(["Launch", "Notes 2", "Pricing"]);
		expect(fragmentToMarkdown(pageFragment(doc, one.id))).toContain("Ship it on Monday.");
		// Once only.
		expect(back!.undo()).toBe(false);
		expect(readDocs(doc)).toHaveLength(3);
	});

	test("brings deleted blocks back with their connectors", () => {
		const doc = new Y.Doc();
		const a = addBlock(doc, { type: "note", title: "A", x: 0, y: 0 });
		const b = addBlock(doc, { type: "note", title: "B", x: 0, y: 0 });
		connectBlocks(doc, a.id, b.id);
		const back = recordTakeBack(doc, blocksScope(doc), origin, () => deleteBlocks(doc, [a.id], origin).length > 0);
		expect(getBlock(doc, a.id)).toBeNull();
		expect(readEdges(doc)).toHaveLength(0);
		expect(back!.undo()).toBe(true);
		expect(getBlock(doc, a.id)).toMatchObject({ title: "A" });
		expect(readEdges(doc)).toHaveLength(1);
	});

	test("nothing changed, nothing to take back; a dropped one does nothing", () => {
		const doc = new Y.Doc();
		expect(recordTakeBack(doc, docsScope(doc, ["doc_x"]), origin, () => false)).toBeNull();
		const one = addDoc(doc, { title: "Launch" });
		const back = recordTakeBack(doc, docsScope(doc, [one.id]), origin, () => deleteDoc(doc, one.id, origin));
		back!.drop();
		expect(back!.undo()).toBe(false);
		expect(readDocs(doc)).toEqual([]);
	});
});

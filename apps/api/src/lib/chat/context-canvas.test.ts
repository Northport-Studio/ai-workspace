import { describe, expect, test } from "bun:test";
import { addBlock } from "@yard/shared/canvas";
import * as Y from "yjs";
import { canvasContext } from "./context.ts";

describe("a canvas given as chat context", () => {
	test("is one item: its notes as text, its links listed, and one ref for the canvas", () => {
		const doc = new Y.Doc();
		addBlock(doc, { type: "link", x: 0, y: 0, title: "Lexical", url: "https://lexical.dev" });
		addBlock(doc, { type: "link", x: 0, y: 0, title: "Slate", url: "https://slatejs.org" });
		const got = canvasContext(doc, () => null, { sheetId: "sht_c1", name: "Moodboard", prefix: "sheets/sht_c1/" });
		expect(got.refs).toEqual([{ id: "sht_c1", type: "canvas", title: "Moodboard" }]);
		expect(got.items).toBe(2);
		expect(got.lines.join("\n")).toContain("Lexical");
	});

	test("tells the items it links from the workspace as the items themselves", () => {
		const doc = new Y.Doc();
		const mirror = addBlock(doc, { type: "mirror", x: 0, y: 0, w: 280, source: { doc: "ws:w1", block: "blk_note" } });
		const note = { id: "blk_note", type: "note", x: 0, y: 0, w: 280, title: "Pricing ideas" } as const;
		const mirrors = new Map([[mirror.id, { block: note, noteText: "# Pricing ideas\n\nThree tiers.", members: [], prefix: "", sheet: "Docs" }]]);
		const got = canvasContext(doc, () => null, { sheetId: "sht_c3", name: "Pricing", prefix: "sheets/sht_c3/", mirrors });
		expect(got.items).toBe(1);
		expect(got.lines.join("\n")).toContain("Pricing ideas");
		expect(got.notes.map((n) => n.text).join("\n")).toContain("Three tiers.");
		// Without the resolved source, a link tells nothing.
		expect(canvasContext(doc, () => null, { sheetId: "sht_c3", name: "Pricing", prefix: "sheets/sht_c3/" }).lines).toEqual([]);
	});

	test("an empty canvas gives no items", () => {
		const got = canvasContext(new Y.Doc(), () => null, { sheetId: "sht_c2", name: "Empty", prefix: "sheets/sht_c2/" });
		expect(got.items).toBe(0);
		expect(got.lines).toEqual([]);
	});
});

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

	test("an empty canvas gives no items", () => {
		const got = canvasContext(new Y.Doc(), () => null, { sheetId: "sht_c2", name: "Empty", prefix: "sheets/sht_c2/" });
		expect(got.items).toBe(0);
		expect(got.lines).toEqual([]);
	});
});

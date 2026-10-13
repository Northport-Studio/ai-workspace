import { describe, expect, test } from "bun:test";
import { addBlock, getBlock, noteFragmentName, pageBlockIds, pageFragment, readDocs, readSettings } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";
import { migrateBoardDocs } from "./migrate-docs.ts";

/** A board of two tabs: the first with a group and loose blocks, the second with a note and a block shown from the first. */
function fixture() {
	const board = new Y.Doc();
	const group = addBlock(board, { id: "grp", type: "context", title: "Research", x: 0, y: 0 });
	addBlock(board, { id: "in1", type: "note", title: "Interviews", x: 10, y: 10, parent: group.id });
	addBlock(board, { id: "in2", type: "image", title: "hero.png", file: "uploads/hero.png", x: 200, y: 10, parent: group.id });
	addBlock(board, { id: "low", type: "link", title: "Thread", url: "https://example.com", x: 0, y: 900 });
	addBlock(board, { id: "top", type: "note", title: "Goal", x: 0, y: -100 });
	addBlock(board, { id: "side", type: "note", title: "Aside", x: 500, y: 900 });
	addBlock(board, { id: "frame", type: "container", title: "Project", containerId: "c", slug: "p", x: 0, y: 0 });
	const second = new Y.Doc();
	addBlock(second, { id: "n2", type: "note", title: "Pricing", x: 0, y: 0, file: "canvas/pricing.md" });
	applyMarkdownToFragment(second.getXmlFragment(noteFragmentName("n2")), "# Pricing\n\nThree tiers.\n");
	addBlock(second, { id: "mir", type: "mirror", source: { doc: "ws:w1", block: "in2" }, x: 0, y: 300 });
	return {
		board,
		tabs: [
			{ sheet: null, title: "Overview", doc: board, docId: "ws:w1" },
			{ sheet: "sht_0123456789abcdefghjkmnpqrs", title: "Pricing", doc: second, docId: "sheet:w1:sht_0123456789abcdefghjkmnpqrs" },
		],
	};
}

describe("migrating a board's tabs into docs", () => {
	test("two tabs become two docs; a group is a heading and Cards of its members; loose blocks in reading order", () => {
		const { board, tabs } = fixture();
		const docs = migrateBoardDocs(board, tabs);
		expect(docs.map((d) => [d.title, d.sheet ?? null])).toEqual([
			["Overview", null],
			["Pricing", "sht_0123456789abcdefghjkmnpqrs"],
		]);
		expect(readSettings(board).docsVersion).toBe(1);

		const first = pageFragment(board, docs[0]!.id);
		expect(first.toArray().map((n) => (n as Y.XmlElement).nodeName)).toEqual(["reference", "heading", "cards", "cards"]);
		// "top" is above the group; then the group; then the two at y 900, left to right.
		expect(pageBlockIds(first)).toEqual(["top", "in1", "in2", "low", "side"]);
		expect(fragmentToMarkdown(first)).toStartWith("[[block:top]](Goal)");

		// The second tab's note joins the library, filed, with its text; the mirror is placed as the block it showed.
		const second = pageFragment(board, docs[1]!.id);
		expect(pageBlockIds(second)).toEqual(["n2", "in2"]);
		expect(getBlock(board, "n2")).toMatchObject({ filed: true });
		expect((getBlock(board, "n2") as { file?: string }).file).toBeUndefined();
		expect(fragmentToMarkdown(board.getXmlFragment(noteFragmentName("n2")))).toContain("Three tiers.");
		expect(getBlock(board, "mir")).toBeNull();
	});

	test("runs once", () => {
		const { board, tabs } = fixture();
		migrateBoardDocs(board, tabs);
		expect(migrateBoardDocs(board, tabs)).toEqual([]);
		expect(readDocs(board)).toHaveLength(2);
	});

	test("an empty tab makes no doc: a new workspace's board starts with none", () => {
		const board = new Y.Doc();
		addBlock(board, { id: "frame", type: "container", title: "Project", containerId: "c", slug: "p", x: 0, y: 0 });
		expect(migrateBoardDocs(board, [{ sheet: null, title: "Overview", doc: board, docId: "ws:w1" }])).toEqual([]);
		expect(readDocs(board)).toEqual([]);
		expect(readSettings(board).docsVersion).toBe(1);
	});
});

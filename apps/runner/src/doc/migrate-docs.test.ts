import { describe, expect, test } from "bun:test";
import { addBlock, getBlock, noteFragmentName, pageBlockIds, pageFragment, readDocs, readSettings } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";
import { migrateTabsToDocs } from "../migrate/docs-to-ydoc.ts";

/** A document of two tabs: the first with a group and loose blocks, the second with a note and a block shown from the first. */
function fixture() {
	const home = new Y.Doc();
	const group = addBlock(home, { id: "grp", type: "context", title: "Research", x: 0, y: 0 });
	addBlock(home, { id: "in1", type: "note", title: "Interviews", x: 10, y: 10, parent: group.id });
	addBlock(home, { id: "in2", type: "image", title: "hero.png", file: "uploads/hero.png", x: 200, y: 10, parent: group.id });
	addBlock(home, { id: "low", type: "link", title: "Thread", url: "https://example.com", x: 0, y: 900 });
	addBlock(home, { id: "top", type: "note", title: "Goal", x: 0, y: -100 });
	addBlock(home, { id: "side", type: "note", title: "Aside", x: 500, y: 900 });
	addBlock(home, { id: "frame", type: "container", title: "Project", containerId: "c", slug: "p", x: 0, y: 0 });
	const second = new Y.Doc();
	addBlock(second, { id: "n2", type: "note", title: "Pricing", x: 0, y: 0, file: "canvas/pricing.md" });
	applyMarkdownToFragment(second.getXmlFragment(noteFragmentName("n2")), "# Pricing\n\nThree tiers.\n");
	addBlock(second, { id: "mir", type: "mirror", source: { doc: "ws:w1", block: "in2" }, x: 0, y: 300 });
	return {
		home,
		tabs: [
			{ sheet: null, title: "Overview", doc: home, docId: "ws:w1" },
			{ sheet: "sht_0123456789abcdefghjkmnpqrs", title: "Pricing", doc: second, docId: "sheet:w1:sht_0123456789abcdefghjkmnpqrs" },
		],
	};
}

describe("migrating tabs into docs", () => {
	test("two tabs become two docs; a group is a heading and Cards of its members; loose blocks in reading order", () => {
		const { home, tabs } = fixture();
		const docs = migrateTabsToDocs(home, tabs);
		expect(docs.map((d) => [d.title, d.sheet ?? null])).toEqual([
			["Overview", null],
			["Pricing", "sht_0123456789abcdefghjkmnpqrs"],
		]);
		expect(readSettings(home).docsVersion).toBe(1);

		const first = pageFragment(home, docs[0]!.id);
		expect(first.toArray().map((n) => (n as Y.XmlElement).nodeName)).toEqual(["reference", "heading", "cards", "cards"]);
		// "top" is above the group; then the group; then the two at y 900, left to right.
		expect(pageBlockIds(first)).toEqual(["top", "in1", "in2", "low", "side"]);
		expect(fragmentToMarkdown(first)).toStartWith("[[block:top]](Goal)");

		// The second tab's note joins the library, filed, with its text; the mirror is placed as the block it showed.
		const second = pageFragment(home, docs[1]!.id);
		expect(pageBlockIds(second)).toEqual(["n2", "in2"]);
		expect(getBlock(home, "n2")).toMatchObject({ filed: true });
		expect((getBlock(home, "n2") as { file?: string }).file).toBeUndefined();
		expect(fragmentToMarkdown(home.getXmlFragment(noteFragmentName("n2")))).toContain("Three tiers.");
		expect(getBlock(home, "mir")).toBeNull();
	});

	test("runs once", () => {
		const { home, tabs } = fixture();
		migrateTabsToDocs(home, tabs);
		expect(migrateTabsToDocs(home, tabs)).toEqual([]);
		expect(readDocs(home)).toHaveLength(2);
	});

	test("an empty tab makes no doc: a new workspace's home starts with none", () => {
		const home = new Y.Doc();
		addBlock(home, { id: "frame", type: "container", title: "Project", containerId: "c", slug: "p", x: 0, y: 0 });
		expect(migrateTabsToDocs(home, [{ sheet: null, title: "Overview", doc: home, docId: "ws:w1" }])).toEqual([]);
		expect(readDocs(home)).toEqual([]);
		expect(readSettings(home).docsVersion).toBe(1);
	});
});

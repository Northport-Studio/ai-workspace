import { describe, expect, test } from "bun:test";
import type { Node as PmNode } from "@tiptap/pm/model";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { blockAround, blocksOf, deleteBlock, duplicateBlock, gapsOf, insertBlocks, kindOf, moveBlock, relocate, stepBlock, takeBlock, toggleLinkCard, turnInto, type BlockChange } from "./blocks.ts";

const NOTE = `## Plan

First paragraph.

- one
- two
  - nested
- three

![sketch.png](uploads/sketch.png)

> Quoted.
`;

const doc = (markdown: string) => markdownToNode(markdown);
/** Position of the block whose text starts with `text`; of the item itself for a list item. */
const at = (node: PmNode, text: string): number => {
	const found = blocksOf(node)
		.filter((block) => (block.node.type.name === "noteImage" ? String(block.node.attrs.title) : block.node.textContent).startsWith(text))
		.pop();
	if (!found) throw new Error(`no block starts with "${text}"`);
	return found.pos;
};
/** The gap just before the block that starts with `text`. */
const before = (node: PmNode, text: string): number => {
	const pos = at(node, text);
	// Before the first item of a list is before the list.
	return node.resolve(pos).depth === 1 && node.resolve(pos).index() === 0 ? pos - 1 : pos;
};
const result = (change: BlockChange | null): string => {
	if (!change) throw new Error("nothing changed");
	// Whatever the change, the document stays one the schema accepts and markdown can hold.
	change.tr.doc.check();
	const markdown = nodeToMarkdown(change.tr.doc);
	expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
	return markdown;
};

describe("blocks of a document", () => {
	test("every top-level node is a block, and so is every list item", () => {
		const note = doc(NOTE);
		expect(blocksOf(note).map((block) => `${block.depth}:${block.node.type.name}`)).toEqual(["0:heading", "0:paragraph", "1:listItem", "1:listItem", "2:listItem", "1:listItem", "0:noteImage", "0:blockquote"]);
		// Drop places: around every top-level block, and between the items of a top-level list.
		expect(gapsOf(note).length).toBe(6 + 2);
		expect(blockAround(note, at(note, "nested") + 3)!.node.textContent).toBe("nested");
		expect(kindOf(note, at(note, "one"))).toBe("bulletList");
		expect(kindOf(note, at(note, "sketch"))).toBe(null);
	});

	test("a block is found again after the document was replaced around it", () => {
		const note = doc(NOTE);
		const image = blocksOf(note).find((block) => block.node.type.name === "noteImage")!;
		const changed = result(moveBlock(note, at(note, "First"), note.content.size));
		const again = relocate(doc(changed), image);
		expect(again?.node.attrs.path).toBe("uploads/sketch.png");
		expect(relocate(doc("Only this.\n"), image)).toBe(null);
	});
});

describe("moving blocks", () => {
	test("a paragraph moves above a heading as one change", () => {
		const note = doc(NOTE);
		const moved = moveBlock(note, at(note, "First"), 0);
		expect(result(moved)).toStartWith("First paragraph.\n\n## Plan\n\n- one\n");
		expect(moved!.tr.doc.nodeAt(moved!.pos)!.textContent).toBe("First paragraph.");
	});

	test("dropping a block where it already is changes nothing", () => {
		const note = doc(NOTE);
		const pos = at(note, "First");
		expect(moveBlock(note, pos, pos)).toBe(null);
		expect(moveBlock(note, pos, pos + note.nodeAt(pos)!.nodeSize)).toBe(null);
		// The first item, dropped just above its own list.
		expect(moveBlock(note, at(note, "one"), before(note, "one"))).toBe(null);
	});

	test("a list item reorders inside its list and takes what is nested under it along", () => {
		const note = doc(NOTE);
		expect(result(moveBlock(note, at(note, "two"), before(note, "one")))).toContain("- two\n  - nested\n- one\n- three\n");
		expect(result(moveBlock(note, at(note, "three"), at(note, "two")))).toContain("- one\n- three\n- two\n  - nested\n");
	});

	test("an item dragged out of its list is a list of its own there, and joins a list it lands beside", () => {
		const note = doc(NOTE);
		expect(result(moveBlock(note, at(note, "three"), 0))).toStartWith("- three\n\n## Plan\n\nFirst paragraph.\n\n- one\n- two\n  - nested\n\n![sketch.png]");
		const todo = doc("- [ ] a\n- [x] b\n\nText.\n\n- one\n- two\n");
		// A bullet dropped between to-dos becomes a to-do.
		expect(result(moveBlock(todo, at(todo, "two"), at(todo, "b")))).toBe("- [ ] a\n- [ ] two\n- [x] b\n\nText.\n\n- one\n");
		// The last item leaving takes the list with it; the lists left side by side become one.
		const pair = doc("- a\n\nText.\n\n- b\n");
		expect(result(moveBlock(pair, at(pair, "Text"), 0))).toBe("Text.\n\n- a\n- b\n");
	});

	test("a paragraph or an image dropped between two items splits the list around it", () => {
		const note = doc(NOTE);
		expect(result(moveBlock(note, at(note, "sketch"), at(note, "three")))).toContain("- one\n- two\n  - nested\n\n![sketch.png](uploads/sketch.png)\n\n- three\n\n> Quoted.\n");
		const numbered = doc("1. a\n2. b\n3. c\n\nText.\n");
		expect(result(moveBlock(numbered, at(numbered, "Text"), at(numbered, "c")))).toBe("1. a\n2. b\n\nText.\n\n3. c\n");
	});

	test("Move up and Move down go one place at a time", () => {
		const note = doc("A\n\n- one\n- two\n\nB\n");
		expect(result(stepBlock(note, at(note, "A"), 1))).toBe("- one\n\nA\n\n- two\n\nB\n");
		expect(result(stepBlock(note, at(note, "two"), -1))).toBe("A\n\n- two\n- one\n\nB\n");
		expect(result(stepBlock(note, at(note, "one"), -1))).toBe("- one\n\nA\n\n- two\n\nB\n");
		expect(stepBlock(note, at(note, "A"), -1)).toBe(null);
		expect(stepBlock(note, at(note, "B"), 1)).toBe(null);
		const nested = doc("- a\n  - x\n  - y\n");
		expect(result(stepBlock(nested, at(nested, "y"), -1))).toBe("- a\n  - y\n  - x\n");
		expect(stepBlock(nested, at(nested, "x"), -1)).toBe(null);
	});

	test("taking the only block leaves an empty paragraph, and blocks put into an empty note replace it", () => {
		const one = doc("![a](uploads/a.png)\n");
		const taken = takeBlock(one, 0)!;
		expect(nodeToMarkdown(taken.tr.doc)).toBe("");
		expect(taken.tr.doc.childCount).toBe(1);
		expect(nodeToMarkdown(insertBlocks(taken.tr.doc, 0, taken.nodes)!.tr.doc)).toBe("![a](uploads/a.png)\n");
	});
});

describe("turning a block into another kind", () => {
	test("text ⇄ heading ⇄ list item ⇄ to-do ⇄ quote ⇄ code", () => {
		const note = doc("Hello **there**\n");
		const steps: [Parameters<typeof turnInto>[2], string][] = [
			["heading1", "# Hello **there**\n"],
			["heading3", "### Hello **there**\n"],
			["bulletList", "- Hello **there**\n"],
			["taskList", "- [ ] Hello **there**\n"],
			["orderedList", "1. Hello **there**\n"],
			["blockquote", "> Hello **there**\n"],
			["codeBlock", "```\nHello there\n```\n"],
			["paragraph", "Hello there\n"],
		];
		let current = note;
		for (const [kind, markdown] of steps) {
			const change = turnInto(current, blocksOf(current)[0]!.pos, kind);
			expect(result(change)).toBe(markdown);
			expect(kindOf(change!.tr.doc, change!.pos)).toBe(kind);
			current = change!.tr.doc;
		}
		expect(turnInto(current, 0, "paragraph")).toBe(null);
	});

	test("one item of a list changes alone: the list splits around it", () => {
		const note = doc(NOTE);
		expect(result(turnInto(note, at(note, "two"), "paragraph"))).toContain("- one\n\ntwo\n\n- nested\n- three\n");
		expect(result(turnInto(note, at(note, "two"), "taskList"))).toContain("- one\n\n* [ ] two\n  - nested\n\n- three\n");
		expect(result(turnInto(note, at(note, "one"), "heading2"))).toContain("First paragraph.\n\n## one\n\n- two\n  - nested\n- three\n");
		expect(result(turnInto(note, at(note, "nested"), "paragraph"))).toContain("- two\n\n  nested\n- three\n");
	});

	test("a to-do list item turned into a bullet joins the bullets beside it", () => {
		const note = doc("- a\n\n* [x] b\n\n- c\n");
		expect(result(turnInto(note, at(note, "b"), "bulletList"))).toBe("- a\n- b\n- c\n");
	});

	test("a quote of several paragraphs becomes that many list items; code keeps its lines", () => {
		const quote = doc("> one\n>\n> two\n");
		expect(result(turnInto(quote, 0, "taskList"))).toBe("- [ ] one\n- [ ] two\n");
		const code = doc("```ts\nconst a = 1;\nconst b = 2;\n```\n");
		const text = turnInto(code, 0, "paragraph");
		expect(result(text)).toBe("const a = 1;\\\nconst b = 2;\n");
		expect(result(turnInto(text!.tr.doc, 0, "codeBlock"))).toBe("```\nconst a = 1;\nconst b = 2;\n```\n");
	});

	test("dividers and attachments are not text", () => {
		const note = doc("---\n\n![a](uploads/a.png)\n");
		expect(turnInto(note, 0, "paragraph")).toBe(null);
		expect(turnInto(note, at(note, "a"), "heading1")).toBe(null);
	});
});

describe("duplicate, delete, link cards", () => {
	test("duplicate puts a copy right below; delete removes the block and nothing else", () => {
		const note = doc(NOTE);
		expect(result(duplicateBlock(note, at(note, "sketch")))).toContain("![sketch.png](uploads/sketch.png)\n\n![sketch.png](uploads/sketch.png)\n\n> Quoted.");
		expect(result(duplicateBlock(note, at(note, "two")))).toContain("- one\n- two\n  - nested\n- two\n  - nested\n- three\n");
		expect(result(deleteBlock(note, at(note, "two")))).toContain("- one\n- three\n");
		expect(result(deleteBlock(note, at(note, "sketch")))).toEndWith("- three\n\n> Quoted.\n");
		expect(deleteBlock(note, 3)).toBe(null);
	});

	test("a paragraph that is one web link can be shown as a card and back", () => {
		const note = doc("[Design doc](https://example.com/design)\n");
		const card = toggleLinkCard(note, 0);
		expect(result(card)).toBe('[Design doc](https://example.com/design "card")\n');
		expect(result(toggleLinkCard(card!.tr.doc, 0))).toBe("[Design doc](https://example.com/design)\n");
		expect(toggleLinkCard(doc("Plain text.\n"), 0)).toBe(null);
		expect(toggleLinkCard(doc("[a](https://a.example) and text\n"), 0)).toBe(null);
	});
});

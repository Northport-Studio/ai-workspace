import { describe, expect, test } from "bun:test";
import type { Node as PmNode } from "@tiptap/pm/model";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { blockAround, blocksOf, deleteBlock, duplicateBlock, editTable, gapsOf, insertBlocks, kindOf, moveBlock, moveIntoCards, relocate, stepBlock, tableFromLine, takeBlock, toggleLinkCard, turnInto, type BlockChange } from "./blocks.ts";
import { docLines, docText } from "./preview.ts";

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

describe("tables", () => {
	const TABLE = "Before.\n\n| a | b |\n| --- | --: |\n| 1 | 2 |\n\nAfter.\n";

	test("a table is one block: it moves, duplicates and is deleted whole, and cannot be turned into text", () => {
		const note = doc(TABLE);
		expect(blocksOf(note).map((block) => block.node.type.name)).toEqual(["paragraph", "table", "paragraph"]);
		const pos = blocksOf(note)[1]!.pos;
		expect(kindOf(note, pos)).toBe(null);
		expect(turnInto(note, pos, "paragraph")).toBe(null);
		expect(result(stepBlock(note, pos, -1))).toBe("| a | b |\n| --- | --: |\n| 1 | 2 |\n\nBefore.\n\nAfter.\n");
		expect(result(deleteBlock(note, pos))).toBe("Before.\n\nAfter.\n");
		expect(result(duplicateBlock(note, pos))).toContain("| 1 | 2 |\n\n| a | b |\n");
	});

	test("text turns into a table with the text in its first cell", () => {
		expect(result(turnInto(doc("Name\n"), 0, "table"))).toBe("| Name |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
		// An empty line, as the slash menu leaves it.
		expect(result(turnInto(doc("x\n\n\n"), 0, "table"))).toContain("| x |  |  |\n");
	});

	test("a line typed as a row of pipes becomes the header of a table", () => {
		expect(result(tableFromLine(doc("| Name | Role \\\\| team |\n"), 0))).toBe("| Name | Role \\| team |\n| --- | --- |\n|  |  |\n");
		for (const not of ["Name | Role\n", "| only |\n", "||\n", "- | a | b |\n", "| a | **b** |\n\n"]) {
			const note = doc(not);
			const change = tableFromLine(note, blocksOf(note)[0]!.pos);
			// Marked text is still a row: its letters are what the cells get.
			if (not.includes("**")) expect(result(change)).toBe("| a | b |\n| --- | --- |\n|  |  |\n");
			else expect(change).toBe(null);
		}
	});

	test("rows and columns are added at the end and taken from it; one of each always stays", () => {
		const note = doc(TABLE);
		const pos = blocksOf(note)[1]!.pos;
		const table = (change: BlockChange | null) => result(change).split("\n\n")[1];
		expect(table(editTable(note, pos, "addRow"))).toBe("| a | b |\n| --- | --: |\n| 1 | 2 |\n|  |  |");
		expect(editTable(note, pos, "addRow")!.tr.doc.child(1).child(2).child(1).attrs.align).toBe("right");
		expect(table(editTable(note, pos, "addColumn"))).toBe("| a | b |  |\n| --- | --: | --- |\n| 1 | 2 |  |");
		expect(table(editTable(note, pos, "deleteColumn"))).toBe("| a |\n| --- |\n| 1 |");
		const header = editTable(note, pos, "deleteRow")!;
		expect(table(header)).toBe("| a | b |\n| --- | --: |");
		expect(editTable(header.tr.doc, pos, "deleteRow")).toBe(null);
		const column = editTable(note, pos, "deleteColumn")!;
		expect(editTable(column.tr.doc, pos, "deleteColumn")).toBe(null);
		expect(editTable(note, 0, "addRow")).toBe(null);
	});
});

describe("a document as preview lines", () => {
	test("numbered items keep their number, start and depth; quotes, code, rules and table rows stay what they are", () => {
		const note = doc("# Plan\n\n1. one\n2. two\n   1. nested\n   2. deeper\n\n      more text\n3. three\n\nBetween.\n\n4. four\n5. five\n\n- [x] done\n- [ ] open\n\n* bullet with [[repo:atlas]](northport/atlas)\n\n> Quoted **text**.\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n---\n\n| a | b |\n| --- | --- |\n| 1 |  |\n\n![sketch.png](uploads/sketch.png)\n");
		expect(docLines(note)).toEqual([
			{ kind: "h", text: "Plan" },
			{ kind: "ol", text: "one", depth: 0, number: 1 },
			{ kind: "ol", text: "two", depth: 0, number: 2 },
			{ kind: "ol", text: "nested", depth: 1, number: 1 },
			{ kind: "ol", text: "deeper", depth: 1, number: 2 },
			{ kind: "p", text: "more text", depth: 1 },
			{ kind: "ol", text: "three", depth: 0, number: 3 },
			{ kind: "p", text: "Between." },
			{ kind: "ol", text: "four", depth: 0, number: 4 },
			{ kind: "ol", text: "five", depth: 0, number: 5 },
			{ kind: "todo", text: "done", depth: 0, done: true },
			{ kind: "todo", text: "open", depth: 0, done: false },
			{ kind: "li", text: "bullet with northport/atlas", depth: 0 },
			{ kind: "quote", text: "Quoted text." },
			{ kind: "code", text: "const a = 1;\nconst b = 2;" },
			{ kind: "rule", text: "" },
			{ kind: "row", text: "a · b", cells: ["a", "b"], header: true },
			{ kind: "row", text: "1", cells: ["1", ""] },
			{ kind: "p", text: "sketch.png" },
		]);
		expect(docText(note).slice(0, 3)).toEqual(["Plan", "one", "two"]);
		expect(docText(doc("---\n\n```\n\nx = 1\n```\n"))).toEqual(["x = 1"]);
		expect(docLines(doc(""))).toEqual([]);
	});
});

describe("into a Cards block", () => {
	const PAGE = "Intro.\n\n```cards\n[[block:blk_a]](A)\n[[block:blk_b]](B)\n```\n\n[[block:blk_c]](C)\n\n```cards\n[[block:blk_d]](D)\n```\n";
	const placed = (node: PmNode) => {
		const out: { pos: number; target: string; cards: boolean }[] = [];
		node.descendants((child, pos, parent) => {
			if (child.type.name === "reference") out.push({ pos, target: String(child.attrs.target), cards: parent?.type.name === "cards" });
		});
		return out;
	};
	const cardsAt = (node: PmNode, n: number) => {
		const found: number[] = [];
		node.forEach((child, offset) => child.type.name === "cards" && found.push(offset));
		return found[n]!;
	};
	const of = (node: PmNode, target: string) => placed(node).find((p) => p.target === target)!.pos;

	test("a block on its own goes in among the cards, before the card it was dropped at, and leaves its own place", () => {
		const page = doc(PAGE);
		const change = moveIntoCards(page, of(page, "blk_c"), cardsAt(page, 0), 1);
		expect(result(change)).toBe("Intro.\n\n```cards\n[[block:blk_a]](A)\n[[block:blk_c]](C)\n[[block:blk_b]](B)\n```\n\n```cards\n[[block:blk_d]](D)\n```\n");
		// The moved card is where the change says.
		expect(String(change!.tr.doc.nodeAt(change!.pos)?.attrs.target)).toBe("blk_c");
	});

	test("past the last card it is added at the end; a card of other cards moves across, and its Cards block stays, empty", () => {
		const page = doc(PAGE);
		expect(result(moveIntoCards(page, of(page, "blk_c"), cardsAt(page, 1), 9))).toBe("Intro.\n\n```cards\n[[block:blk_a]](A)\n[[block:blk_b]](B)\n```\n\n```cards\n[[block:blk_d]](D)\n[[block:blk_c]](C)\n```\n");
		const across = moveIntoCards(page, of(page, "blk_d"), cardsAt(page, 0), 0);
		expect(across!.tr.doc.child(3).type.name).toBe("cards");
		expect(across!.tr.doc.child(3).childCount).toBe(0);
		expect(placed(across!.tr.doc).map((p) => p.target)).toEqual(["blk_d", "blk_a", "blk_b", "blk_c"]);
	});

	test("a block the cards already hold is not added twice; within its own cards, text, or no Cards block, nothing happens", () => {
		const page = doc(`${PAGE}\n[[block:blk_a]](A again)\n`);
		const again = placed(page).filter((p) => p.target === "blk_a").pop()!.pos;
		const change = moveIntoCards(page, again, cardsAt(page, 0), 0);
		expect(placed(change!.tr.doc).map((p) => p.target)).toEqual(["blk_a", "blk_b", "blk_c", "blk_d"]);
		expect(moveIntoCards(page, of(page, "blk_b"), cardsAt(page, 0), 0)).toBeNull();
		expect(moveIntoCards(page, 0, cardsAt(page, 0), 0)).toBeNull();
		expect(moveIntoCards(page, of(page, "blk_c"), 0, 0)).toBeNull();
	});
});

import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { soleMention, toggleReferenceCard } from "./blocks.ts";
import { applyMarkdownToFragment, applyNodeToFragment, emptyNoteNode, fragmentToMarkdown, isEmptyNote, fragmentToNode, markdownToNode, nodeToMarkdown, readReference, referencesAsText, titleFromMarkdown, writeReference } from "./markdown.ts";
import { askedInEdit, questionAttrs, questionOf, readQuestion, writeQuestion } from "./question.ts";
import { docSchema, isReferenceTarget, isWorkspacePath, referenceOf } from "./schema.ts";

const types = (markdown: string) => markdownToNode(markdown).toJSON().content.map((node: { type: string }) => node.type);

/** Applies `markdown` to a fragment of one replica and checks a second, live-synced replica materialises the same text and document. */
const syncsToReplica = (name: string, markdown: string) => {
	const a = new Y.Doc();
	const b = new Y.Doc();
	a.on("update", (u) => Y.applyUpdate(b, u));
	applyMarkdownToFragment(a.getXmlFragment(name), markdown);
	expect(fragmentToMarkdown(b.getXmlFragment(name))).toBe(markdown);
	expect(fragmentToNode(b.getXmlFragment(name)).eq(markdownToNode(markdown))).toBe(true);
	return { a, b };
};

const SPEC = `# Bulk select in the asset grid

## Goal

People can select **many assets** and act on them *together*, using \`BulkActionBar\`. See [the thread](https://support.northport.dev/t/4471).

## Acceptance criteria

- [ ] Shift-click selects a range
- [x] Delete moves to Trash with Undo
- [ ] ⌘A selects all visible, Esc clears

## Notes

- Tokens only
  - never raw hex
- Destructive actions offer Undo

1. Read the spec
2. Plan the work

> Keep it calm.

\`\`\`ts
export const x = 1;
\`\`\`

---

Done.
`;

describe("markdown ⇄ document", () => {
	test("a spec survives a round trip unchanged", () => {
		expect(nodeToMarkdown(markdownToNode(SPEC))).toBe(SPEC);
	});

	test("to-dos become task items with their checked state", () => {
		const json = markdownToNode("- [ ] one\n- [x] two\n").toJSON();
		expect(json.content[0].type).toBe("taskList");
		expect(json.content[0].content.map((i: { attrs: { checked: boolean } }) => i.attrs.checked)).toEqual([false, true]);
		// A list that only partly looks like to-dos stays a bullet list.
		expect(markdownToNode("- [ ] one\n- plain\n").toJSON().content[0].type).toBe("bulletList");
	});

	test("a list right after another list stays a list of its own", () => {
		const mixed = "- one\n\n* [ ] two\n\n- three\n\n1. a\n\n1) b\n";
		expect(markdownToNode(mixed).toJSON().content.map((node: { type: string }) => node.type)).toEqual(["bulletList", "taskList", "bulletList", "orderedList", "orderedList"]);
		// Two lists of the same kind get an extra blank line between them; after that the text is stable.
		const written = nodeToMarkdown(markdownToNode(mixed));
		expect(written).toBe("- one\n\n* [ ] two\n\n- three\n\n1. a\n\n\n1) b\n");
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
	});

	test("unsupported syntax is kept as text rather than failing", () => {
		const out = nodeToMarkdown(markdownToNode("![sketch](a.png)\n\n<script>alert(1)</script>\n"));
		expect(out).toContain("sketch");
		expect(out).toContain("script");
	});

	test("an empty document is an empty file", () => {
		expect(nodeToMarkdown(markdownToNode(""))).toBe("");
	});

	test("titles come from the first heading or line", () => {
		expect(titleFromMarkdown(SPEC)).toBe("Bulk select in the asset grid");
		expect(titleFromMarkdown("- [ ] first thing\n")).toBe("first thing");
		expect(titleFromMarkdown("1. first step\n2. second\n")).toBe("first step");
		expect(titleFromMarkdown("4) fourth\n")).toBe("fourth");
		expect(titleFromMarkdown("\n\n")).toBe("Note");
		// A new note's empty title is no title.
		expect(titleFromMarkdown("#\n")).toBe("Note");
		expect(titleFromMarkdown("# \n\nBody\n")).toBe("Body");
		// An attachment or a reference is called by its title.
		expect(titleFromMarkdown("![sketch.png](uploads/sketch.png)\n\nBelow.\n")).toBe("sketch.png");
		expect(titleFromMarkdown("[report.pdf](uploads/report.pdf)\n")).toBe("report.pdf");
		expect(titleFromMarkdown("[[block:blk_1]](Open (really) questions)\n\nBelow.\n")).toBe("Open (really) questions");
		expect(titleFromMarkdown("# Spec for [[repo:atlas]](northport/atlas)\n")).toBe("Spec for northport/atlas");
		expect(isEmptyNote("#\n")).toBe(true);
		expect(isEmptyNote("# \n\n\n")).toBe(true);
		expect(isEmptyNote("# Title\n")).toBe(false);
		const fragment = new Y.Doc().getXmlFragment("note");
		applyNodeToFragment(fragment, emptyNoteNode());
		expect(fragmentToMarkdown(fragment)).toBe("#\n");
		expect(isEmptyNote(fragmentToMarkdown(fragment))).toBe(true);
	});
});

const NOTE = `## Onboarding sketches

First pass, from the workshop.

![sketch.png](uploads/sketch.png)

[report.pdf](uploads/report.pdf "20480 bytes")

[notes.txt](uploads/notes.txt)

[Design doc](https://example.com/design?a=1 "card")

- [ ] Pick one
`;

describe("tables", () => {
	const TABLE = `Before.

| Name | Role | Since |
| --- | :-: | --: |
| Alex | **Design** lead | 2021 |
| Sam |  | 2024 |

After.
`;

	test("a pipe table becomes a table and is written back unchanged", () => {
		const node = markdownToNode(TABLE);
		expect(node.toJSON().content.map((child: { type: string }) => child.type)).toEqual(["paragraph", "table", "paragraph"]);
		const table = node.child(1);
		expect(table.childCount).toBe(3);
		expect([table.child(0).child(0).type.name, table.child(1).child(0).type.name]).toEqual(["tableHeader", "tableCell"]);
		expect(table.child(0).child(1).attrs.align).toBe("center");
		expect(table.child(2).child(2).attrs.align).toBe("right");
		expect(table.child(1).child(1).textContent).toBe("Design lead");
		expect(nodeToMarkdown(node)).toBe(TABLE);
	});

	test("the loose forms of a table read as the same table and are written in the one form", () => {
		const written = "| a | b |\n| --- | --- |\n| 1 | 2 |\n";
		for (const loose of ["a | b\n--|--\n1 | 2\n", "|a|b|\n|---|---|\n|1|2|\n", "| a | b |\r\n|-----|-----|\r\n| 1 | 2 |\r\n"]) expect(nodeToMarkdown(markdownToNode(loose))).toBe(written);
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		// A short row is filled up, a long one cut, as GFM reads them.
		expect(nodeToMarkdown(markdownToNode("| a | b |\n| --- | --- |\n| 1 |\n| 1 | 2 | 3 |\n"))).toBe("| a | b |\n| --- | --- |\n| 1 |  |\n| 1 | 2 |\n");
	});

	test("pipes, code, links and mentions in a cell keep their exact text", () => {
		const markdown = "| a \\| b | `x \\| y` |\n| --- | --- |\n| [the thread](https://example.com/t) | see [[repo:atlas]](northport/atlas) |\n| back\\\\slash | *it* ~~no~~ |\n";
		const node = markdownToNode(markdown);
		const table = node.child(0);
		expect(table.child(0).child(0).textContent).toBe("a | b");
		expect(table.child(0).child(1).textContent).toBe("x | y");
		expect(table.child(0).child(1).firstChild!.firstChild!.marks.map((mark) => mark.type.name)).toEqual(["code"]);
		expect(table.child(1).child(1).firstChild!.child(1).type.name).toBe("mention");
		expect(table.child(2).child(0).textContent).toBe("back\\slash");
		expect(nodeToMarkdown(node)).toBe(markdown);
	});

	test("what a pipe table cannot say is flattened, not lost", () => {
		const { table, tableRow, tableHeader, tableCell, paragraph, hardBreak } = docSchema.nodes;
		const cell = (type: typeof tableCell, attrs: Record<string, unknown> | null, ...content: Parameters<NonNullable<typeof paragraph>["create"]>[1][]) => type!.create(attrs, paragraph!.create(null, content.flat() as never));
		// No header row, a merged cell and a line break inside a cell.
		const node = docSchema.topNodeType.create(null, [
			table!.create(null, [
				tableRow!.create(null, [cell(tableCell, { colspan: 2 }, docSchema.text("wide"))]),
				tableRow!.create(null, [cell(tableCell, null, [docSchema.text("one"), hardBreak!.create(), docSchema.text("two")]), cell(tableHeader, null, docSchema.text("b"))]),
			]),
		]);
		const written = nodeToMarkdown(node);
		expect(written).toBe("| wide |  |\n| --- | --- |\n| one two | b |\n");
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
	});

	test("a table inside a list item or a quote stays a table", () => {
		for (const markdown of ["- item\n\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n", "> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n"]) {
			let tables = 0;
			markdownToNode(markdown).descendants((child) => void (tables += child.type.name === "table" ? 1 : 0));
			expect(tables).toBe(1);
			expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		}
	});

	test("lines with pipes that are no table stay text", () => {
		for (const markdown of ["a | b\n", "| a | b |\n", "| a | b |\n| 1 | 2 |\n"]) {
			const node = markdownToNode(markdown);
			expect(node.toJSON().content.map((child: { type: string }) => child.type)).toEqual(["paragraph"]);
			expect(markdownToNode(nodeToMarkdown(node)).textContent).toBe(node.textContent);
		}
	});

	test("a table syncs to another replica and materialises to the same markdown there", () => {
		const { a, b } = syncsToReplica("note", TABLE);
		// A row added to the file changes the table in place.
		const more = TABLE.replace("| Sam |  | 2024 |\n", "| Sam |  | 2024 |\n| Kim | Ops | 2025 |\n");
		applyMarkdownToFragment(a.getXmlFragment("note"), more);
		expect(fragmentToMarkdown(b.getXmlFragment("note"))).toBe(more);
	});
});

describe("bare links and underline", () => {
	const hrefs = (markdown: string): string[] => {
		const out: string[] = [];
		markdownToNode(markdown).descendants((child) => {
			for (const mark of child.marks) if (mark.type.name === "link") out.push(`${child.text}→${String(mark.attrs.href)}`);
		});
		return out;
	};

	test("a bare web address is a link and is written back as it was typed", () => {
		const markdown = "See https://example.com/a_b?x=1 and http://localhost:3000/x.\n";
		expect(hrefs(markdown)).toEqual(["https://example.com/a_b?x=1→https://example.com/a_b?x=1", "http://localhost:3000/x→http://localhost:3000/x"]);
		expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		// Only an address: a host name or an e-mail address alone stays text.
		expect(hrefs("Mail a@example.com or open example.com today\n")).toEqual([]);
	});

	test("a link that does not read back as the same bare address keeps the long form", () => {
		for (const markdown of ["[https://example.com/a](https://example.com/b)\n", "x[https://example.com/a](https://example.com/a)y\n", "[https://example.com/a\\*b\\*](https://example.com/a*b*)\n", "[the thread](https://example.com/t)\n"]) {
			const written = nodeToMarkdown(markdownToNode(markdown));
			expect(written).toBe(markdown);
			expect(hrefs(written)).toEqual(hrefs(markdown));
		}
	});

	test("an address that is not a link in the document does not become one in the file", () => {
		const { paragraph } = docSchema.nodes;
		for (const text of ["See https://example.com/a_b today", "mailto:a@example.com", "//example.com/x and ftp://example.com/y.", "https://example.com"]) {
			const node = docSchema.topNodeType.create(null, paragraph!.create(null, docSchema.text(text)));
			const written = nodeToMarkdown(node);
			expect(hrefs(written)).toEqual([]);
			expect(markdownToNode(written).textContent).toBe(text);
			expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		}
	});

	test("an address in code is not a link", () => {
		expect(hrefs("`https://example.com`\n\n```\nhttps://example.com\n```\n")).toEqual([]);
	});

	test("underline from an older document is written as plain text and nothing makes a new one", () => {
		const node = docSchema.topNodeType.create(null, docSchema.nodes.paragraph!.create(null, [docSchema.text("under", [docSchema.marks.underline!.create()]), docSchema.text(" line")]));
		expect(nodeToMarkdown(node)).toBe("under line\n");
		// The collaborative document still reads it: an unknown mark would drop the text.
		const doc = new Y.Doc();
		applyNodeToFragment(doc.getXmlFragment("note"), node);
		expect(fragmentToMarkdown(doc.getXmlFragment("note"))).toBe("under line\n");
		expect(docSchema.marks.underline!.spec.parseDOM ?? []).toEqual([]);
	});
});

describe("attachments in a note", () => {
	const first = (markdown: string) => markdownToNode(markdown).toJSON().content[0];

	test("images, files and link cards are blocks in document order and survive a round trip", () => {
		expect(types(NOTE)).toEqual(["heading", "paragraph", "noteImage", "noteFile", "noteFile", "noteLink", "taskList"]);
		const json = markdownToNode(NOTE).toJSON().content;
		expect(json[2].attrs).toEqual({ path: "uploads/sketch.png", title: "sketch.png" });
		expect(json[3].attrs).toEqual({ path: "uploads/report.pdf", title: "report.pdf", size: 20480 });
		expect(json[4].attrs).toEqual({ path: "uploads/notes.txt", title: "notes.txt", size: null });
		expect(json[5].attrs).toEqual({ url: "https://example.com/design?a=1", title: "Design doc" });
		expect(nodeToMarkdown(markdownToNode(NOTE))).toBe(NOTE);
	});

	test("names with spaces, brackets, markup and other scripts keep their exact path and title", () => {
		const cases = [
			{ path: "uploads/my file (1).png", title: "my file (1).png" },
			{ path: "uploads/50%_off [draft].png", title: "*50%* off [draft]" },
			{ path: "uploads/säge-図.png", title: "säge 図" },
			{ path: "uploads/a%20b.png", title: "" },
		];
		for (const attrs of cases) {
			for (const type of ["noteImage", "noteFile"] as const) {
				const doc = docSchema.node("doc", null, [docSchema.node(type, attrs)]);
				const again = markdownToNode(nodeToMarkdown(doc)).firstChild!;
				expect(again.type.name).toBe(type);
				expect({ path: again.attrs.path, title: again.attrs.title }).toEqual(attrs);
			}
		}
		const card = docSchema.node("doc", null, [docSchema.node("noteLink", { url: "https://example.com/a(b)?q=x y", title: "A [card]" })]);
		const read = markdownToNode(nodeToMarkdown(card)).firstChild!;
		expect(read.type.name).toBe("noteLink");
		expect(read.attrs).toEqual({ url: "https://example.com/a%28b%29?q=x%20y", title: "A [card]" });
		expect(nodeToMarkdown(markdownToNode(nodeToMarkdown(card)))).toBe(nodeToMarkdown(card));
	});

	test("a path that leaves the workspace, or is really a URL, never becomes an attachment", () => {
		for (const bad of ["../secret.png", "uploads/../../etc/passwd", "/etc/passwd", "uploads//x.png", "./x.png", "https://example.com/x.png", "//example.com/x.png", "data:image/png;base64,AAAA", "mailto:a@b.co", "#top", "?q=1"]) {
			expect(types(`![x](${bad})\n`)).toEqual(["paragraph"]);
			expect(types(`[x](${bad})\n`)).toEqual(["paragraph"]);
			expect(isWorkspacePath(bad)).toBe(false);
		}
		// Percent-encoding does not smuggle a segment past the check: the path is judged after decoding.
		for (const bad of ["%2e%2e/secret.png", "uploads/%2e%2e/x", "a%5Cb.png", "%2Fetc/passwd", "uploads/a%00b.png"]) {
			expect(types(`![x](${bad})\n`)).toEqual(["paragraph"]);
			expect(types(`[x](${bad})\n`)).toEqual(["paragraph"]);
		}
		for (const bad of ["", "a\u0000b", "uploads/..", 7, null, undefined]) expect(isWorkspacePath(bad)).toBe(false);
		expect(isWorkspacePath("uploads/sketch.png")).toBe(true);
		// A card only opens web addresses.
		expect(types('[x](uploads/a.pdf "card")\n')).toEqual(["paragraph"]);
		expect(types('[x](ftp://example.com/a "card")\n')).toEqual(["paragraph"]);
	});

	test("only a whole line of its own at the top level is an attachment; anything else stays text", () => {
		// Inside a sentence, a list or a quote.
		expect(types("See ![x](uploads/a.png) here\n")).toEqual(["paragraph"]);
		expect(nodeToMarkdown(markdownToNode("See ![x](uploads/a.png) here\n"))).toContain("uploads/a.png");
		expect(first("- ![x](uploads/a.png)\n").content[0].content[0].type).toBe("paragraph");
		expect(first("> [x](uploads/a.pdf)\n").content[0].type).toBe("paragraph");
		// A web link alone on a line is an ordinary paragraph with a link, and reads back as written.
		expect(types("[the thread](https://example.com/t/1)\n")).toEqual(["paragraph"]);
		expect(nodeToMarkdown(markdownToNode("[the thread](https://example.com/t/1)\n"))).toBe("[the thread](https://example.com/t/1)\n");
		// Two links, or a link with text beside it.
		expect(types("[a](uploads/a.pdf) [b](uploads/b.pdf)\n")).toEqual(["paragraph"]);
		expect(types("[a](uploads/a.pdf) and more\n")).toEqual(["paragraph"]);
		// Titles other than the two the forms use.
		expect(types('[a](uploads/a.pdf "something")\n')).toEqual(["paragraph"]);
		expect(types('![a](uploads/a.png "caption")\n')).toEqual(["paragraph"]);
	});

	test("the schema keeps attachments out of lists and quotes", () => {
		const image = docSchema.node("noteImage", { path: "uploads/a.png", title: "a" });
		expect(docSchema.nodes.blockquote!.validContent(docSchema.node("doc", null, [image]).content)).toBe(false);
		expect(docSchema.nodes.listItem!.validContent(docSchema.node("doc", null, [docSchema.node("paragraph"), image]).content)).toBe(false);
		expect(docSchema.nodes.doc!.validContent(docSchema.node("doc", null, [image]).content)).toBe(true);
	});
});

const REFS = `# Bulk select in [[repo:atlas]](northport/atlas)

[[image:uploads/sketch.png]](Sketch of the grid)

[[file:uploads/brief.pdf]](brief.pdf)

[[link:https://example.com/design?a=1]](Design doc)

[[block:blk_8fK2-x_]](Open questions)

[[repo:design-system]](northport/design-system)

Reuse the bar from [[repo:atlas]](northport/atlas), as drawn in [[image:uploads/sketch.png]](the sketch), **not** [[block:blk_8fK2-x_]](that note).

- [ ] Works in [[repo:atlas]](northport/atlas)
- [x] [[file:uploads/brief.pdf]](brief.pdf) is covered

> See [[link:https://example.com/t/1]](the thread).
`;

describe("references", () => {
	const refs = (markdown: string) => {
		const out: { type: string; kind: string; target: string; title: string }[] = [];
		markdownToNode(markdown).descendants((node) => {
			if (node.type.name === "reference" || node.type.name === "mention") out.push({ type: node.type.name, kind: node.attrs.kind, target: node.attrs.target, title: node.attrs.title });
		});
		return out;
	};

	test("alone on a line a reference is a card, inside text a mention; both survive a round trip unchanged", () => {
		expect(types(REFS)).toEqual(["heading", "reference", "reference", "reference", "reference", "reference", "paragraph", "taskList", "blockquote"]);
		expect(refs(REFS)).toEqual([
			{ type: "mention", kind: "repo", target: "atlas", title: "northport/atlas" },
			{ type: "reference", kind: "image", target: "uploads/sketch.png", title: "Sketch of the grid" },
			{ type: "reference", kind: "file", target: "uploads/brief.pdf", title: "brief.pdf" },
			{ type: "reference", kind: "link", target: "https://example.com/design?a=1", title: "Design doc" },
			{ type: "reference", kind: "block", target: "blk_8fK2-x_", title: "Open questions" },
			{ type: "reference", kind: "repo", target: "design-system", title: "northport/design-system" },
			{ type: "mention", kind: "repo", target: "atlas", title: "northport/atlas" },
			{ type: "mention", kind: "image", target: "uploads/sketch.png", title: "the sketch" },
			{ type: "mention", kind: "block", target: "blk_8fK2-x_", title: "that note" },
			{ type: "mention", kind: "repo", target: "atlas", title: "northport/atlas" },
			{ type: "mention", kind: "file", target: "uploads/brief.pdf", title: "brief.pdf" },
			{ type: "mention", kind: "link", target: "https://example.com/t/1", title: "the thread" },
		]);
		expect(nodeToMarkdown(markdownToNode(REFS))).toBe(REFS);
		// Ticked criteria are still counted the way the runner and the agent count them.
		expect(markdownToNode(REFS).toJSON().content[7].content.map((item: { attrs: { checked: boolean } }) => item.attrs.checked)).toEqual([false, true]);
	});

	test("labels and paths with brackets, backslashes, spaces and other scripts keep their exact text", () => {
		const cases = [
			{ kind: "image", target: "uploads/my file (1).png", title: "Sketch (v2) of the grid" },
			{ kind: "file", target: "uploads/50%_off [draft]].pdf", title: "odd ) bracket" },
			{ kind: "file", target: "uploads/säge-図.pdf", title: "säge ( 図" },
			{ kind: "block", target: "blk_1", title: "C:\\dir\\(x) *not bold* [[repo:a]](b) `code`" },
			{ kind: "block", target: "blk_1", title: "ends with a backslash \\" },
			{ kind: "repo", target: "atlas.web_2", title: "" },
			{ kind: "code", target: "gymtrack/apps/app/src/app.css", title: "app.css" },
			{ kind: "code", target: "gymtrack/apps/app/src/lib/design/tokens.ts#L3-9", title: "tokens.ts" },
			{ kind: "code", target: "gymtrack/docs/my notes (1).md#L12", title: "" },
			{ kind: "link", target: "https://example.com/a?q=1&b=%5Bx%5D#top", title: "A [card]" },
		] as const;
		for (const attrs of cases) {
			for (const type of ["reference", "mention"] as const) {
				const node = docSchema.node(type, attrs);
				const doc = docSchema.node("doc", null, [type === "reference" ? node : docSchema.node("paragraph", null, [docSchema.text("See "), node, docSchema.text(" (here).")])]);
				const written = nodeToMarkdown(doc);
				const again = markdownToNode(written);
				expect(refs(written)).toEqual([{ type, ...attrs }]);
				expect(nodeToMarkdown(again)).toBe(written);
				expect(again.eq(doc)).toBe(true);
			}
		}
		// A web address is written so that nothing in it can end the form early; it reads back in that spelling.
		const link = docSchema.node("doc", null, [docSchema.node("reference", { kind: "link", target: "https://example.com/a(b)?q=[x]\\y", title: "t" })]);
		expect(nodeToMarkdown(link)).toBe("[[link:https://example.com/a%28b%29?q=%5Bx%5D%5Cy]](t)\n");
		expect(nodeToMarkdown(markdownToNode(nodeToMarkdown(link)))).toBe(nodeToMarkdown(link));
	});

	test("a path written as it is, with brackets and parentheses, is a reference; it is saved encoded and stays stable", () => {
		const target = "ai-workspace/apps/web/src/routes/(app)/[org]/w/[workspace]/c/[container]/+page.svelte#L262-277";
		const raw = `[[code:${target}]](+page.svelte)`;
		expect(readReference(raw)).toEqual({ ref: { kind: "code", target, title: "+page.svelte" }, length: raw.length });
		// Alone on a line it is a card, inside a sentence a chip.
		expect(refs(`${raw}\n`)).toEqual([{ type: "reference", kind: "code", target, title: "+page.svelte" }]);
		expect(refs(`See ${raw} for the page.\n`)).toEqual([{ type: "mention", kind: "code", target, title: "+page.svelte" }]);
		// The writer percent-encodes, and what it wrote reads back as the same reference: text → document → text settles after one save.
		const written = nodeToMarkdown(markdownToNode(`See ${raw} for the page.\n`));
		expect(written).toBe("See [[code:ai-workspace/apps/web/src/routes/%28app%29/%5Borg%5D/w/%5Bworkspace%5D/c/%5Bcontainer%5D/+page.svelte#L262-277]](+page.svelte) for the page.\n");
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		expect(refs(written)).toEqual(refs(`See ${raw} for the page.\n`));
		expect(referencesAsText(`a ${raw} b`)).toBe("a +page.svelte b");
		// Files and images take the same paths.
		expect(readReference("[[file:uploads/notes [draft] (2).md]](notes)")).toBeNull();
		expect(readReference("[[file:uploads/[draft]/a(1).md]](notes)")?.ref).toEqual({ kind: "file", target: "uploads/[draft]/a(1).md", title: "notes" });
		// The other kinds have no brackets in their target, and two references in one line stay two.
		expect(readReference("[[repo:atlas]]x]](y)")).toBeNull();
		expect(refs("[[repo:atlas]](a) and [[code:atlas/src/[id].ts]](b)\n").map((r) => r.target)).toEqual(["atlas", "atlas/src/[id].ts"]);
	});

	test("a target that is not allowed, an unknown kind or an open label stays literal text and never becomes a link", () => {
		const bad = [
			"[[image:../secret.png]](x)",
			"[[file:/etc/passwd]](x)",
			"[[file:uploads/%2e%2e/x]](x)",
			"[[image:https://example.com/x.png]](x)",
			"[[file:uploads//x]](x)",
			"[[link:javascript:alert(1)]](x)",
			"[[link:ftp://example.com/a]](x)",
			"[[link:uploads/a.pdf]](x)",
			"[[block:../../etc]](x)",
			"[[block:a.b]](x)",
			`[[block:${"a".repeat(65)}]](x)`,
			"[[repo:Atlas]](x)",
			"[[repo:..]](x)",
			"[[repo:a/b]](x)",
			"[[code:../x]](x)",
			"[[code:Gym/x.ts]](x)",
			"[[code:gym]](x)",
			"[[code:gym/../etc/passwd]](x)",
			"[[code:gym/a.ts#L0]](x)",
			"[[code:gym/a.ts#L9-3]](x)",
			"[[repo:.git]](x)",
			"[[note:blk_1]](x)",
			"[[IMAGE:uploads/a.png]](x)",
			"[[repo:atlas]](never closed",
			"[[repo:atlas]](one ( too many)",
			"[[repo:atlas]] (x)",
			"[[repo:atlas]]",
			"[[repo: atlas]](x)",
		];
		for (const line of bad) {
			for (const markdown of [`${line}\n`, `See ${line} here\n`]) {
				expect(refs(markdown)).toEqual([]);
				const node = markdownToNode(markdown);
				expect(types(markdown)).toEqual(["paragraph"]);
				let linked = false;
				node.descendants((child) => void (linked ||= child.marks.some((mark) => mark.type.name === "link")));
				expect(linked).toBe(false);
				expect(node.textContent).toBe(markdown.trim());
				// What is written back reads as the same text again.
				const written = nodeToMarkdown(node);
				expect(markdownToNode(written).textContent).toBe(markdown.trim());
				expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
			}
		}
		expect(readReference("[[repo:atlas]](a\nb)")).toBeNull();
		for (const [kind, target] of [["image", "../x"], ["file", ""], ["link", "data:text/html,x"], ["block", "a b"], ["repo", "a..b"], ["nope", "x"], ["repo", 7]] as const) {
			expect(isReferenceTarget(kind, target)).toBe(false);
			expect(writeReference({ kind, target, title: "t" })).toBeNull();
		}
		// A node that holds such a target anyway (written by a tampered browser) is written as its label, as text.
		const forged = docSchema.node("doc", null, [docSchema.node("reference", { kind: "file", target: "../../etc/passwd", title: "[[file:uploads/a]](a)" }), docSchema.node("paragraph", null, [docSchema.node("mention", { kind: "repo", target: "../x", title: "x" })])]);
		expect(referenceOf(forged.firstChild!)).toBeNull();
		expect(refs(nodeToMarkdown(forged))).toEqual([]);
		expect(nodeToMarkdown(forged)).not.toContain("etc/passwd");
	});

	test("another doc is referenced by its id, as a card or inside text, and survives a round trip", () => {
		const page = "[[doc:doc_k2m9xq]](Design 2: Avoid and craft)\n\nAs [[doc:doc_k2m9xq]](the design doc) says.\n";
		expect(refs(page)).toEqual([
			{ type: "reference", kind: "doc", target: "doc_k2m9xq", title: "Design 2: Avoid and craft" },
			{ type: "mention", kind: "doc", target: "doc_k2m9xq", title: "the design doc" },
		]);
		expect(nodeToMarkdown(markdownToNode(page))).toBe(page);
		for (const target of ["doc_x", "blk_abcdefg", "doc_ABCDEFG", "doc_abc/../x", "../doc_abcdefg"]) {
			expect(isReferenceTarget("doc", target)).toBe(false);
			expect(refs(`[[doc:${target}]](x)\n`)).toEqual([]);
		}
	});

	test("a run and a hosted app are referenced by their ids, as a live card or inside text, and survive a round trip", () => {
		const page = "[[run:run_7f2k]](Nightly tests)\n\n[[app:app_3x9]](Shed site)\n\nSee [[run:run_7f2k]](the run).\n";
		expect(refs(page)).toEqual([
			{ type: "reference", kind: "run", target: "run_7f2k", title: "Nightly tests" },
			{ type: "reference", kind: "app", target: "app_3x9", title: "Shed site" },
			{ type: "mention", kind: "run", target: "run_7f2k", title: "the run" },
		]);
		expect(nodeToMarkdown(markdownToNode(page))).toBe(page);
		for (const target of ["", "run/../x", "a b"]) {
			expect(isReferenceTarget("run", target)).toBe(false);
			expect(isReferenceTarget("app", target)).toBe(false);
		}
	});

	test("a canvas is referenced by its sheet id, as a card or inside text; it starts folded and survives a round trip", () => {
		const page = "## Evidence\n\n[[canvas:sht_9f2k1x]](Checkout flow)\n\nThe [[canvas:sht_9f2k1x]](canvas) groups the excerpts.\n";
		expect(refs(page)).toEqual([
			{ type: "reference", kind: "canvas", target: "sht_9f2k1x", title: "Checkout flow" },
			{ type: "mention", kind: "canvas", target: "sht_9f2k1x", title: "canvas" },
		]);
		const card = markdownToNode(page).child(1);
		expect(card.attrs.expanded).toBe(false);
		expect(nodeToMarkdown(markdownToNode(page))).toBe(page);
		// Expanding it is the node's own state; the file says the same.
		const expanded = markdownToNode(page).copy(markdownToNode(page).content.replaceChild(1, card.type.create({ ...card.attrs, expanded: true })));
		expect(nodeToMarkdown(expanded)).toBe(page);
		for (const target of ["../sht_x", "sht x", ""]) expect(refs(`[[canvas:${target}]](x)\n`)).toEqual([]);
	});

	test("ordinary links, images and code are left alone", () => {
		expect(refs("[the thread](https://example.com/t/1) and [[1]](https://example.com/2)\n")).toEqual([]);
		expect(refs("`[[repo:atlas]](x)`\n\n```\n[[repo:atlas]](x)\n```\n")).toEqual([]);
		expect(refs("\\[\\[repo:atlas\\]\\](x)\n")).toEqual([]);
		// Typed by hand into a paragraph it is text, and is written so that it stays text.
		const typed = docSchema.node("doc", null, [docSchema.node("paragraph", null, [docSchema.text("[[repo:atlas]](x)")])]);
		expect(refs(nodeToMarkdown(typed))).toEqual([]);
		expect(markdownToNode(nodeToMarkdown(typed)).eq(typed)).toBe(true);
	});

	test("a card is only a block of the document itself; a card can be shown inline and back", () => {
		const card = docSchema.node("reference", { kind: "repo", target: "atlas", title: "northport/atlas" });
		expect(docSchema.nodes.blockquote!.validContent(docSchema.node("doc", null, [card]).content)).toBe(false);
		expect(docSchema.nodes.doc!.validContent(docSchema.node("doc", null, [card]).content)).toBe(true);
		const doc = docSchema.node("doc", null, [docSchema.node("paragraph", null, [docSchema.text("Above")]), card]);
		const inline = toggleReferenceCard(doc, 7)!;
		expect(inline.tr.doc.child(1).type.name).toBe("paragraph");
		expect(soleMention(inline.tr.doc.child(1))).toEqual({ kind: "repo", target: "atlas", title: "northport/atlas" });
		const back = toggleReferenceCard(inline.tr.doc, 7)!;
		expect(back.tr.doc.eq(doc)).toBe(true);
		// Text beside the mention: it is a sentence, not a card.
		expect(toggleReferenceCard(markdownToNode("See [[repo:atlas]](a)\n"), 0)).toBeNull();
		// Both forms are the same line of markdown, and that line reads as the card.
		expect(nodeToMarkdown(inline.tr.doc)).toBe(nodeToMarkdown(doc));
		expect(markdownToNode(nodeToMarkdown(inline.tr.doc)).eq(doc)).toBe(true);
	});

	test("previews read a reference as its label", () => {
		expect(referencesAsText("a [[repo:atlas]]() b [[nope:x]](y) [[image:uploads/a.png]](pic \\) x)")).toBe("a atlas b [[nope:x]](y) pic ) x");
	});

	test("a mention inside bold text is a plain mention, as it is in the collaborative document; references sync to another replica unchanged", () => {
		const written = nodeToMarkdown(markdownToNode("**see [[repo:atlas]](a) now**\n"));
		expect(written).toBe("**see** [[repo:atlas]](a) **now**\n");
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		syncsToReplica("spec", written);
		syncsToReplica("spec", REFS);
	});
});

describe("questions in a doc", () => {
	const ASKED = "```question\nid: q-research\nchat: chat_7f1c\nof: 2 of 2\nWhere should research live?\n- Under the board, next to projects | screens.md does this today\n- Under the doc that started it\n- Both: under the doc, and listed on the board\n```";
	const PAGE = `# Rethinking the board\n\n## Open questions\n\nFiles move into the doc.\n\n${ASKED}\n\nAfter it.\n`;

	test("a question fence is a question block and survives a round trip unchanged", () => {
		expect(types(PAGE)).toEqual(["heading", "heading", "paragraph", "question", "paragraph"]);
		const node = markdownToNode(PAGE).child(3);
		expect(questionOf(node.attrs)).toEqual({
			id: "q-research",
			chat: "chat_7f1c",
			of: "2 of 2",
			question: "Where should research live?",
			options: [
				{ label: "Under the board, next to projects", hint: "screens.md does this today" },
				{ label: "Under the doc that started it", hint: "" },
				{ label: "Both: under the doc, and listed on the board", hint: "" },
			],
		});
		expect(node.textContent).toBe("");
		expect(nodeToMarkdown(markdownToNode(PAGE))).toBe(PAGE);
		// `of` may be left out.
		const one = "```question\nid: q1\nchat: c1\nPick one?\n- A\n- B\n```\n";
		expect(nodeToMarkdown(markdownToNode(one))).toBe(one);
	});

	test("a picked question is the paragraph of the pick, marked with the question, and is written back as the fence with its answer", () => {
		const picked = `${ASKED.slice(0, -4)}\nanswer: Under the doc that started it\nat: 2026-10-14T09:30:00.000Z\n\`\`\``;
		const page = `## Open questions\n\n${picked}\n`;
		const doc = markdownToNode(page);
		expect(types(page)).toEqual(["heading", "paragraph"]);
		const paragraph = doc.child(1);
		expect(paragraph.textContent).toBe("Under the doc that started it");
		const mark = paragraph.firstChild!.marks.find((m) => m.type.name === "answered")!;
		expect(mark.attrs.at).toBe("2026-10-14T09:30:00.000Z");
		expect(questionOf(mark.attrs)?.question).toBe("Where should research live?");
		expect(nodeToMarkdown(doc)).toBe(page);
		// Written in the editor: the pick in place of the question, then the question back in place of the pick.
		const question = questionOf(markdownToNode(PAGE).child(3).attrs)!;
		const answered = docSchema.text("Something else entirely", [docSchema.marks.answered!.create({ ...questionAttrs(question), at: "" })]);
		const edited = docSchema.node("doc", null, [docSchema.node("paragraph", null, [answered])]);
		expect(nodeToMarkdown(edited)).toBe(`${writeQuestion({ ...question, answer: "Something else entirely" })}\n`);
		expect(markdownToNode(nodeToMarkdown(edited)).eq(edited)).toBe(true);
		// Typed after, beside or in bold, it is a paragraph like any other: the text stays, the question goes.
		const mixed = docSchema.node("doc", null, [docSchema.node("paragraph", null, [answered, docSchema.text(" and more")])]);
		expect(nodeToMarkdown(mixed)).toBe("Something else entirely and more\n");
	});

	test("a question fence that does not read as one stays a code block, as it was written", () => {
		const bad = [
			"id: q1\nchat: c1\nNo options?",
			"id: q1\nchat: c1\n- An option before the question\nQuestion?",
			"chat: c1\nNo id?\n- A",
			"id: q1\nNo chat?\n- A",
			"id: q 1\nchat: c1\nBad id?\n- A",
			"id: q1\nchat: ../c1\nBad chat?\n- A",
			"id: q1\nid: q2\nchat: c1\nTwo ids?\n- A",
			"id: q1\nchat: c1\nof: two of two\nBad count?\n- A",
			"id: q1\nchat: c1\nTwo\nquestions?\n- A",
			"id: q1\nchat: c1\nSame option twice?\n- A\n- A",
			"id: q1\nchat: c1\nEmpty option?\n- | only a hint",
			"id: q1\nchat: c1\nWhen, but no answer?\n- A\nat: 2026-10-14T09:30:00.000Z",
			"id: q1\nchat: c1\nBad time?\n- A\nanswer: A\nat: yesterday",
			"id: q1\nchat: c1\nEmpty answer?\n- A\nanswer:",
		];
		for (const body of bad) {
			const markdown = `\`\`\`question\n${body}\n\`\`\`\n`;
			expect(readQuestion(body)).toBeNull();
			expect(types(markdown)).toEqual(["codeBlock"]);
			expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		}
		// Only at the top level of the doc.
		expect(types(`> ${ASKED.split("\n").join("\n> ")}\n`)).toEqual(["blockquote"]);
		// A node someone tampered with is written as its words, never as a fence that reads differently.
		const forged = docSchema.node("doc", null, [docSchema.node("question", { id: "q1", chat: "c1", question: "Line one\nid: q2", options: "A" })]);
		expect(questionOf(forged.firstChild!.attrs)).toBeNull();
		expect(types(nodeToMarkdown(forged))).toEqual(["paragraph"]);
	});

	test("backticks inside a question get a longer fence", () => {
		const question = { id: "q1", chat: "c1", of: "", question: "Keep the ```cards``` fence?", options: [{ label: "Yes", hint: "" }, { label: "No", hint: "" }] };
		const written = writeQuestion(question);
		expect(written.startsWith("````question\n")).toBe(true);
		expect(questionOf(markdownToNode(`${written}\n`).firstChild!.attrs)).toEqual(question);
	});

	test("a question and a pick sync to another replica and materialise to the same markdown there", () => {
		syncsToReplica("page:doc_abcdefg", `## Decided\n\n${ASKED.slice(0, -4)}\nanswer: Under the board, next to projects\n\`\`\`\n\n${PAGE}`);
	});

	test("an edit that adds question fences is told apart, with the section they went into", () => {
		const edit = JSON.stringify({ file_path: "docs/rethinking.md", old_string: "## Open questions\n", new_string: `## Open questions\n\n${ASKED}\n\n${ASKED.replace("q-research", "q-files")}\n` });
		expect(askedInEdit(edit)).toEqual({ count: 2, section: "Open questions" });
		expect(askedInEdit(JSON.stringify({ file_path: "docs/a.md", content: `# A\n\n${ASKED}\n` }))).toEqual({ count: 1, section: "A" });
		// Cut short, it is still read; a patch counts what it adds.
		expect(askedInEdit(edit.slice(0, 200))).toEqual({ count: 1, section: "Open questions" });
		expect(askedInEdit(`*** Update File: docs/a.md\n@@\n ## Open questions\n+${ASKED.split("\n").join("\n+")}\n`)).toEqual({ count: 1, section: "" });
		// Moving a question, or editing around one, asks nothing.
		expect(askedInEdit(JSON.stringify({ old_string: ASKED, new_string: `Text.\n\n${ASKED}` }))).toBeNull();
		expect(askedInEdit(JSON.stringify({ old_string: "a", new_string: "b" }))).toBeNull();
	});
});

describe("fragments", () => {
	test("a note with attachments syncs to another replica and reads back the same there", () => {
		const { a, b } = syncsToReplica("note:blk_1", NOTE);
		// Writing a document node (a block moved between notes) changes only what differs.
		const node = fragmentToNode(a.getXmlFragment("note:blk_1"));
		let bytes = 0;
		a.on("update", (u: Uint8Array) => (bytes += u.length));
		applyNodeToFragment(a.getXmlFragment("note:blk_1"), node.copy(node.content.cut(0, node.content.size - node.lastChild!.nodeSize)));
		expect(fragmentToMarkdown(b.getXmlFragment("note:blk_1"))).toBe(NOTE.replace("\n- [ ] Pick one\n", ""));
		expect(bytes).toBeLessThan(120);
		// A fragment nothing was written to reads as an empty document.
		expect(fragmentToNode(new Y.Doc().getXmlFragment("note:new")).childCount).toBe(1);
	});

	test("markdown applied to a fragment reads back the same, and syncs to another replica", () => {
		const { a } = syncsToReplica("spec", SPEC);
		expect(fragmentToMarkdown(a.getXmlFragment("spec"))).toBe(SPEC);
	});

	test("re-applying edited markdown changes only what differs", () => {
		const doc = new Y.Doc();
		const fragment = doc.getXmlFragment("note:blk_1");
		applyMarkdownToFragment(fragment, "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n");
		let updates = 0;
		let bytes = 0;
		doc.on("update", (u: Uint8Array) => {
			updates++;
			bytes += u.length;
		});
		applyMarkdownToFragment(fragment, "# Title\n\nFirst paragraph.\n\nSecond paragraph, edited.\n");
		expect(fragmentToMarkdown(fragment)).toBe("# Title\n\nFirst paragraph.\n\nSecond paragraph, edited.\n");
		expect(updates).toBe(1);
		expect(bytes).toBeLessThan(200);
		// Applying the same text again is a no-op.
		applyMarkdownToFragment(fragment, "# Title\n\nFirst paragraph.\n\nSecond paragraph, edited.\n");
		expect(updates).toBe(1);
	});
});

describe("refs fence: a group of references", () => {
	const md = "Before\n\n```refs\n[[pr:atlas::445]](#445 Right-click context menu)\n[[repo:atlas]](northport/atlas)\n[[issue:atlas::447]](#447 Sidebar loses fold state)\n```\n\nAfter";

	test("reads as one refgroup of references, and writes back the same", () => {
		const node = markdownToNode(md);
		const group = node.content.child(1);
		expect(group.type.name).toBe("refgroup");
		expect(group.childCount).toBe(3);
		expect(group.child(0).attrs).toMatchObject({ kind: "pr", target: "atlas::445", title: "#445 Right-click context menu" });
		expect(group.child(2).attrs).toMatchObject({ kind: "issue", target: "atlas::447" });
		expect(nodeToMarkdown(node).trimEnd()).toBe(md);
		expect(markdownToNode(nodeToMarkdown(node)).eq(node)).toBe(true);
	});

	test("a refs fence with a line that is not a reference stays a code block", () => {
		const node = markdownToNode("```refs\n[[repo:atlas]](atlas)\nnot a reference\n```");
		expect(node.content.child(0).type.name).toBe("codeBlock");
	});
});

describe("callouts: a quote whose first line is its tone", () => {
	test("each tone reads as a callout and writes back as written", () => {
		for (const tone of ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"]) {
			const markdown = `> [!${tone}]\n> Mind the **gap**.\n`;
			const node = markdownToNode(markdown);
			const callout = node.content.child(0);
			expect(callout.type.name).toBe("callout");
			expect(callout.attrs.tone).toBe(tone.toLowerCase());
			expect(callout.textContent).toBe("Mind the gap.");
			expect(nodeToMarkdown(node)).toBe(markdown);
		}
	});

	test("a callout holds lists and paragraphs, and keeps them", () => {
		const markdown = "> [!TIP]\n> One\n>\n> - a\n> - b\n";
		expect(types(markdown)).toEqual(["callout"]);
		expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		syncsToReplica("callout", markdown);
	});

	test("a lower-case marker is read, and written in capitals", () => {
		expect(nodeToMarkdown(markdownToNode("> [!warning]\n> Hot"))).toBe("> [!WARNING]\n> Hot\n");
	});

	test("an empty callout keeps an empty paragraph", () => {
		const node = markdownToNode("> [!NOTE]");
		expect(node.content.child(0).type.name).toBe("callout");
		expect(node.content.child(0).childCount).toBe(1);
	});

	test("a plain quote, or an unknown tone, stays a quote", () => {
		expect(types("> plain")).toEqual(["blockquote"]);
		expect(types("> [!DANGER]\n> no such tone")).toEqual(["blockquote"]);
		expect(types("> see [!NOTE] later")).toEqual(["blockquote"]);
	});

	test("an object of the registry is a reference by its obj_ id, as a card or a mention", () => {
		const card = "[[object:obj_abc123]](Ship the shed)\n";
		expect(types(card)).toEqual(["reference"]);
		expect(nodeToMarkdown(markdownToNode(card))).toBe(card);
		const mention = "See [[object:obj_run_9]](Nightly run) today\n";
		expect(nodeToMarkdown(markdownToNode(mention))).toBe(mention);
		expect(isReferenceTarget("object", "obj_abc123")).toBe(true);
		expect(isReferenceTarget("object", "doc_abc")).toBe(false);
		expect(isReferenceTarget("object", "obj_../x")).toBe(false);
	});

	test("a callout inside a list item round-trips", () => {
		const markdown = "- item\n\n  > [!CAUTION]\n  > nested\n";
		expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
	});
});

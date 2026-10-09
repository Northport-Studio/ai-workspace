import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { soleMention, toggleReferenceCard } from "./blocks.ts";
import { applyMarkdownToFragment, applyNodeToFragment, emptyNoteNode, fragmentToMarkdown, isEmptyNote, fragmentToNode, markdownToNode, nodeToMarkdown, readReference, referencesAsText, titleFromMarkdown, writeReference } from "./markdown.ts";
import { docSchema, isReferenceTarget, isWorkspacePath, referenceOf } from "./schema.ts";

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
		const a = new Y.Doc();
		const b = new Y.Doc();
		applyMarkdownToFragment(a.getXmlFragment("note"), TABLE);
		Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
		expect(fragmentToMarkdown(b.getXmlFragment("note"))).toBe(TABLE);
		// A row added to the file changes the table in place.
		const more = TABLE.replace("| Sam |  | 2024 |\n", "| Sam |  | 2024 |\n| Kim | Ops | 2025 |\n");
		applyMarkdownToFragment(a.getXmlFragment("note"), more);
		Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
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
	const types = (markdown: string) => markdownToNode(markdown).toJSON().content.map((node: { type: string }) => node.type);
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

	test("an attachment is called by its title", () => {
		expect(titleFromMarkdown("![sketch.png](uploads/sketch.png)\n\nBelow.\n")).toBe("sketch.png");
		expect(titleFromMarkdown("[report.pdf](uploads/report.pdf)\n")).toBe("report.pdf");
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
	const types = (markdown: string) => markdownToNode(markdown).toJSON().content.map((node: { type: string }) => node.type);
	const refs = (markdown: string) => {
		const out: { type: string; kind: string; target: string; title: string }[] = [];
		markdownToNode(markdown).descendants((node) => {
			if (node.type.name === "reference" || node.type.name === "mention") out.push({ type: node.type.name, ...(node.attrs as { kind: string; target: string; title: string }) });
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

	test("ordinary links, images and code are left alone", () => {
		expect(refs("[the thread](https://example.com/t/1) and [[1]](https://example.com/2)\n")).toEqual([]);
		expect(nodeToMarkdown(markdownToNode("[the thread](https://example.com/t/1)\n"))).toBe("[the thread](https://example.com/t/1)\n");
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

	test("titles and previews read a reference as its label", () => {
		expect(titleFromMarkdown("[[block:blk_1]](Open (really) questions)\n\nBelow.\n")).toBe("Open (really) questions");
		expect(titleFromMarkdown("# Spec for [[repo:atlas]](northport/atlas)\n")).toBe("Spec for northport/atlas");
		expect(referencesAsText("a [[repo:atlas]]() b [[nope:x]](y) [[image:uploads/a.png]](pic \\) x)")).toBe("a atlas b [[nope:x]](y) pic ) x");
	});

	test("a mention inside bold text is a plain mention, as it is in the collaborative document", () => {
		const written = nodeToMarkdown(markdownToNode("**see [[repo:atlas]](a) now**\n"));
		expect(written).toBe("**see** [[repo:atlas]](a) **now**\n");
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		const doc = new Y.Doc();
		applyMarkdownToFragment(doc.getXmlFragment("spec"), written);
		expect(fragmentToMarkdown(doc.getXmlFragment("spec"))).toBe(written);
	});

	test("a spec with references syncs to another replica and materialises to the same markdown there", () => {
		const a = new Y.Doc();
		const b = new Y.Doc();
		a.on("update", (u) => Y.applyUpdate(b, u));
		applyMarkdownToFragment(a.getXmlFragment("spec"), REFS);
		expect(fragmentToMarkdown(b.getXmlFragment("spec"))).toBe(REFS);
		expect(fragmentToNode(b.getXmlFragment("spec")).eq(markdownToNode(REFS))).toBe(true);
	});
});

describe("fragments", () => {
	test("a note with attachments syncs to another replica and reads back the same there", () => {
		const a = new Y.Doc();
		const b = new Y.Doc();
		a.on("update", (u) => Y.applyUpdate(b, u));
		applyMarkdownToFragment(a.getXmlFragment("note:blk_1"), NOTE);
		expect(fragmentToMarkdown(b.getXmlFragment("note:blk_1"))).toBe(NOTE);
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
		const a = new Y.Doc();
		const b = new Y.Doc();
		a.on("update", (u) => Y.applyUpdate(b, u));
		applyMarkdownToFragment(a.getXmlFragment("spec"), SPEC);
		expect(fragmentToMarkdown(a.getXmlFragment("spec"))).toBe(SPEC);
		expect(fragmentToMarkdown(b.getXmlFragment("spec"))).toBe(SPEC);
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

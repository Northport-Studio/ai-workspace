import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment, applyNodeToFragment, fragmentToMarkdown, fragmentToNode, markdownToNode, nodeToMarkdown, titleFromMarkdown } from "./markdown.ts";
import { docSchema, isWorkspacePath } from "./schema.ts";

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
		expect(titleFromMarkdown("\n\n")).toBe("Note");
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

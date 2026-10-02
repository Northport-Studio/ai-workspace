import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { applyMarkdownToFragment, fragmentToMarkdown, markdownToNode, nodeToMarkdown, titleFromMarkdown } from "./markdown.ts";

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

describe("fragments", () => {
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

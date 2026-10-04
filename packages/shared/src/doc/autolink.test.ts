import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { docExtensions, isBareLink, unlinkedKey } from "./schema.ts";

/** A headless editor (no DOM) with the schema and plugins notes are edited with. */
function editor(): Editor {
	const e = new Editor({ element: null, extensions: docExtensions(), content: { type: "doc", content: [{ type: "paragraph" }] } });
	// Plugins are installed when an editor is mounted; without a DOM the test installs them itself.
	e.view.updateState(e.state.reconfigure({ plugins: e.extensionManager.plugins }));
	return e;
}

/** Types text the way a keyboard does: one character per transaction. */
function type(e: Editor, text: string): void {
	for (const c of text) e.commands.command(({ tr }) => !!tr.insertText(c));
}

const links = (e: Editor): string[] => {
	const found: string[] = [];
	e.state.doc.descendants((node) => {
		const mark = node.marks.find((m) => m.type.name === "link");
		if (mark && node.text) found.push(node.text);
	});
	return found;
};

/** What the Link button does on a linked selection (`linkPressed` in RichEditor.svelte). */
function unlink(e: Editor): void {
	e.chain()
		.extendMarkRange("link")
		.command(({ tr }) => {
			tr.setMeta(unlinkedKey, { from: tr.selection.from, to: tr.selection.to });
			return true;
		})
		.unsetLink()
		.run();
}

describe("autolink in notes", () => {
	test("only an address written with its scheme is a bare link", () => {
		for (const text of ["https://example.com", "http://a.io/b?c=1", "mailto:a@b.co"]) expect(isBareLink(text)).toBe(true);
		for (const text of ["spec.md", "example.com", "readme.txt", "www.example.com", "a@b.co", "https://"]) expect(isBareLink(text)).toBe(false);
	});

	test("typing a file name or a bare domain leaves plain text", () => {
		const e = editor();
		type(e, "see spec.md and example.com and readme.txt ");
		expect(links(e)).toEqual([]);
		e.destroy();
	});

	test("typing an address with its scheme makes a link", () => {
		const e = editor();
		type(e, "see https://example.com ");
		expect(links(e)).toEqual(["https://example.com"]);
		e.destroy();
	});

	test("a link removed with Unlink is not linked again by a space or more text, and is text after a reload", () => {
		const e = editor();
		type(e, "https://example.com ");
		expect(links(e)).toEqual(["https://example.com"]);
		// The caret goes into the link, Unlink, then back to the end.
		e.commands.setTextSelection(5);
		unlink(e);
		expect(links(e)).toEqual([]);
		e.commands.setTextSelection(e.state.doc.content.size - 1);
		type(e, " more text ");
		expect(links(e)).toEqual([]);
		// Typing right behind the address, then a space, is the case autolink looks at.
		e.commands.setTextSelection(1 + "https://example.com".length);
		type(e, "/path ");
		expect(links(e)).toEqual([]);
		// Another address typed later is still linked.
		e.commands.setTextSelection(e.state.doc.content.size - 1);
		type(e, "https://other.example ");
		expect(links(e)).toEqual(["https://other.example"]);

		// Saved and read back, the document has the links the editor showed.
		const written = nodeToMarkdown(e.state.doc);
		const again = markdownToNode(written);
		const read: string[] = [];
		again.descendants((node) => {
			if (node.marks.some((m) => m.type.name === "link") && node.text) read.push(node.text);
		});
		expect(read).toEqual(["https://other.example"]);
		expect(again.textContent).toBe(e.state.doc.textContent.trimEnd());
		e.destroy();
	});

	test("a link set by hand over an unlinked address stays", () => {
		const e = editor();
		type(e, "https://example.com ");
		e.commands.setTextSelection(5);
		unlink(e);
		e.commands.setTextSelection({ from: 1, to: 1 + "https://example.com".length });
		e.commands.setLink({ href: "https://example.com" });
		e.commands.setTextSelection(e.state.doc.content.size - 1);
		type(e, "and on ");
		expect(links(e)).toEqual(["https://example.com"]);
		e.destroy();
	});
});

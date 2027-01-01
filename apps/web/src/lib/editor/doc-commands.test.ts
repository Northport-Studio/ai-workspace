// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { docExtensions, markdownToNode, nodeToMarkdown } from "@yard/shared/doc";
import { BLOCK_COMMANDS, blockCommandAt, DOC_COMMANDS, DOC_SHORTCUTS, docEditorState, isDocCommandActive, runDocCommand, type DocCommandId } from "./doc-commands.ts";

/** A headless editor (no DOM) holding `markdown`, with plugins installed as a mounted one has them. */
function editor(markdown = "Hello world"): Editor {
	const e = new Editor({ element: null, extensions: docExtensions(), content: markdownToNode(markdown).toJSON() });
	e.view.updateState(e.state.reconfigure({ plugins: e.extensionManager.plugins }));
	return e;
}

/** Selects the first occurrence of `text`. */
function select(e: Editor, text: string): void {
	let from = -1;
	e.state.doc.descendants((node, pos) => {
		if (from >= 0 || !node.isText) return from < 0;
		const at = node.text!.indexOf(text);
		if (at >= 0) from = pos + at;
		return false;
	});
	if (from < 0) throw new Error(`no ${text}`);
	e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, from + text.length)));
}

/** Puts the caret inside the first occurrence of `text`. */
function caret(e: Editor, text: string): void {
	select(e, text);
	e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, e.state.selection.from + 1)));
}

const md = (e: Editor): string => nodeToMarkdown(e.state.doc);
const run = (e: Editor, id: DocCommandId, arg?: string) => runDocCommand(e, id, arg, false);

describe("marks", () => {
	const cases: [DocCommandId, string][] = [
		["bold", "Hello **world**\n"],
		["italic", "Hello *world*\n"],
		["strike", "Hello ~~world~~\n"],
		["code", "Hello `world`\n"],
	];
	for (const [id, written] of cases) {
		test(`${id} toggles on the selection and back off, and reads as active`, () => {
			const e = editor();
			select(e, "world");
			expect(run(e, id)).toBe(true);
			expect(md(e)).toBe(written);
			expect(isDocCommandActive(e, id)).toBe(true);
			expect(docEditorState(e).active.has(id)).toBe(true);
			run(e, id);
			expect(md(e)).toBe("Hello world\n");
			expect(isDocCommandActive(e, id)).toBe(false);
		});
	}

	test("link sets an address on the selection, and an empty one takes it away", () => {
		const e = editor();
		select(e, "world");
		expect(run(e, "link", "https://example.com")).toBe(true);
		expect(md(e)).toBe("Hello [world](https://example.com)\n");
		expect(isDocCommandActive(e, "link")).toBe(true);
		run(e, "link", "");
		expect(md(e)).toBe("Hello world\n");
	});
});

describe("blocks", () => {
	const cases: [DocCommandId, string][] = [
		["heading1", "# Hello world\n"],
		["heading2", "## Hello world\n"],
		["heading3", "### Hello world\n"],
		["bulletList", "- Hello world\n"],
		["orderedList", "1. Hello world\n"],
		["taskList", "- [ ] Hello world\n"],
		["blockquote", "> Hello world\n"],
		["callout", "> [!NOTE]\n> Hello world\n"],
		["codeBlock", "```\nHello world\n```\n"],
	];
	for (const [id, written] of cases) {
		test(`${id} turns the line into it, the picker names it, and the markdown round-trips`, () => {
			const e = editor();
			caret(e, "world");
			expect(run(e, id)).toBe(true);
			expect(md(e)).toBe(written);
			expect(blockCommandAt(e)).toBe(id as (typeof BLOCK_COMMANDS)[number]);
			expect(nodeToMarkdown(markdownToNode(md(e)))).toBe(written);
		});
	}

	test("paragraph turns a heading back into text", () => {
		const e = editor("# Title");
		caret(e, "Title");
		run(e, "paragraph");
		expect(md(e)).toBe("Title\n");
		expect(blockCommandAt(e)).toBe("paragraph");
		expect(isDocCommandActive(e, "paragraph")).toBe(true);
	});

	test("a callout takes a tone, changes it, and comes off again", () => {
		const e = editor();
		caret(e, "world");
		run(e, "callout", "warning");
		expect(md(e)).toBe("> [!WARNING]\n> Hello world\n");
		expect(docEditorState(e).tone).toBe("warning");
		run(e, "callout", "tip");
		expect(md(e)).toBe("> [!TIP]\n> Hello world\n");
		run(e, "callout");
		expect(md(e)).toBe("Hello world\n");
		expect(docEditorState(e).tone).toBe(null);
	});

	test("a list inside a callout is named as the list", () => {
		const e = editor("> [!NOTE]\n> - one\n");
		caret(e, "one");
		expect(blockCommandAt(e)).toBe("bulletList");
		expect(isDocCommandActive(e, "callout")).toBe(true);
	});

	test("a code block takes a language, and changes it in place", () => {
		const e = editor();
		caret(e, "world");
		run(e, "codeBlock", "ts");
		expect(md(e)).toBe("```ts\nHello world\n```\n");
		expect(docEditorState(e).language).toBe("ts");
		run(e, "codeBlock", "python");
		expect(md(e)).toBe("```python\nHello world\n```\n");
		run(e, "codeBlock", "");
		expect(md(e)).toBe("```\nHello world\n```\n");
		expect(docEditorState(e).language).toBe("");
	});
});

describe("inserts and history", () => {
	test("table puts a 3 by 3 table with a header row, once", () => {
		const e = editor();
		caret(e, "world");
		expect(run(e, "table")).toBe(true);
		const table = e.state.doc.content.content.find((node) => node.type.name === "table")!;
		expect(table.childCount).toBe(3);
		expect(table.firstChild!.firstChild!.type.name).toBe("tableHeader");
		expect(isDocCommandActive(e, "table")).toBe(true);
		expect(run(e, "table")).toBe(false);
		expect(md(e)).toContain("| --- | --- | --- |");
	});

	test("divider puts a rule", () => {
		const e = editor();
		caret(e, "world");
		expect(run(e, "divider")).toBe(true);
		expect(md(e)).toContain("---");
	});

	test("undo and redo do nothing without the collaborative history", () => {
		const e = editor();
		expect(run(e, "undo")).toBe(false);
		expect(run(e, "redo")).toBe(false);
	});

	test("nothing runs in a read-only editor", () => {
		const e = editor();
		select(e, "world");
		e.setEditable(false, false);
		for (const command of DOC_COMMANDS) expect(run(e, command.id, command.id === "link" ? "https://example.com" : undefined)).toBe(false);
		expect(md(e)).toBe("Hello world\n");
	});
});

describe("the shortcut sheet", () => {
	test("lists every command that has a shortcut, once", () => {
		const listed = DOC_SHORTCUTS.flatMap((group) => group.rows.map((row) => row.label));
		for (const command of DOC_COMMANDS) if (command.shortcut && command.group !== "history") expect(listed).toContain(command.label);
		expect(new Set(DOC_SHORTCUTS.map((group) => group.group)).size).toBe(DOC_SHORTCUTS.length);
	});
});

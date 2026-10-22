import { describe, expect, test } from "bun:test";
import { addBlock, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { contextOf } from "./context-testing.ts";

const CANVAS = "sht_c1";

describe("a canvas given as chat context", () => {
	test("is one thing: its blocks are what it depends on, listed under it, and one chip for the canvas", async () => {
		const canvas = new Y.Doc();
		addBlock(canvas, { type: "link", x: 0, y: 0, title: "Lexical", url: "https://lexical.dev" });
		addBlock(canvas, { type: "link", x: 0, y: 0, title: "Slate", url: "https://slatejs.org" });
		const { context } = await contextOf(new Map([[null, new Y.Doc()], [CANVAS, canvas]]), { extra: [{ kind: "canvas", id: CANVAS, label: "Moodboard" }], names: { [CANVAS]: "Moodboard" } });
		expect(context.refs).toEqual([{ id: CANVAS, type: "canvas", title: "Moodboard" }]);
		expect(context.lines[0]).toBe("- CANVAS “Moodboard”");
		expect(context.lines.filter((l) => l.startsWith("  - LINK"))).toHaveLength(2);
		expect(context.lines.join("\n")).toContain("“Lexical”");
		expect(context.lines.join("\n")).toContain("https://lexical.dev");
	});

	test("tells the items it links from the workspace as the items themselves, read from where they are", async () => {
		const workspace = new Y.Doc();
		const note = addBlock(workspace, { type: "note", x: 0, y: 0, title: "Pricing ideas" });
		applyMarkdownToFragment(workspace.getXmlFragment(noteFragmentName(note.id)), "# Pricing ideas\n\nThree tiers.\n", "test");
		const canvas = new Y.Doc();
		addBlock(canvas, { type: "mirror", x: 0, y: 0, w: 280, source: { doc: "ws:w1", block: note.id } });
		const { context, plan } = await contextOf(new Map([[null, workspace], [CANVAS, canvas]]), { extra: [{ kind: "canvas", id: CANVAS, label: "Pricing" }] });
		expect(context.lines.join("\n")).toContain(`NOTE “Pricing ideas” [block ${note.id}] — canvas/${note.id}.md`);
		expect(plan.files.map((f) => f.path)).toContain(`canvas/${note.id}.md`);
		// The text is not inlined: the agent reads the file.
		expect(context.lines.join("\n")).not.toContain("Three tiers.");
	});

	test("an empty canvas gives only itself", async () => {
		const { context } = await contextOf(new Map([[null, new Y.Doc()], [CANVAS, new Y.Doc()]]), { extra: [{ kind: "canvas", id: CANVAS, label: "Empty" }] });
		expect(context.lines).toEqual(["- CANVAS “Empty”"]);
	});
});

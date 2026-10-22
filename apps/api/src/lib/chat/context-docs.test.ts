import { describe, expect, test } from "bun:test";
import { addBlock, addDoc, docFilePrefix, pageFragment, placeInDoc } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { docSections } from "./context.ts";
import { contextOf, one, told } from "./context-testing.ts";
import { parseDocNames } from "../sheets.ts";

const PAGE = ["Why we compare editors.", "", "## Options", "", "Three of them.", "", "### Tiptap", "", "Built on ProseMirror.", "", "## Decision", "", "Pick one.", "", "```md", "## Not a heading", "```", "", "# Appendix", "", "Links."].join("\n");

describe("a doc's sections", () => {
	test("a heading brings what follows it up to the next heading of its level or higher, subsections included", () => {
		expect(docSections(PAGE, ["Options"])).toBe("## Options\n\nThree of them.\n\n### Tiptap\n\nBuilt on ProseMirror.");
		expect(docSections(PAGE, ["tiptap"])).toBe("### Tiptap\n\nBuilt on ProseMirror.");
		// A heading inside fenced code is no heading: the section runs on past it.
		expect(docSections(PAGE, ["Decision"])).toBe("## Decision\n\nPick one.\n\n```md\n## Not a heading\n```");
	});

	test("parts asked for twice, or one inside another, are given once and in document order", () => {
		expect(docSections(PAGE, ["Appendix", "Tiptap", "Options"])).toBe("## Options\n\nThree of them.\n\n### Tiptap\n\nBuilt on ProseMirror.\n\n# Appendix\n\nLinks.");
		expect(docSections(PAGE, ["Nowhere"])).toBe("");
		expect(docSections(PAGE, [])).toBe("");
	});
});

/** A board with one doc that places a note in one section and two links as cards in another. */
function board() {
	const doc = new Y.Doc();
	const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Tiptap notes", filed: true });
	const a = addBlock(doc, { type: "link", x: 0, y: 0, title: "Lexical", url: "https://lexical.dev" });
	const b = addBlock(doc, { type: "link", x: 0, y: 0, title: "Slate", url: "https://slatejs.org" });
	const loose = addBlock(doc, { type: "link", x: 0, y: 0, title: "Unplaced", url: "https://example.com" });
	const meta = addDoc(doc, { title: "Editors compared" });
	applyMarkdownToFragment(pageFragment(doc, meta.id), "Intro.\n\n## Tiptap\n\nNotes:\n\n## Others\n\nThe rest.\n", "test");
	placeInDoc(doc, meta.id, [note.id], { afterHeading: "Tiptap" });
	placeInDoc(doc, meta.id, [a.id, b.id], { afterHeading: "Others" });
	return { doc, meta, note, a, b, loose };
}

const docRef = (id: string, parts?: string[]) => ({ kind: "doc" as const, id, scope: { sheetId: null }, ...(parts ? { parts } : {}) });

describe("docs given as chat context", () => {
	test("a whole doc gives its file and every block it places, each under it", async () => {
		const { doc, meta, note, a, b } = board();
		const { context, plan } = await contextOf(one(doc), { extra: [docRef(meta.id)] });
		expect(context.refs).toEqual([{ id: meta.id, type: "doc", title: "Editors compared" }]);
		expect(plan.files[0]!.path).toBe(`docs/${docFilePrefix(meta.id)}-editors-compared.md`);
		expect(context.lines[0]).toBe(`- DOC “Editors compared” [doc ${meta.id}] — docs/${docFilePrefix(meta.id)}-editors-compared.md`);
		expect([note.id, a.id, b.id].map(told(context.lines))).toEqual([true, true, true]);
		expect(context.lines.filter((l) => l.startsWith("  - ")).length).toBe(3);
		// The page is not inlined: the agent reads the file.
		expect(context.lines.join("\n")).not.toContain("Intro.");
	});

	test("sections give only the blocks placed in them, and say which parts were meant", async () => {
		const { doc, meta, note, a, b } = board();
		const { context } = await contextOf(one(doc), { extra: [docRef(meta.id, ["Others"])] });
		expect(context.lines[0]).toContain("only these parts: Others");
		expect([note.id, a.id, b.id].map(told(context.lines))).toEqual([false, true, true]);
	});

	test("the blocks a doc places join the context once; a doc that is not there is said to be gone", async () => {
		const { doc, meta, note, a, loose } = board();
		const { context } = await contextOf(one(doc), { picked: [note.id], extra: [docRef(meta.id)] });
		expect(context.lines.filter((line) => line.includes(`[block ${note.id}]`))).toHaveLength(1);
		expect(told(context.lines)(a.id)).toBe(true);
		expect(told(context.lines)(loose.id)).toBe(false);
		// Blocks of the tab the message came from carry no tab.
		expect(context.refs.every((ref) => ref.sheetId === undefined)).toBe(true);
		const gone = await contextOf(one(doc), { extra: [docRef("doc_nothere00")] });
		expect(gone.context.lines).toEqual(["- DOC “doc_nothere00” [doc doc_nothere00]"]);
	});

	test("a doc's dependencies are followed all the way: a doc it references, and what that one places", async () => {
		const { doc, meta, note } = board();
		const outer = addDoc(doc, { title: "Roadmap" });
		applyMarkdownToFragment(pageFragment(doc, outer.id), `See [[doc:${meta.id}]](Editors compared).\n`, "test");
		const { context, plan } = await contextOf(one(doc), { extra: [docRef(outer.id)] });
		expect(context.lines[0]).toStartWith("- DOC “Roadmap”");
		expect(context.lines[1]).toStartWith("  - DOC “Editors compared”");
		expect(context.lines.find((l) => l.includes(note.id))).toStartWith("    - NOTE");
		expect(plan.files.find((f) => f.entity.id === note.id)?.via?.id).toBe(meta.id);
	});
});

describe("what a doc mentions in its text", () => {
	test("a repository named in the text is its checkout; a mentioned block comes too, and only the sections asked for count", async () => {
		const doc = new Y.Doc();
		addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rep_atlas", slug: "atlas" });
		const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Sketch notes", filed: true });
		const meta = addDoc(doc, { title: "Bulk select" });
		applyMarkdownToFragment(pageFragment(doc, meta.id), `Build it in [[repo:atlas]](northport/atlas).\n\n## Design\n\nAs in [[block:${note.id}]](sketch notes) and [[repo:nowhere]](missing).\n`, "test");
		const repos = [{ repoId: "rep_atlas", slug: "atlas" }];
		const whole = await contextOf(one(doc), { extra: [docRef(meta.id)], repos });
		expect(whole.context.repos).toEqual(["atlas"]);
		expect(told(whole.context.lines)(note.id)).toBe(true);
		const design = await contextOf(one(doc), { extra: [docRef(meta.id, ["Design"])], repos });
		expect(design.context.repos).toEqual([]);
		expect(told(design.context.lines)(note.id)).toBe(true);
	});
});

describe("suggested doc names", () => {
	test("numbering, bullets, quotes and repeats are taken off; at most three, each at most 60 characters", () => {
		expect(parseDocNames('1. "Editors compared"\n2) Picking an editor.\n- **Editor research**\n4. Editors Compared\n5. Fifth')).toEqual(["Editors compared", "Picking an editor", "Editor research"]);
		expect(parseDocNames("\n\n  \n")).toEqual([]);
		expect(parseDocNames("x".repeat(80))[0]).toHaveLength(60);
	});
});

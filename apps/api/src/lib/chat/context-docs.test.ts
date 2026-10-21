import { describe, expect, test } from "bun:test";
import { addBlock, addDoc, docFilePrefix, pageFragment, placeInDoc } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { addContext, buildContext, docContext, docSections } from "./context.ts";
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

describe("docs given as chat context", () => {
	test("a whole doc gives its title and page, its file, and every block it places", () => {
		const { doc, meta, note, a, b } = board();
		const got = docContext(doc, [{ docId: meta.id, whole: true }], "sheets/sht_x/");
		expect(got.refs).toEqual([{ id: meta.id, type: "doc", title: "Editors compared" }]);
		expect(got.notes[0]!.path).toBe(`sheets/sht_x/docs/${docFilePrefix(meta.id)}-editors-compared.md`);
		expect(got.notes[0]!.text.startsWith("# Editors compared\n\nIntro.")).toBe(true);
		expect(got.notes[0]!.text).toContain(`[[block:${note.id}]]`);
		expect(got.blockIds).toEqual([note.id, a.id, b.id]);
	});

	test("sections give only those parts, and only the blocks placed in them", () => {
		const { doc, meta, note, a, b } = board();
		const got = docContext(doc, [{ docId: meta.id, whole: false, sections: ["Others"] }]);
		expect(got.notes[0]!.text).toContain("## Others");
		expect(got.notes[0]!.text).not.toContain("## Tiptap");
		expect(got.notes[0]!.text).not.toContain("Intro.");
		expect(got.notes[0]!.title).toBe("Editors compared (only: Others)");
		expect(got.blockIds).toEqual([a.id, b.id]);
		expect(got.blockIds).not.toContain(note.id);
	});

	test("the blocks a doc places join the context once; a doc not on the board gives nothing", () => {
		const { doc, meta, note, a, loose } = board();
		expect(docContext(doc, [{ docId: "doc_nothere00", whole: true }])).toEqual({ refs: [], notes: [], blockIds: [] });
		const context = buildContext(doc, [note.id], (slug) => `repos/${slug}`);
		const docs = docContext(doc, [{ docId: meta.id, whole: true }]);
		addContext(context, buildContext(doc, docs.blockIds, (slug) => `repos/${slug}`), undefined);
		const tagged = context.lines.filter((line) => line.includes("[block "));
		expect(tagged.filter((line) => line.includes(note.id))).toHaveLength(1);
		expect(tagged.some((line) => line.includes(a.id))).toBe(true);
		expect(tagged.some((line) => line.includes(loose.id))).toBe(false);
		// Blocks of the tab the message came from carry no tab.
		expect(context.refs.every((ref) => ref.sheetId === undefined)).toBe(true);
	});
});

describe("what a doc mentions in its text", () => {
	test("a repository named in the text brings its repo block, as one dragged into the doc does; a mentioned block comes too", () => {
		const doc = new Y.Doc();
		const repo = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: "rep_atlas", slug: "atlas" });
		const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Sketch notes", filed: true });
		const meta = addDoc(doc, { title: "Bulk select" });
		applyMarkdownToFragment(pageFragment(doc, meta.id), `Build it in [[repo:atlas]](northport/atlas).\n\n## Design\n\nAs in [[block:${note.id}]](sketch notes) and [[repo:nowhere]](missing).\n`, "test");
		expect(docContext(doc, [{ docId: meta.id, whole: true }]).blockIds).toEqual([repo.id, note.id]);
		expect(docContext(doc, [{ docId: meta.id, whole: false, sections: ["Design"] }]).blockIds).toEqual([note.id]);
		const context = buildContext(doc, docContext(doc, [{ docId: meta.id, whole: true }]).blockIds, (slug) => `repos/${slug}`);
		expect(context.lines.some((line) => line.includes(repo.id))).toBe(true);
	});
});

describe("suggested doc names", () => {
	test("numbering, bullets, quotes and repeats are taken off; at most three, each at most 60 characters", () => {
		expect(parseDocNames('1. "Editors compared"\n2) Picking an editor.\n- **Editor research**\n4. Editors Compared\n5. Fifth')).toEqual(["Editors compared", "Picking an editor", "Editor research"]);
		expect(parseDocNames("\n\n  \n")).toEqual([]);
		expect(parseDocNames("x".repeat(80))[0]).toHaveLength(60);
	});
});

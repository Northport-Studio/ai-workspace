import { expect, test } from "bun:test";
import { addBlock, addDoc, connectBlocks, noteFragmentName, pageFragment, readBlocks, readDocs, readEdges } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";
import { copyInto } from "./docs-merge.ts";

/** What `mergeTab` reads from a document of docs before it copies it. */
function held(doc: Y.Doc) {
	const docs = readDocs(doc);
	return {
		keepsDocs: true,
		blocks: readBlocks(doc),
		notes: new Map(readBlocks(doc).filter((b) => b.type === "note").map((b) => [b.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))])),
		docs,
		pages: new Map(docs.map((d) => [d.id, fragmentToMarkdown(pageFragment(doc, d.id))])),
		edges: readEdges(doc),
	};
}

test("copying a document of docs into the workspace's keeps every id, comes after its own docs, and copies nothing twice", () => {
	const source = new Y.Doc();
	const note = addBlock(source, { type: "note", x: 0, y: 0, title: "Editors" });
	applyMarkdownToFragment(source.getXmlFragment(noteFragmentName(note.id)), "# Editors\n\nTiptap.\n", "t");
	const proto = addBlock(source, { type: "prototype", x: 300, y: 0, title: "Grid", request: { what: "Grid" } });
	connectBlocks(source, proto.id, note.id);
	const doc = addDoc(source, { title: "Editors compared" });
	applyMarkdownToFragment(pageFragment(source, doc.id), `Intro\n\n[[block:${note.id}]](Editors)\n`, "t");

	const target = new Y.Doc();
	const own = addDoc(target, { title: "Roadmap" });
	expect(copyInto(target, held(source))).toEqual({ docs: 1, blocks: 2 });
	expect(readDocs(target).map((d) => [d.id, d.title])).toEqual([
		[own.id, "Roadmap"],
		[doc.id, "Editors compared"],
	]);
	expect(fragmentToMarkdown(pageFragment(target, doc.id))).toContain(`[[block:${note.id}]](Editors)`);
	expect(fragmentToMarkdown(target.getXmlFragment(noteFragmentName(note.id)))).toContain("Tiptap.");
	expect(readEdges(target)).toHaveLength(1);

	// A merge that stopped half way and runs again: what is there stays as it is, edits made since included.
	applyMarkdownToFragment(pageFragment(target, doc.id), "Edited after the merge\n", "t");
	expect(copyInto(target, held(source))).toEqual({ docs: 0, blocks: 0 });
	expect(readDocs(target)).toHaveLength(2);
	expect(readBlocks(target)).toHaveLength(2);
	expect(fragmentToMarkdown(pageFragment(target, doc.id))).toBe("Edited after the merge\n");
});

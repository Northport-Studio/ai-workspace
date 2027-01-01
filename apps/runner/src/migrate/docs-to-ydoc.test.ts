import { describe, expect, test } from "bun:test";
import { addDoc, pageFragment, readSettings, settingsMap } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown, ydocPage } from "@yard/shared/doc";
import * as Y from "yjs";
import { migrateDocsToYdoc, type YdocTarget } from "./docs-to-ydoc.ts";

/** The docs' own documents, as their saved state: what `save` wrote is what a reload finds. */
function target() {
	const saved = new Map<string, Uint8Array>();
	const open = new Map<string, Y.Doc>();
	const store: YdocTarget & { saved: typeof saved; reload(id: string): Y.Doc } = {
		saved,
		has: (id) => saved.has(id),
		doc: (id) => {
			let doc = open.get(id);
			if (!doc) {
				doc = new Y.Doc();
				const state = saved.get(id);
				if (state) Y.applyUpdate(doc, state);
				open.set(id, doc);
			}
			return doc;
		},
		save: (id) => void saved.set(id, Y.encodeStateAsUpdate(store.doc(id))),
		reload: (id) => {
			const doc = new Y.Doc();
			Y.applyUpdate(doc, saved.get(id)!);
			return doc;
		},
	};
	return store;
}

function workspace() {
	const home = new Y.Doc();
	settingsMap(home).set("docsVersion", 1);
	const plan = addDoc(home, { title: "Plan" });
	const notes = addDoc(home, { title: "Notes" });
	const sheetDoc = addDoc(home, { title: "Of a sheet", sheet: "sht_0123456789abcdefghjkmnpqrs" });
	applyMarkdownToFragment(pageFragment(home, plan.id), "# Plan\n\n- ship **it**\n- [x] test\n");
	applyMarkdownToFragment(pageFragment(home, notes.id), "Some notes.\n");
	return { home, plan, notes, sheetDoc };
}

const text = (fragment: Y.XmlFragment) => fragmentToMarkdown(fragment);

describe("docs-to-ydoc", () => {
	test("copies each page into the doc's own document, keeps the workspace's copy, and says so in docsVersion 2", () => {
		const { home, plan, notes } = workspace();
		const docs = target();
		const result = migrateDocsToYdoc(home, docs);
		expect(result).toEqual({ docs: [{ id: plan.id, title: "Plan", action: "copy" }, { id: notes.id, title: "Notes", action: "copy" }], from: 1, to: 2, dryRun: false });
		expect(readSettings(home).docsVersion).toBe(2);
		// From the saved state, as a reload reads it.
		expect(text(ydocPage(docs.reload(plan.id), plan.id))).toBe(text(pageFragment(home, plan.id)));
		expect(text(ydocPage(docs.reload(notes.id), notes.id))).toBe("Some notes.\n");
		// Nothing is taken from the workspace document.
		expect(text(pageFragment(home, plan.id))).toContain("ship **it**");
	});

	test("run twice, the second copies nothing and changes nothing", () => {
		const { home, plan } = workspace();
		const docs = target();
		migrateDocsToYdoc(home, docs);
		// Typed in the live document after the move: a second run must not put the old page back.
		applyMarkdownToFragment(ydocPage(docs.doc(plan.id), plan.id), "# Plan\n\nRewritten live.\n");
		docs.save(plan.id);
		const before = Y.encodeStateVector(home);
		const again = migrateDocsToYdoc(home, docs);
		expect(again.docs.map((d) => d.action)).toEqual(["keep", "keep"]);
		expect(again).toMatchObject({ from: 2, to: 2 });
		expect(Y.encodeStateVector(home)).toEqual(before);
		expect(text(ydocPage(docs.reload(plan.id), plan.id))).toContain("Rewritten live.");
	});

	test("a dry run says what it would do and does nothing", () => {
		const { home } = workspace();
		const docs = target();
		const before = Y.encodeStateVector(home);
		const dry = migrateDocsToYdoc(home, docs, { dryRun: true });
		expect(dry).toMatchObject({ from: 1, to: 1, dryRun: true });
		expect(dry.docs.map((d) => d.action)).toEqual(["copy", "copy"]);
		expect(docs.saved.size).toBe(0);
		expect(Y.encodeStateVector(home)).toEqual(before);
	});

	test("a rollback copies the live pages back and returns to version 1; the live state stays, and a new move keeps it", () => {
		const { home, plan, notes } = workspace();
		const docs = target();
		migrateDocsToYdoc(home, docs);
		applyMarkdownToFragment(ydocPage(docs.doc(plan.id), plan.id), "# Plan\n\nEdited after the move.\n");
		docs.save(plan.id);

		const dry = migrateDocsToYdoc(home, docs, { rollback: true, dryRun: true });
		expect(dry).toMatchObject({ from: 2, to: 2, dryRun: true });
		expect(readSettings(home).docsVersion).toBe(2);
		expect(text(pageFragment(home, plan.id))).not.toContain("Edited after the move.");

		const back = migrateDocsToYdoc(home, docs, { rollback: true });
		expect(back.docs).toEqual([{ id: plan.id, title: "Plan", action: "restore" }, { id: notes.id, title: "Notes", action: "restore" }]);
		expect(back).toMatchObject({ from: 2, to: 1 });
		expect(readSettings(home).docsVersion).toBe(1);
		expect(text(pageFragment(home, plan.id))).toBe("# Plan\n\nEdited after the move.\n");
		expect(docs.saved.has(plan.id)).toBe(true);
		// Rolled back twice: nothing more to do.
		expect(migrateDocsToYdoc(home, docs, { rollback: true }).docs).toEqual([]);

		const forward = migrateDocsToYdoc(home, docs);
		expect(forward.docs.map((d) => d.action)).toEqual(["keep", "keep"]);
		expect(readSettings(home).docsVersion).toBe(2);
	});

	test("a workspace not moved to docs yet is refused", () => {
		const home = new Y.Doc();
		expect(() => migrateDocsToYdoc(home, target())).toThrow(/not moved to docs/);
	});
});

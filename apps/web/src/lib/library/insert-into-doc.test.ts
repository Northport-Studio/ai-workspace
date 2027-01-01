// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { ydocPage } from "@yard/shared/doc";
import { appendReference, type DocRef } from "#lib/prototypes/doc-insert.svelte.ts";
import { fileRef, insertIntoDoc, runRef, type InsertTarget } from "./insert-into-doc.svelte.ts";

const RUN: DocRef = { kind: "object", target: "obj_run1", title: "SHED Run #12: Fix login" };

describe("appendReference", () => {
	test("puts the reference card at the end of the page, once", () => {
		const page = ydocPage(new Y.Doc(), "doc_plan");
		page.insert(0, [new Y.XmlElement("paragraph")]);
		expect(appendReference(page, RUN)).toBe("placed");
		const last = page.get(page.length - 1) as Y.XmlElement;
		expect(last.nodeName).toBe("reference");
		expect([last.getAttribute("kind"), last.getAttribute("target"), last.getAttribute("title")]).toEqual(["object", "obj_run1", "SHED Run #12: Fix login"]);
		expect(appendReference(page, RUN)).toBe("already");
		expect(page.length).toBe(2);
	});
});

describe("runRef", () => {
	test("a run with a project and an object is its object's card", () => {
		expect(runRef({ title: "Fix login", number: 12, projectId: "ws_1" }, "obj_run1", "SHED Run #12")).toEqual({ projectId: "ws_1", ref: RUN });
		expect(runRef({ title: "", number: 3, projectId: "ws_1" }, "obj_run3")?.ref.title).toBe("Run #3");
	});
	test("without a project or an object there is nothing to insert", () => {
		expect(runRef({ title: "x", number: 1, projectId: null }, "obj_run1")).toBeNull();
		expect(runRef({ title: "x", number: 1, projectId: "ws_1" }, null)).toBeNull();
		expect(runRef({ title: "x", number: 1, projectId: "ws_1" }, "not an id")).toBeNull();
	});
});

describe("insertIntoDoc", () => {
	function setup(target: InsertTarget | null, last: string | null = null) {
		const placed: [string, string, DocRef][] = [];
		const toasts: string[] = [];
		const insert = insertIntoDoc({
			target: () => target,
			open: () => {},
			toast: (text) => toasts.push(text),
			io: {
				docs: async () => [{ id: "doc_plan", title: "Plan" }],
				lastDoc: () => last,
				place: async (projectId, docId, ref) => (placed.push([projectId, docId, ref]), "placed"),
			},
		});
		return { insert, placed, toasts };
	}

	test("goes straight into the doc last opened, with the run's card", async () => {
		const { insert, placed, toasts } = setup({ projectId: "ws_1", ref: RUN }, "doc_plan");
		await insert.start();
		expect(placed).toEqual([["ws_1", "doc_plan", RUN]]);
		expect(toasts).toEqual(["Placed SHED Run #12: Fix login at the end of Plan."]);
	});

	test("with no doc known it offers the project's docs", async () => {
		const { insert, placed } = setup({ projectId: "ws_1", ref: RUN });
		await insert.start();
		expect(insert.picking).toBe(true);
		expect(placed).toEqual([]);
		await insert.into(insert.docs[0]!);
		expect(placed.map((p) => p[1])).toEqual(["doc_plan"]);
	});

	test("with nothing to insert it does nothing", async () => {
		const { insert, placed } = setup(null, "doc_plan");
		await insert.start();
		expect(placed).toEqual([]);
	});
});

describe("fileRef", () => {
	test("a file as a file card, a picture as an image card", () => {
		expect(fileRef("p1", { path: "shed/notes.txt", name: "notes.txt", dir: false })).toEqual({ projectId: "p1", ref: { kind: "file", target: "shed/notes.txt", title: "notes.txt" } });
		expect(fileRef("p1", { path: "shed/hero.png", name: "hero.png", dir: false }, true)?.ref.kind).toBe("image");
	});
	test("nothing for a folder, no project or no row", () => {
		expect(fileRef("p1", { path: "shed", name: "shed", dir: true })).toBeNull();
		expect(fileRef(null, { path: "a.txt", name: "a.txt", dir: false })).toBeNull();
		expect(fileRef("p1", null)).toBeNull();
	});
});

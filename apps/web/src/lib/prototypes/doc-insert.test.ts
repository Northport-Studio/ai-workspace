// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { type Block, pageBlockIds } from "@yard/shared/canvas";
import { ydocPage } from "@yard/shared/doc";
import { lastDocOf, rememberDoc } from "#lib/library/last-doc.ts";
import { appendEmbed, DocInsert, type DocChoice, type DocInsertDeps, type PlaceResult } from "./doc-insert.svelte.ts";

const block = { id: "blk_proto1", type: "prototype", title: "Onboarding" } as unknown as Block;
const PLAN: DocChoice = { id: "doc_plan", title: "Plan" };
const NOTES: DocChoice = { id: "doc_notes", title: "Notes" };

function setup(over: Partial<DocInsertDeps> & { result?: PlaceResult } = {}) {
	const toasts: { text: string; tone?: string; action?: string }[] = [];
	const placed: string[] = [];
	const opened: string[] = [];
	let action: (() => void) | undefined;
	const insert = new DocInsert({
		project: () => "ws_1",
		docs: async () => [NOTES, PLAN],
		lastDoc: () => null,
		place: async (_project, docId) => (placed.push(docId), over.result ?? "placed"),
		title: () => "Onboarding",
		toast: (text, tone, act) => {
			toasts.push({ text, tone, action: act?.label });
			action = act?.run;
		},
		open: (doc) => opened.push(doc.id),
		...over,
	});
	return { insert, toasts, placed, opened, runAction: () => action?.() };
}

describe("appendEmbed", () => {
	test("puts the block's embed at the end of the page, once", () => {
		const doc = new Y.Doc();
		const page = ydocPage(doc, "doc_plan");
		const para = new Y.XmlElement("paragraph");
		page.insert(0, [para]);
		expect(appendEmbed(page, block)).toBe("placed");
		const last = page.get(page.length - 1) as Y.XmlElement;
		expect(last.nodeName).toBe("reference");
		expect(last.getAttribute("kind")).toBe("block");
		expect(last.getAttribute("target")).toBe("blk_proto1");
		expect(pageBlockIds(page)).toEqual(["blk_proto1"]);
		expect(appendEmbed(page, block)).toBe("already");
		expect(page.length).toBe(2);
	});
});

describe("Insert into a doc", () => {
	test("the last doc opened in the project is used without asking, and the toast opens it", async () => {
		const t = setup({ lastDoc: () => "doc_plan" });
		await t.insert.load();
		expect(t.insert.last).toEqual(PLAN);
		await t.insert.start();
		expect(t.placed).toEqual(["doc_plan"]);
		expect(t.insert.picking).toBe(false);
		expect(t.toasts).toEqual([{ text: "Placed Onboarding at the end of Plan.", tone: "default", action: "Open" }]);
		t.runAction();
		expect(t.opened).toEqual(["doc_plan"]);
	});

	test("no doc known: the project's docs are offered, and the one picked gets it", async () => {
		const t = setup();
		await t.insert.start();
		expect(t.insert.picking).toBe(true);
		expect(t.insert.docs).toEqual([NOTES, PLAN]);
		expect(t.placed).toEqual([]);
		expect(await t.insert.into(NOTES)).toBe(true);
		expect(t.insert.picking).toBe(false);
		expect(t.placed).toEqual(["doc_notes"]);
		expect(t.toasts[0]?.text).toBe("Placed Onboarding at the end of Notes.");
	});

	test("a last doc that is not one of the project's docs any more is not used", async () => {
		const t = setup({ lastDoc: () => "doc_gone" });
		await t.insert.start();
		expect(t.insert.picking).toBe(true);
		expect(t.placed).toEqual([]);
	});

	test("a doc that holds it already is left as it is, politely", async () => {
		const t = setup({ lastDoc: () => "doc_plan", result: "already" });
		await t.insert.start();
		expect(t.toasts).toEqual([{ text: "Onboarding is in Plan already.", tone: "default", action: "Open" }]);
	});

	test("a project without docs says so; a failed write says so as an error", async () => {
		const none = setup({ docs: async () => [] });
		await none.insert.start();
		expect(none.insert.picking).toBe(false);
		expect(none.toasts[0]?.text).toBe("This project has no doc to put it in yet.");
		const failed = setup({ result: "failed" });
		expect(await failed.insert.into(PLAN)).toBe(false);
		expect(failed.toasts[0]).toMatchObject({ tone: "error" });
	});
});

describe("last doc", () => {
	test("kept per project", () => {
		const map = new Map<string, string>();
		const at = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
		expect(lastDocOf("ws_1", at)).toBeNull();
		rememberDoc("ws_1", "doc_plan", at);
		rememberDoc("ws_2", "doc_other", at);
		expect(lastDocOf("ws_1", at)).toBe("doc_plan");
		expect(lastDocOf("ws_2", at)).toBe("doc_other");
	});
});

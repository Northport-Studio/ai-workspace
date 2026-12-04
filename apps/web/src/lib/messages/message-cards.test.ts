// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cardTargetsOf, docSectionOf, sectionLines } from "./message-cards.svelte.ts";

describe("cardTargetsOf", () => {
	test("tasks, pull requests and doc sections, in the order the text names them, each once", () => {
		const body = "See [[doc:doc_abc123]](Launch plan › Pricing) and [[task:tsk_1]](T-42 Export) then https://github.com/acme/atlas/pull/445 and [[task:tsk_1]](T-42 Export)";
		const targets = cardTargetsOf(body);
		expect(targets.map((t) => t.kind)).toEqual(["doc", "task", "pr"]);
		expect(targets[0]).toMatchObject({ id: "doc_abc123", doc: "Launch plan", section: "Pricing" });
		expect(targets[2]).toMatchObject({ repo: "atlas", number: 445, url: "https://github.com/acme/atlas/pull/445" });
	});

	test("a pull request named twice, as a reference and as an address, is one card", () => {
		const targets = cardTargetsOf("[[pr:atlas::445]](#445 Menu) https://github.com/acme/atlas/pull/445");
		expect(targets).toHaveLength(1);
		expect(targets[0]).toMatchObject({ kind: "pr", number: 445 });
	});

	test("at most four", () => {
		const body = [1, 2, 3, 4, 5, 6].map((n) => `https://github.com/acme/atlas/pull/${n}`).join(" ");
		expect(cardTargetsOf(body)).toHaveLength(4);
	});

	test("plain text and other references make no cards", () => {
		expect(cardTargetsOf("hello [[person:usr_1]](Mia) https://example.com")).toEqual([]);
	});
});

describe("docSectionOf", () => {
	test("reads the doc and the section from a label", () => {
		expect(docSectionOf("Launch plan › Pricing")).toEqual({ doc: "Launch plan", section: "Pricing" });
		expect(docSectionOf("Launch plan")).toEqual({ doc: "Launch plan", section: null });
		expect(docSectionOf(null)).toEqual({ doc: null, section: null });
	});
});

describe("sectionLines", () => {
	const doc = "# Launch plan\n\nIntro line.\n\n## Pricing\n\n- The new prices go live on the **16th**.\n- Checkout shows them.\n- Third.\n\n### Detail\n\nnested\n\n## Later\n\nnot this";
	test("the first lines under a heading", () => {
		expect(sectionLines(doc, "Pricing")).toEqual(["The new prices go live on the 16th.", "Checkout shows them."]);
	});
	test("stops at the next heading of its level", () => {
		expect(sectionLines("## A\n\none\n\n## B\n\ntwo", "A", 5)).toEqual(["one"]);
	});
	test("a missing heading has no lines; no heading reads from the top", () => {
		expect(sectionLines(doc, "Nope")).toEqual([]);
		expect(sectionLines("plain\n\ntext", null)).toEqual(["plain", "text"]);
	});
});

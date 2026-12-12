// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cardTargetsOf, docSectionOf, messageRefOnly, plainExcerpt, quoteLabelOf, quoteOf, sectionLines, withQuote } from "./message-cards.svelte.ts";

describe("cardTargetsOf", () => {
	test("tasks, pull requests and doc sections, in the order the text names them, each once", () => {
		const body = "See [[doc:doc_abc123]](Launch plan › Pricing) and [[task:tsk_1]](T-42 Export) then https://github.com/acme/atlas/pull/445 and [[task:tsk_1]](T-42 Export)";
		const targets = cardTargetsOf(body);
		expect(targets.map((t) => t.kind)).toEqual(["doc", "task", "pr"]);
		expect(targets[0]).toMatchObject({ id: "doc_abc123", doc: "Launch plan", section: "Pricing" });
		expect(targets[2]).toMatchObject({ repo: "atlas", number: 445, url: "https://github.com/acme/atlas/pull/445" });
	});

	test("a pull request named twice, as a reference and as an address, is one card; at most four; plain text and other references make none", () => {
		const targets = cardTargetsOf("[[pr:atlas::445]](#445 Menu) https://github.com/acme/atlas/pull/445");
		expect(targets).toHaveLength(1);
		expect(targets[0]).toMatchObject({ kind: "pr", number: 445 });
		const body = [1, 2, 3, 4, 5, 6].map((n) => `https://github.com/acme/atlas/pull/${n}`).join(" ");
		expect(cardTargetsOf(body)).toHaveLength(4);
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
	test("the first lines under a heading, up to the next heading of its level", () => {
		expect(sectionLines(doc, "Pricing")).toEqual(["The new prices go live on the 16th.", "Checkout shows them."]);
		expect(sectionLines("## A\n\none\n\n## B\n\ntwo", "A", 5)).toEqual(["one"]);
	});
	test("a missing heading has no lines; no heading reads from the top", () => {
		expect(sectionLines(doc, "Nope")).toEqual([]);
		expect(sectionLines("plain\n\ntext", null)).toEqual(["plain", "text"]);
	});
});

describe("quotes", () => {
	const quote = { id: "msg_1", label: "Mara Lind in #launch" };
	test("a reply quoting a message: the quote line, then the reply", () => {
		const body = withQuote("Agreed, ship it", quote);
		expect(body).toBe("> [[conversation-message:msg_1]](Mara Lind in #launch)\n\nAgreed, ship it");
		expect(quoteOf(body)).toEqual({ ...quote, rest: "Agreed, ship it" });
		expect(withQuote("Hi", null)).toBe("Hi");
		expect(quoteOf("> just a quote\n\nHi")).toBeNull();
	});
	test("the label names the author and the place", () => {
		expect(quoteLabelOf("Mara Lind in #launch")).toEqual({ author: "Mara Lind", where: "#launch" });
		expect(quoteLabelOf("Mara Lind")).toEqual({ author: "Mara Lind", where: null });
	});
	test("a copied message link alone starts a quote; with other text it does not", () => {
		expect(messageRefOnly(" [[conversation-message:msg_1]](Mara Lind in #launch)\n")).toEqual(quote);
		expect(messageRefOnly("see [[conversation-message:msg_1]](Mara Lind in #launch)")).toBeNull();
	});
	test("a message as one plain line: no quote, references by label, no marks", () => {
		expect(plainExcerpt("> [[conversation-message:m]](A in #b)\n\n**Ship** [[task:t1]](T-4 Fix it) and [docs](https://x)\n- one")).toBe("Ship T-4 Fix it and docs one");
	});
});

describe("message cards", () => {
	test("a referenced message is a card; the quoted one is not repeated under the reply", () => {
		expect(cardTargetsOf("see [[conversation-message:msg_2]](Jonas in #design)")).toEqual([{ kind: "message", key: "conversation-message:msg_2", id: "msg_2", label: "Jonas in #design" }]);
	});
});

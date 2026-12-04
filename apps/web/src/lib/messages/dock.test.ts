// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { EntityLinkDto } from "@yard/shared/contract";
import { quotedPassagesOf } from "@yard/shared/entity";

// The class fields are runes, which only the Svelte compiler turns into signals; here plain values do.
const plain = <T>(value: T) => value;
Object.assign(globalThis, { $state: Object.assign(plain, { raw: plain }), $derived: Object.assign(plain, { by: (fn: () => unknown) => fn() }) });

const { quoteMarkdown, quoteLabel, rangeMarks, toggled } = await import("./dock.svelte.ts");
const { discussionLinks, groupDiscussions } = await import("./doc-discussions.svelte.ts");

describe("the docked conversation", () => {
	test("a quoted passage goes first in the message, as a quote with the doc's reference, which the API reads back", () => {
		const markdown = quoteMarkdown({ text: "Exports run nightly.\n  Old ones are kept for 30 days. ", docId: "doc_exports01", docTitle: "Exports [draft]" });
		expect(markdown).toBe("> Exports run nightly.\n> Old ones are kept for 30 days.\n\n[[doc:doc_exports01]](Exports draft)");
		expect(quotedPassagesOf(`${markdown}\n\nShould this be weekly?`).get("doc:doc_exports01")).toBe("Exports run nightly. Old ones are kept for 30 days.");
		expect(quoteLabel({ text: "a ".repeat(40), docId: "doc_x00000", docTitle: "" }).length).toBe(48);
	});

	test("a from range starts at its marker and includes what follows; a selected one only its ticks", () => {
		expect(rangeMarks({ kind: "from", seq: 3 }, 3)).toEqual({ start: true, included: true, ticked: true });
		expect(rangeMarks({ kind: "from", seq: 3 }, 2).included).toBe(false);
		expect(rangeMarks({ kind: "from", seq: 3 }, 5)).toEqual({ start: false, included: true, ticked: true });
		expect(rangeMarks({ kind: "selected", seqs: [2, 4] }, 4).ticked).toBe(true);
		expect(rangeMarks({ kind: "selected", seqs: [2, 4] }, 3).included).toBe(false);
		expect(rangeMarks({ kind: "recent", count: 5 }, 3).included).toBe(false);
	});

	test("a tick joins or leaves the selection; on a from range it moves the start", () => {
		expect(toggled({ kind: "selected", seqs: [4] }, 2)).toEqual({ kind: "selected", seqs: [2, 4] });
		expect(toggled({ kind: "selected", seqs: [2, 4] }, 4)).toEqual({ kind: "selected", seqs: [2] });
		expect(toggled({ kind: "from", seq: 1 }, 6)).toEqual({ kind: "from", seq: 6 });
		expect(toggled({ kind: "today" }, 6)).toEqual({ kind: "selected", seqs: [6] });
	});

	test("a doc's discussed passages: message links with a quote, grouped by passage and conversation", () => {
		const link = (id: string, quote: string | null, kind = "conversation-message") => ({ from: { key: `${kind}:${id}`, kind }, quote }) as EntityLinkDto;
		const links = discussionLinks([link("m1", "Exports run nightly."), link("m2", "Exports run nightly."), link("m3", null), link("t1", "Exports run nightly.", "task"), link("m4", "Old ones are kept.")]);
		expect(links.map((l) => l.messageId)).toEqual(["m1", "m2", "m4"]);
		const conversations: Record<string, string> = { m1: "c1", m2: "c1", m4: "c2" };
		const groups = groupDiscussions(links, (id) => conversations[id], (id) => (id === "c1" ? "#frontend" : "Mia Chen"));
		expect(groups).toEqual([
			{ quote: "Exports run nightly.", conversationId: "c1", messageId: "m1", label: "2 in #frontend" },
			{ quote: "Old ones are kept.", conversationId: "c2", messageId: "m4", label: "1 in Mia Chen" },
		]);
		expect(groupDiscussions(links, () => null, () => "x")).toEqual([]);
	});
});

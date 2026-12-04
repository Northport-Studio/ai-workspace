// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { docSchema, referenceNode } from "@yard/shared/doc";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { cardPlace, QUOTE_MAX, quoteOf, taskBodyFrom, titleOfSelection } from "./selection-actions.ts";

const s = docSchema;
const doc = s.node("doc", null, [s.node("paragraph", null, [s.text("Annual plans get two months free.")]), s.node("paragraph", null, [s.text("Monthly stays the same.")])]);

describe("quoteOf", () => {
	test("folds white space and keeps it short", () => {
		expect(quoteOf("  two\n months  free ")).toBe("two months free");
		const long = quoteOf("x".repeat(QUOTE_MAX + 50));
		expect(long.length).toBe(QUOTE_MAX);
		expect(long.endsWith("…")).toBe(true);
	});
});

describe("cardPlace", () => {
	test("after the block the selection ends in", () => {
		const first = doc.child(0).nodeSize;
		expect(cardPlace(doc, 5)).toBe(first);
		expect(cardPlace(doc, first + 3)).toBe(doc.content.size);
	});
	test("a position past a doc that shrank is kept inside it", () => {
		expect(cardPlace(doc, 10_000)).toBe(doc.content.size);
	});
	test("the card goes on its own line under the selection in one step", () => {
		const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 13) });
		const card = referenceNode(s, { kind: "project", target: "ctr_1", title: "Annual plans" })!;
		const tr = state.tr.insert(cardPlace(state.doc, state.selection.to), card);
		expect(tr.steps.length).toBe(1);
		expect([...Array(tr.doc.childCount).keys()].map((i) => tr.doc.child(i).type.name)).toEqual(["paragraph", "reference", "paragraph"]);
		expect(tr.doc.child(1).attrs).toMatchObject({ kind: "project", target: "ctr_1" });
	});
});

describe("titleOfSelection and taskBodyFrom", () => {
	test("the first line's first words", () => {
		expect(titleOfSelection("## Annual plans\nTwo months free.")).toBe("Annual plans");
		expect(titleOfSelection("Annual plans get two months free for everyone who pays upfront.")).toBe("Annual plans get two months free for everyone");
	});
	test("a task says where it came from", () => {
		expect(taskBodyFrom("doc_abc123", "Pricing [draft]", "Two months free.")).toBe("From [[doc:doc_abc123]](Pricing draft):\n\n> Two months free.\n");
	});
});

import { describe, expect, test } from "bun:test";
import { editShown, insertToken, showText, tokenNear, toMarkup, toShown } from "./tokens.ts";

const DOC = "[[doc:doc_y16q05]](AI usage: spending less on Opus)";

describe("message box tokens", () => {
	test("shows a reference as an @label chip, and leaves text that only looks like one", () => {
		const text = showText(`From ${DOC}: why? [[nope]] [[doc:x]]`);
		expect(text.shown).toBe("From @AI usage: spending less on Opus: why? [[nope]] [[doc:x]]");
		expect(text.tokens).toHaveLength(1);
		expect(text.tokens[0]!.ref).toEqual({ kind: "doc", target: "doc_y16q05", title: "AI usage: spending less on Opus" });
		// A chip opens no `@` list: its characters are masked.
		expect(text.masked.includes("@")).toBe(false);
	});

	test("maps places both ways, snapping inside a chip", () => {
		const markup = `a ${DOC} b`;
		const text = showText(markup);
		const chip = text.tokens[0]!;
		expect(toMarkup(text, 2)).toBe(2);
		expect(toMarkup(text, chip.end)).toBe(chip.to);
		expect(toMarkup(text, chip.at + 3)).toBe(chip.from);
		expect(toMarkup(text, chip.at + 3, true)).toBe(chip.to);
		expect(toShown(text, chip.to + 1)).toBe(chip.end + 1);
		expect(toShown(text, chip.from + 4)).toBe(chip.end);
	});

	test("typing around a chip keeps it", () => {
		const markup = `${DOC} `;
		const shown = showText(markup).shown;
		const after = editShown(markup, `${shown}ok`, shown.length + 2);
		expect(after.markup).toBe(`${DOC} ok`);
		const before = editShown(markup, `Hi ${shown}`, 3);
		expect(before.markup).toBe(`Hi ${DOC} `);
		expect(before.caret).toBe(3);
	});

	test("Backspace at a chip's end takes the whole chip", () => {
		const markup = `x ${DOC}`;
		const shown = showText(markup).shown;
		const next = editShown(markup, shown.slice(0, -1), shown.length - 1);
		expect(next).toEqual({ markup: "x ", caret: 2 });
	});

	test("typing inside a chip replaces it with what was typed", () => {
		const markup = `${DOC}!`;
		const shown = showText(markup).shown;
		const next = editShown(markup, `${shown.slice(0, 4)}Z${shown.slice(4)}`, 5);
		expect(next.markup).toBe("Z!");
	});

	test("a replaced selection is the change: setting the whole text keeps what was set, even where it matches a chip", () => {
		const markup = `Look at ${DOC} `;
		const shown = showText(markup).shown;
		// "Look at @AI" is where the chip's text starts; the diff alone would read it as Backspace into the chip.
		const next = editShown(markup, "Look at @AI", 11, { start: 0, end: shown.length });
		expect(next).toEqual({ markup: "Look at @AI", caret: 11 });
		// Part of a chip selected and typed over: the chip still goes whole.
		const over = editShown(markup, `${shown.slice(0, 10)}Z${shown.slice(12)}`, 11, { start: 10, end: 12 });
		expect(over.markup).toBe("Look at Z ");
	});

	test("an @query becomes a reference", () => {
		const markup = "see @ai please";
		const made = insertToken(markup, 4, 7, { kind: "doc", target: "doc_y16q05", title: "AI usage" })!;
		expect(made.markup).toBe("see [[doc:doc_y16q05]](AI usage) please");
		expect(showText(made.markup).shown.slice(0, made.caret)).toBe("see @AI usage ");
	});

	test("the caret in or next to a chip names that chip, for its card while typing", () => {
		const text = showText(`a ${DOC}[[task:t_1]](Ship it) b`);
		const [doc, task] = text.tokens;
		// "a @AI usage: spending less on Opus@Ship it b"
		expect(tokenNear(text, 0)).toBeNull();
		expect(tokenNear(text, doc!.at)).toBe(doc!); // right before it
		expect(tokenNear(text, doc!.at + 3)).toBe(doc!); // inside it
		expect(tokenNear(text, doc!.end)).toBe(doc!); // right after it: the chip just passed wins over the one that starts there
		expect(tokenNear(text, task!.at + 1)).toBe(task!);
		expect(tokenNear(text, task!.end)).toBe(task!);
		expect(tokenNear(text, task!.end + 1)).toBeNull();
		// A selection shows no card.
		expect(tokenNear(text, doc!.at, doc!.end)).toBeNull();
	});
});

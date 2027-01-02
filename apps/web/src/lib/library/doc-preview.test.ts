// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { previewLines, previewText } from "./doc-preview.ts";

test("a doc's opening as blocks of plain text", () => {
	const markdown = "# Launch plan\n\n## Goal\n\nShip **the recorder** to [early users](https://x.dev)\nbefore March.\n\n- [x] Write it\n- [ ] Test `it`\n1. First\n\n> Keep it small\n\n```ts\nconst a = 1;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
	expect(previewLines(markdown, "Launch plan", 20)).toEqual([
		{ kind: "heading", text: "Goal" },
		{ kind: "text", text: "Ship the recorder to early users before March." },
		{ kind: "todo", text: "Write it", done: true },
		{ kind: "todo", text: "Test it", done: false },
		{ kind: "bullet", text: "First" },
		{ kind: "quote", text: "Keep it small" },
		{ kind: "code", text: "const a = 1;" },
		{ kind: "text", text: "A B" },
		{ kind: "text", text: "1 2" },
	]);
	expect(previewLines(markdown, "Launch plan", 2)).toHaveLength(2);
	expect(previewText(markdown, "Launch plan")).toStartWith("Goal · Ship the recorder to early users before March.");
});

test("a group of cards reads as its words", () => {
	expect(previewLines("```cards\n**Tokens only**\n```\nAfter")).toEqual([
		{ kind: "text", text: "Tokens only" },
		{ kind: "text", text: "After" },
	]);
});

test("names keep their underscores, and nothing becomes markup", () => {
	expect(previewLines("snake_case_name and *slanted*")).toEqual([{ kind: "text", text: "snake_case_name and slanted" }]);
	expect(previewLines('<img src=x onerror="a()">hello')).toEqual([{ kind: "text", text: "hello" }]);
	expect(previewLines("")).toEqual([]);
	expect(previewText("")).toBe("");
});

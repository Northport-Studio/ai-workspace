// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { markdownToNode, nodeToMarkdown } from "@yard/shared/doc";
import { countWords, currentEntry, DOC_TEMPLATES, docStats, outlineOf, statsLabel } from "./doc-outline.ts";

describe("outline", () => {
	test("lists the doc's own headings to level 3, in order, with their places", () => {
		const doc = markdownToNode("# Title\n\nText\n\n## Goal\n\n- ## not this one\n\n#### Too deep\n\n### Detail\n\n## \n");
		const outline = outlineOf(doc);
		expect(outline.map((entry) => [entry.level, entry.text])).toEqual([
			[1, "Title"],
			[2, "Goal"],
			[3, "Detail"],
		]);
		expect(doc.nodeAt(outline[1]!.pos)?.textContent).toBe("Goal");
	});

	test("the current heading is the last one at or above the place", () => {
		const outline = outlineOf(markdownToNode("# A\n\none\n\n## B\n\ntwo\n\n## C\n"));
		expect(currentEntry(outline, 0)?.text).toBe("A");
		expect(currentEntry(outline, outline[1]!.pos + 2)?.text).toBe("B");
		expect(currentEntry(outline, 10_000)?.text).toBe("C");
		expect(currentEntry([], 3)).toBe(null);
	});
});

describe("stats", () => {
	test("counts words, keeping contractions and hyphenated words whole", () => {
		expect(countWords("It's a well-known fact — 42 cats.")).toBe(6);
		expect(countWords("   ")).toBe(0);
		expect(countWords("Ångström naïve 東京")).toBe(3);
	});

	test("reading time is at least a minute once there is a word", () => {
		expect(docStats("")).toEqual({ words: 0, minutes: 0 });
		expect(docStats("one")).toEqual({ words: 1, minutes: 1 });
		expect(docStats(Array(690).fill("word").join(" ")).minutes).toBe(3);
		expect(docStats(markdownToNode("# Title\n\n- **two** words\n")).words).toBe(3);
	});

	test("the meta line reads naturally", () => {
		expect(statsLabel({ words: 0, minutes: 0 })).toBe("No words yet");
		expect(statsLabel({ words: 1, minutes: 1 })).toBe("1 word · 1 min read");
		expect(statsLabel({ words: 1204, minutes: 5 })).toBe("1,204 words · 5 min read");
	});
});

describe("templates", () => {
	test("each one parses, has an outline, and its markdown round-trips as Raw writes it", () => {
		const ids = new Set<string>();
		for (const template of DOC_TEMPLATES) {
			ids.add(template.id);
			const doc = markdownToNode(template.markdown);
			expect(outlineOf(doc).length).toBeGreaterThan(1);
			const written = nodeToMarkdown(doc);
			expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		}
		expect(ids.size).toBe(DOC_TEMPLATES.length);
	});

	test("the brief and the proposal hold callouts", () => {
		for (const id of ["brief", "rfc", "runbook"]) {
			const doc = markdownToNode(DOC_TEMPLATES.find((template) => template.id === id)!.markdown);
			const kinds: string[] = [];
			doc.forEach((node) => void kinds.push(node.type.name));
			expect(kinds).toContain("callout");
		}
	});
});

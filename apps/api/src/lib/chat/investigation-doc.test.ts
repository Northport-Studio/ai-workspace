import { describe, expect, test } from "bun:test";
import { markdownToNode, nodeToMarkdown } from "@yard/shared/doc";
import { answerExcerpt, answerOf, canvasIdsOf, investigationPage, sectionOf } from "./investigation-doc.ts";

describe("an investigation's doc", () => {
	test("starts with the question as a quote and the three sections, and reads back unchanged", () => {
		const page = investigationPage("Why is sign-in slow?\nOnly for large teams.");
		expect(page).toBe("> Why is sign-in slow?\n>\n> Only for large teams.\n\n## Answer\n\n## What it found\n\n## Open questions\n");
		expect(nodeToMarkdown(markdownToNode(page))).toBe(page);
		expect(answerOf(page)).toBe("");
	});

	test("the answer is the Answer section's text, up to the next heading of its level, without comments", () => {
		const page = "> Q\n\n## Answer\n\nThe hook clears the cache.\n\n### Why\n\nIt runs first.\n\n## What it found\n\n- A finding\n";
		expect(answerOf(page)).toBe("The hook clears the cache.\n\n### Why\n\nIt runs first.");
		expect(sectionOf(page, "what it found")).toBe("- A finding");
		expect(answerOf("## Answer\n\n<!-- write here -->\n\n## What it found\n\nx\n")).toBe("");
		// A heading inside a code fence is no section.
		expect(answerOf("## Answer\n\n```\n## Not a heading\n```\n")).toBe("```\n## Not a heading\n```");
		expect(answerOf("No sections at all.")).toBe("");
	});

	test("its excerpt is plain text cut at a word, and its canvases are found once each", () => {
		expect(answerExcerpt("The **hook** clears [[code:atlas/a.ts#L1-L2]](the cache) on `deploy`.")).toBe("The hook clears the cache on deploy.");
		expect(answerExcerpt("word ".repeat(100), 40)).toBe(`${"word ".repeat(7).trim()}…`);
		expect(canvasIdsOf("[[canvas:sht_a]](A)\n\nSee [[canvas:sht_b]](B) and [[canvas:sht_a]](again).")).toEqual(["sht_a", "sht_b"]);
	});
});

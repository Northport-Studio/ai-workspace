// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { tabCard } from "./tab-card.ts";
import { tabOf } from "./tabs.svelte.ts";

const tab = (href: string) => ({ ...tabOf(href)!, href });

describe("tabCard", () => {
	test("a page tab says what the page holds, not only that it is a page", () => {
		const card = tabCard(tab("/monitors"));
		expect(card.title).toBe("Monitors");
		expect(card.kind).toBe("Page");
		expect(card.summary).toContain("cron monitors");
	});

	test("the Feedback tab counts the new entries when they are known", () => {
		expect(tabCard(tab("/feedback"), { feedbackNew: () => 3 }).facts).toEqual([{ label: "New", value: "3" }]);
		expect(tabCard(tab("/feedback"), { feedbackNew: () => 0 }).facts).toEqual([{ label: "New", value: "0" }]);
		const unknown = tabCard(tab("/feedback"));
		expect(unknown.summary).toContain("feedback form");
		expect(unknown.facts).toBeUndefined();
	});

	test("every page tab has a summary", () => {
		for (const page of ["repos", "monitors", "insights", "apps", "feedback", "history", "conflicts", "projects", "uploads", "prototypes", "canvases", "files"]) {
			expect(tabCard(tab(`/${page}`)).summary).toBeTruthy();
		}
	});

	test("other tabs keep their card without a summary", () => {
		expect(tabCard(tab("/files?path=docs/a.md")).summary).toBeUndefined();
	});
});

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

	test("a page tab says what its mod's nav hook says, when it says something", () => {
		expect(tabCard(tab("/feedback"), { navBadge: (page) => (page === "feedback" ? { count: 3 } : undefined) }).facts).toEqual([{ label: "Now", value: "3" }]);
		expect(tabCard(tab("/monitors"), { navBadge: () => ({ note: "healthy", tone: "ok" }) }).facts).toEqual([{ label: "Now", value: "healthy" }]);
		expect(tabCard(tab("/feedback"), { navBadge: () => ({ count: 0 }) }).facts).toBeUndefined();
		const unknown = tabCard(tab("/feedback"));
		expect(unknown.summary).toContain("feedback form");
		expect(unknown.facts).toBeUndefined();
	});

	test("every page tab has a summary", () => {
		for (const page of ["repos", "monitors", "insights", "apps", "feedback", "history", "conflicts", "projects", "uploads", "prototypes", "files"]) {
			expect(tabCard(tab(`/${page}`)).summary).toBeTruthy();
		}
	});

	test("other tabs keep their card without a summary", () => {
		expect(tabCard(tab("/files?path=docs/a.md")).summary).toBeUndefined();
	});
});

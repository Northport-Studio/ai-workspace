// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { canonicalUrl, jsonLdHtml, PAGES } from "./seo.ts";

describe("marketing meta", () => {
	test("each page has a title and description search engines show whole, and a canonical address on the site", () => {
		for (const meta of Object.values(PAGES)) {
			expect(meta.title.length).toBeGreaterThan(10);
			expect(meta.title.length).toBeLessThanOrEqual(70);
			expect(meta.description.length).toBeGreaterThan(50);
			expect(meta.description.length).toBeLessThanOrEqual(160);
			expect(canonicalUrl(meta.path)).toMatch(/^https:\/\/[^/]+\/[a-z-]*$/);
		}
		expect(new Set(Object.values(PAGES).map((m) => m.title)).size).toBe(Object.keys(PAGES).length);
	});

	test("JSON-LD cannot close its script element", () => {
		const html = jsonLdHtml([{ name: "</script><b>x" }]);
		expect(html.match(/<\/script>/g)).toHaveLength(1);
		expect(html).toContain("\\u003c/script>");
	});
});

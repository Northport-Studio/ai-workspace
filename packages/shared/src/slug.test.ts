import { describe, expect, test } from "bun:test";
import { foldAccents, fullSlug, hostSafeSegment, looksLikeDomain, shortId, slugify } from "./slug.ts";

describe("hostSafeSegment", () => {
	test("dotless names are just slugified", () => {
		expect(hostSafeSegment("My Project")).toBe("my-project");
	});
	test("a TLD-like tail is dropped and a stable id kept", () => {
		const a = hostSafeSegment("useyard.app");
		expect(a).toBe(`useyard-${shortId("useyard.app")}`);
		expect(a).not.toMatch(/-app/);
		expect(hostSafeSegment("useyard.io")).not.toBe(a);
	});
	test("nothing readable gives null", () => {
		expect(hostSafeSegment(".app")).toBeNull();
		expect(hostSafeSegment("")).toBeNull();
	});
});

describe("looksLikeDomain", () => {
	test("detects domain-shaped names", () => {
		expect(looksLikeDomain("useyard.app")).toBe(true);
		expect(looksLikeDomain("api.example.com")).toBe(true);
		expect(looksLikeDomain("my project")).toBe(false);
		expect(looksLikeDomain("v1.2")).toBe(false);
	});
});

describe("slugify", () => {
	test("lowercase words joined by one dash, cut at a length without a dash at the end", () => {
		expect(slugify("  Bulk select: the asset library! ")).toBe("bulk-select-the-asset-librar");
		expect(slugify("Build box 2", 10)).toBe("build-box");
		expect(fullSlug("#Claude Code — v2")).toBe("claude-code-v2");
		expect(slugify("!!!")).toBe("");
	});

	test("accents folded first keep their letter", () => {
		expect(slugify("Café résumé")).toBe("caf-r-sum");
		expect(slugify(foldAccents("Café résumé"))).toBe("cafe-resume");
	});
});

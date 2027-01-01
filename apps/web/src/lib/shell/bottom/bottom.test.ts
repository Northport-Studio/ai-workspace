// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { bottomTabOf, withoutBottomParams } from "./bottom.svelte.ts";

describe("an address that opens the bottom panel", () => {
	test("?terminal (where /w/<ws>/terminal lands) opens the Terminal tab", () => {
		expect(bottomTabOf(new URLSearchParams("terminal"))).toBe("terminal");
		expect(bottomTabOf(new URLSearchParams("bottom=problems"))).toBe("problems");
		expect(bottomTabOf(new URLSearchParams("bottom=nope"))).toBeNull();
		expect(bottomTabOf(new URLSearchParams("q=x"))).toBeNull();
	});

	test("the param leaves the address once the tab is open", () => {
		expect(withoutBottomParams(new URL("http://x/north/ACME/files?terminal"))).toBe("/north/ACME/files");
		expect(withoutBottomParams(new URL("http://x/north/ACME/files?q=a&bottom=output#h"))).toBe("/north/ACME/files?q=a#h");
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { RedirectLookups } from "@yard/shared/redirects";
import { legacyRedirect, maybeLegacy, placeBuilt } from "./legacy.ts";

const lookups: RedirectLookups = {
	projectKey: async (ws) => (ws === "main" ? "ACME" : null),
	itemRef: async () => "ACME-12",
};
const url = (s: string) => new URL(s, "https://yard.test");

describe("legacy addresses", () => {
	test("nothing redirects while the new shell is off", async () => {
		expect(await legacyRedirect("north", url("/north/w/main/files"), lookups, { enabled: false })).toBeNull();
	});

	test("a row applies once its place is built", async () => {
		expect(placeBuilt("files")).toBe(true);
		expect((await legacyRedirect("north", url("/north/w/main/files"), lookups, { enabled: true }))?.href).toBe("/north/ACME/files");
		expect((await legacyRedirect("north", url("/north/w/main/apps"), lookups, { enabled: true }))?.href).toBe("/north/ACME/apps");
	});

	test("a row whose place is not built yet leaves the old page", async () => {
		expect(placeBuilt("items")).toBe(false);
		expect(placeBuilt("settings")).toBe(false);
		expect(await legacyRedirect("north", url("/north/w/main/c/fix"), lookups, { enabled: true })).toBeNull();
		// The settings dialogs keep opening over the page until Settings has its pages.
		expect(await legacyRedirect("north", url("/north?org-settings=members"), lookups, { enabled: true })).toBeNull();
		expect((await legacyRedirect("north", url("/north/w/main/c/fix"), lookups, { enabled: true, built: () => true }))?.href).toBe("/north/ACME/items/ACME-12");
	});

	test("the cheap check", () => {
		expect(maybeLegacy("north", url("/north/w/main"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items?runner=r1"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items"))).toBe(false);
		expect(maybeLegacy("north", url("/north"))).toBe(false);
	});
});

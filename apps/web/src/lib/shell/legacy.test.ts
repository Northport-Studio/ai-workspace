// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { RedirectLookups } from "@yard/shared/redirects";
import { legacyRedirect, maybeFolded, maybeLegacy, placeBuilt } from "./legacy.ts";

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
		// Items is built (wave 7): an old container page opens the item.
		expect(placeBuilt("items")).toBe(true);
		expect((await legacyRedirect("north", url("/north/w/main/c/fix"), lookups, { enabled: true }))?.href).toBe("/north/ACME/items/ACME-12");
	});

	test("a row whose place is not built yet leaves the old page", async () => {
		expect(await legacyRedirect("north", url("/north/w/main/c/fix"), lookups, { enabled: true, built: () => false })).toBeNull();
		expect(await legacyRedirect("north", url("/north?org-settings=members"), lookups, { enabled: true, built: () => false })).toBeNull();
	});

	test("Settings has its pages (O1): the settings dialogs and old settings pages open them", async () => {
		expect(placeBuilt("settings")).toBe(true);
		expect((await legacyRedirect("north", url("/north?org-settings=members"), lookups, { enabled: true }))?.href).toBe("/north/settings/members");
		expect((await legacyRedirect("north", url("/north/runners"), lookups, { enabled: true }))?.href).toBe("/north/settings/machines");
	});

	test("a folded mod's old page goes to its app with either shell (O59)", async () => {
		for (const [old, to] of [
			["/north/w/main/plan?task=T-42", "/north/ACME/items/ACME-42"],
			["/north/w/main/tickets", "/north/ACME/items"],
			["/north/w/main/everything", "/north/ACME/files"],
			["/north/w/main/mods/plan/settings", "/north/ACME/items"],
			["/north/ACME/mods/tickets", "/north/ACME/items"],
			// Their pages are the new shell's now (A46, A57): no old page is kept for them.
			["/north/w/main/prototypes", "/north/ACME/prototypes"],
			["/north/w/main/actions", "/north/ACME/automations"],
		]) {
			expect(maybeFolded("north", url(old!))).toBe(true);
			expect((await legacyRedirect("north", url(old!), lookups, { enabled: false }))?.href).toBe(to!);
		}
		// Not folded, or still an old-shell page: the old shell keeps it.
		expect(maybeFolded("north", url("/north/w/main/docs"))).toBe(false);
		expect(maybeFolded("north", url("/north/w/main/calendar"))).toBe(false);
		expect(maybeFolded("north", url("/north/ACME/mods/calendar"))).toBe(false);
	});

	test("the cheap check", () => {
		expect(maybeLegacy("north", url("/north/w/main"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items?runner=r1"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items"))).toBe(false);
		expect(maybeLegacy("north", url("/north"))).toBe(false);
	});
});

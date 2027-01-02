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
	test("a row applies once its place is built", async () => {
		expect(placeBuilt("files")).toBe(true);
		expect((await legacyRedirect("north", url("/north/w/main/files"), lookups))?.href).toBe("/north/ACME/files");
		expect((await legacyRedirect("north", url("/north/w/main/apps"), lookups))?.href).toBe("/north/ACME/apps");
		// Items is built (wave 7): an old container page opens the item.
		expect(placeBuilt("items")).toBe(true);
		expect((await legacyRedirect("north", url("/north/w/main/c/fix"), lookups))?.href).toBe("/north/ACME/items/ACME-12");
	});

	test("a row whose place is not built leaves the address alone", async () => {
		expect(await legacyRedirect("north", url("/north/w/main/c/fix"), lookups, { built: () => false })).toBeNull();
		expect(await legacyRedirect("north", url("/north?org-settings=members"), lookups, { built: () => false })).toBeNull();
	});

	test("Settings has its pages (O1): the old settings dialogs' openers go to them (O58)", async () => {
		expect(placeBuilt("settings")).toBe(true);
		expect((await legacyRedirect("north", url("/north?org-settings=members"), lookups))?.href).toBe("/north/settings/members");
		expect((await legacyRedirect("north", url("/north/ACME/items?org-settings=general"), lookups))?.href).toBe("/north/settings/general");
		expect((await legacyRedirect("north", url("/north/runners"), lookups))?.href).toBe("/north/settings/machines");
		expect((await legacyRedirect("north", url("/north?runners"), lookups))?.href).toBe("/north/settings/machines");
		const account = await legacyRedirect("north", url("/north/all?account=security"), lookups);
		expect(account?.href.startsWith("/north/settings/")).toBe(true);
		expect(account?.row).toBe("dialog-account");
		const project = await legacyRedirect("north", url("/north/w/main?settings=processes"), lookups);
		expect(project?.href.startsWith("/north/")).toBe(true);
		expect(project?.href).toContain("settings");
		expect(project?.href).not.toContain("?settings=");
	});

	test("a folded mod's old page goes to its app (O59)", async () => {
		for (const [old, to] of [
			["/north/w/main/plan?task=T-42", "/north/ACME/items/ACME-42"],
			["/north/w/main/tickets", "/north/ACME/items"],
			["/north/w/main/everything", "/north/ACME/files"],
			["/north/w/main/mods/plan/settings", "/north/ACME/items"],
			["/north/ACME/mods/tickets", "/north/ACME/items"],
			["/north/w/main/prototypes", "/north/ACME/prototypes"],
			["/north/w/main/actions", "/north/ACME/automations"],
		]) {
			expect(maybeFolded("north", url(old!))).toBe(true);
			expect((await legacyRedirect("north", url(old!), lookups))?.href).toBe(to!);
		}
		expect(maybeFolded("north", url("/north/w/main/jira"))).toBe(false);
		expect(maybeFolded("north", url("/north/ACME/mods/jira"))).toBe(false);
	});

	test("a removed app's address opens the project's home", async () => {
		for (const old of ["/north/ACME/calendar", "/north/ACME/canvas/sht_1", "/north/ACME/mods/studio"]) {
			expect(maybeFolded("north", url(old))).toBe(true);
			expect((await legacyRedirect("north", url(old), lookups))?.href).toBe("/north/ACME");
		}
		expect((await legacyRedirect("north", url("/north/w/main/studio"), lookups))?.href).toBe("/north/ACME");
		expect(maybeFolded("north", url("/north/ACME/items"))).toBe(false);
	});

	test("the cheap check", () => {
		expect(maybeLegacy("north", url("/north/w/main"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items?runner=r1"))).toBe(true);
		expect(maybeLegacy("north", url("/north/all?account=general"))).toBe(true);
		expect(maybeLegacy("north", url("/north/ACME/items"))).toBe(false);
		expect(maybeLegacy("north", url("/north"))).toBe(false);
	});
});

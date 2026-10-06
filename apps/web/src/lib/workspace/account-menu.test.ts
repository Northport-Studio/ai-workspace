// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { accountMenuItems } from "./account-menu.ts";

describe("the account menu", () => {
	test("an admin gets the organization's settings, in order, with the lines between the groups", () => {
		const items = accountMenuItems({ orgSlug: "northport", orgAdmin: true });
		expect(items.map((item) => item.label)).toEqual(["Workspace settings", "Organization settings", "Account settings", "Runners", "Hosters", "Sign out"]);
		expect(items.filter((item) => item.divider).map((item) => item.id)).toEqual(["runners", "signout"]);
		expect(Object.fromEntries(items.map((item) => [item.id, item.href]))).toEqual({
			settings: undefined,
			"org-settings": "/northport/settings",
			account: "/account",
			runners: "/northport/runners",
			hosters: "/northport/hosters",
			signout: undefined,
		});
	});

	test("a member who is not an admin does not see the organization's settings", () => {
		const items = accountMenuItems({ orgSlug: "northport", orgAdmin: false });
		expect(items.map((item) => item.id)).toEqual(["settings", "account", "runners", "hosters", "signout"]);
	});
});

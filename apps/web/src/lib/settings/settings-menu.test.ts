// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";

// The tab helpers open dialogs with `goto`; only their addresses are read here.
mock.module("$app/navigation", () => ({ goto: async () => {} }));
const { pageScope, settingsScopes } = await import("./settings-menu.ts");

const org = { id: "o1", name: "Northport Studio" };
const user = { id: "u1", name: "Alex Kim" };

describe("settingsScopes", () => {
	test("a workspace page: the workspace, its runner, the organisation and the account, each opening its dialog over the page", () => {
		const scopes = settingsScopes({ url: "/northport/w/assets/files?x=1", page: "workspace", workspace: { name: "Assets", repoCount: 1 }, runner: { id: "r1", name: "hel-1" }, org, user, runnersHref: "/northport/runners" });
		expect(scopes.map((s) => s.id)).toEqual(["workspace", "runner", "org", "account"]);
		const [workspace, runner, organisation, account] = scopes;
		expect(workspace!.entries[0]!.href).toBe("/northport/w/assets/files?x=1&settings=general");
		expect(workspace!.entries.find((e) => e.id === "runner")!.detail).toBe("hel-1, move to another");
		expect(workspace!.entries.find((e) => e.id === "repositories")!.detail).toBe("1 connected");
		expect(runner!.entries.find((e) => e.id === "hosting")!.href).toBe("/northport/w/assets/files?x=1&runner=r1&runner-tab=hosting");
		expect(organisation!.entries.find((e) => e.id === "members")!.href).toBe("/northport/w/assets/files?x=1&org-settings=members");
		expect(account!.entries.find((e) => e.id === "appearance")!.href).toBe("/northport/w/assets/files?x=1&account=appearance");
		expect(pageScope("workspace")).toBe("workspace");
	});

	test("organisation pages list every runner; admin-only sections and instance admin only for admins", () => {
		const member = settingsScopes({ url: "/northport", page: "org", org, user, runners: [{ id: "r1", name: "hel-1" }, { id: "r2", name: "fra-gpu" }], runnersHref: "/northport/runners" });
		expect(member.map((s) => s.id)).toEqual(["runner", "org", "account"]);
		expect(member[0]!.detail).toBe("2 computers");
		expect(member[0]!.entries.map((e) => e.href)).toEqual(["/northport?runner=r1", "/northport?runner=r2", "/northport/runners"]);
		expect(member[1]!.entries.some((e) => e.id === "usage")).toBe(false);

		const admin = settingsScopes({ url: "/northport", page: "org", org, orgAdmin: true, user, instanceAdmin: true, runners: [], runnersHref: "/northport/runners" });
		expect(admin.find((s) => s.id === "org")!.entries.some((e) => e.id === "usage")).toBe(true);
		const instance = admin.find((s) => s.id === "admin")!;
		expect(instance.divider).toBe(true);
		expect(instance.entries[0]!.href).toBe("/admin");
		expect(instance.entries.find((e) => e.id === "runners")!.href).toBe("/admin/runners");
	});

	test("admin pages: the account and instance admin", () => {
		expect(settingsScopes({ url: "/admin/users", page: "admin", user, instanceAdmin: true }).map((s) => s.id)).toEqual(["account", "admin"]);
		expect(pageScope("admin")).toBe("admin");
	});
});

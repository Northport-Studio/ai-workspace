// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { classicHref, ORG_PAGE_SECTIONS, PROJECT_SECTIONS, SETTINGS_SECTIONS, sectionById, sectionHref } from "./registry.ts";
import { scoreSection, searchSettings, sectionAccess } from "./search.ts";

const ids = (list: readonly { id: string; level: string }[]) => list.map((s) => `${s.level}:${s.id}`);

describe("settings registry", () => {
	test("ids are unique within an address space", () => {
		const page = ORG_PAGE_SECTIONS.map((s) => s.id);
		expect(new Set(page).size).toBe(page.length);
		const project = PROJECT_SECTIONS.map((s) => s.id);
		expect(new Set(project).size).toBe(project.length);
	});
	test("the redirect table's targets are sections", () => {
		for (const id of ["general", "members", "github", "machines", "agents", "account", "secrets", "notifications", "agent-context", "github-accounts", "logins", "personal-api-keys"]) expect(sectionById(id, "org-page")).toBeDefined();
		for (const id of ["general", "access", "members", "items", "automations", "repos", "agents", "resources", "processes", "field-access"]) expect(sectionById(id, "project")).toBeDefined();
	});
	test("addresses", () => {
		expect(sectionHref("north", { id: "members", level: "org" })).toBe("/north/settings/members");
		expect(sectionHref("north", { id: "repos", level: "project" }, "SHED")).toBe("/north/SHED/settings/repos");

		expect(classicHref("north", { kind: "mods" }, { slug: "shed", key: "SHED" })).toBe("/north/SHED/mods");
		expect(classicHref("north", { kind: "mods" })).toBe("/north/mods");
	});
});

describe("find a setting", () => {
	test("an empty query lists every section, in order", () => {
		expect(ids(searchSettings(SETTINGS_SECTIONS, "  "))).toEqual(ids(SETTINGS_SECTIONS));
	});
	test("a title beats a keyword", () => {
		const found = searchSettings(SETTINGS_SECTIONS, "secrets");
		expect(found[0]?.id).toBe("secrets");
	});
	test("words inside a section find it", () => {
		expect(searchSettings(ORG_PAGE_SECTIONS, "passkey").map((s) => s.id)).toEqual(["security"]);
		expect(searchSettings(ORG_PAGE_SECTIONS, "dark").map((s) => s.id)).toEqual(["appearance"]);
		expect(searchSettings(ORG_PAGE_SECTIONS, "vault")[0]?.id).toBe("secrets");
	});
	test("hiding a feature for yourself is You → Features, beside the org's Features", () => {
		const found = searchSettings(ORG_PAGE_SECTIONS, "hide for me").map((s) => `${s.level}:${s.id}`);
		expect(found[0]).toBe("you:my-features");
		expect(searchSettings(ORG_PAGE_SECTIONS, "calendar").map((s) => s.id)).toEqual(expect.arrayContaining(["my-features", "features"]));
		expect(searchSettings(ORG_PAGE_SECTIONS, "calendar").map((s) => s.id)).not.toContain("appearance");
	});
	test("every word must match; case and accents do not count", () => {
		expect(searchSettings(ORG_PAGE_SECTIONS, "Thème").length).toBeGreaterThan(0);
		expect(searchSettings(ORG_PAGE_SECTIONS, "api keys").map((s) => s.id)).toEqual(["personal-api-keys", "api-keys"]);
		expect(searchSettings(ORG_PAGE_SECTIONS, "passkey billing")).toEqual([]);
		expect(searchSettings(ORG_PAGE_SECTIONS, "zzzz")).toEqual([]);
	});
	test("a title prefix scores highest", () => {
		const members = sectionById("members", "org-page")!;
		const general = sectionById("general", "org-page")!;
		expect(scoreSection(members, "mem")).toBeGreaterThan(scoreSection(general, "mem"));
	});
});

describe("admin-only sections", () => {
	const usage = sectionById("usage", "org-page")!;
	const billing = sectionById("billing", "org-page")!;
	const orgKeys = sectionById("api-keys", "org-page")!;
	const general = sectionById("general", "org-page")!;
	test("are Usage, Billing and the org's API keys", () => {
		expect(ORG_PAGE_SECTIONS.filter((s) => s.admin).map((s) => s.id)).toEqual(["usage", "billing", "api-keys"]);
	});
	test("are disabled, with the reason, for a member", () => {
		for (const s of [usage, billing, orgKeys]) expect(sectionAccess(s, { isAdmin: false, orgName: "Northport" })).toEqual({ disabled: true, reason: "Only admins of Northport can open this" });
		expect(sectionAccess(general, { isAdmin: false })).toEqual({ disabled: false, reason: null });
	});
	test("open for an admin", () => {
		for (const s of [usage, billing, orgKeys]) expect(sectionAccess(s, { isAdmin: true }).disabled).toBe(false);
	});
	test("are still found by the search, so a member learns why", () => {
		expect(searchSettings(ORG_PAGE_SECTIONS, "invoice").map((s) => s.id)).toEqual(["billing"]);
	});
});

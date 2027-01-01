// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Person } from "./people.svelte.ts";

// Leaving navigates away; nothing here does, and SvelteKit's module is not there under bun.
mock.module("$app/navigation", () => ({ goto: async () => {} }));
const { grantOptions, grantToast, grantValue, canChangeGrant } = await import("../../access-tab.svelte.ts");
const { LAST_OWNER_REASON, leaveBlocked, leaveBody } = await import("./leave.svelte.ts");
const { hasProjectRoles, PROJECT_ROLE_OPTIONS, projectsToAdd, withProjectRole } = await import("./people.svelte.ts");

const projects: Person["projects"] = [
	{ id: "w1", name: "Atlas", role: "editor" },
	{ id: "w3", name: "Comet", role: "viewer" },
];

describe("a person's project roles (People → Projects…)", () => {
	test("owners and admins have no project roles to change", () => {
		expect(hasProjectRoles({ role: "owner" })).toBe(false);
		expect(hasProjectRoles({ role: "admin" })).toBe(false);
		expect(hasProjectRoles({ role: "member" })).toBe(true);
		expect(hasProjectRoles({ role: "guest" })).toBe(true);
		expect(PROJECT_ROLE_OPTIONS.map((o) => o.value)).toEqual(["editor", "viewer", "none"]);
	});

	test("projects to add leave out the ones they are on", () => {
		const all = [{ value: "w1", label: "Atlas" }, { value: "w2", label: "Beacon" }, { value: "w3", label: "Comet" }];
		expect(projectsToAdd({ projects }, all)).toEqual([{ value: "w2", label: "Beacon" }]);
	});

	test("a change is applied in place, added in name order, or removed", () => {
		expect(withProjectRole(projects, { id: "w1", name: "Atlas" }, "viewer")[0]?.role).toBe("viewer");
		expect(withProjectRole(projects, { id: "w2", name: "Beacon" }, "editor").map((p) => p.name)).toEqual(["Atlas", "Beacon", "Comet"]);
		expect(withProjectRole(projects, { id: "w3", name: "Comet" }, "none").map((p) => p.id)).toEqual(["w1"]);
	});

	test("the People page offers Projects… and the dialog", () => {
		const page = readFileSync(new URL("./PeopleSection.svelte", import.meta.url), "utf8");
		expect(page).toContain("system.openRoles(person)");
		expect(page).toContain("<ProjectRolesDialog");
	});
});

describe("a member's role from the project's members list (Settings → Access)", () => {
	test("org owners and admins keep full access; others can be changed", () => {
		expect(canChangeGrant({ orgRole: "admin" })).toBe(false);
		expect(canChangeGrant({ orgRole: "member" })).toBe(true);
	});

	test("the value is their own grant, or none when access comes from the org", () => {
		expect(grantValue({ role: "viewer", explicit: true })).toBe("viewer");
		expect(grantValue({ role: "editor", explicit: false })).toBe("none");
		expect(grantOptions("edit")[2]?.label).toBe("As the organization (can edit)");
		expect(grantOptions("none")[2]?.label).toBe("No access");
	});

	test("the toast says what they have now", () => {
		expect(grantToast("Sam", "editor", null)).toBe("Sam is an editor of this project now");
		expect(grantToast("Sam", "none", { role: "viewer" } as never)).toBe("Sam has the organization's access now");
		expect(grantToast("Sam", "none", null)).toBe("Sam no longer has access to this project");
	});
});

describe("leaving an organization", () => {
	const members = [
		{ userId: "u1", role: "owner" },
		{ userId: "u2", role: "member" },
	];

	test("the only owner cannot leave and is told why; others can", () => {
		expect(leaveBlocked("u1", members)).toBe(LAST_OWNER_REASON);
		expect(leaveBlocked("u2", members)).toBeNull();
		expect(leaveBlocked("u1", [...members, { userId: "u3", role: "owner" }])).toBeNull();
	});

	test("the confirm says what is lost", () => {
		expect(leaveBody("Northport", "member")).toContain("every project in Northport.");
		expect(leaveBody("Northport", "guest")).toContain("you were given");
	});

	test("People and General both offer it", () => {
		expect(readFileSync(new URL("./PeopleSection.svelte", import.meta.url), "utf8")).toContain("system.leave.ask");
		expect(readFileSync(new URL("../org-general/OrgGeneralSection.svelte", import.meta.url), "utf8")).toContain('id: "leave"');
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inWorkspace, matchRoute, modulePart, modulesOf, moduleRoutes, workspacePath } from "./modules.ts";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../../../../../mods");

/** The modules of a folder of mods, as the app's glob finds them (`…/mods/<mod>/pages/<route>.svelte`). */
function scan(dir: string) {
	const files: Record<string, () => Promise<{ default: never }>> = {};
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const mod = entry.name;
		// @ts-expect-error Bun's global, from `bun test`.
		for (const path of new Bun.Glob("pages/**/*.svelte").scanSync({ cwd: join(dir, mod) })) files[`../../../../../mods/${mod}/${path}`] = () => Promise.reject(new Error("not loaded"));
	}
	return modulesOf(files);
}

describe("modules from the mods' own folders", () => {
	// Mods are add-ons (D5): the parts of Yard (plan, calendar, actions, monitors…) are core pages now, so the
	// route shapes below come from a folder made up for the test; the real folder still gives Studio its page.
	const page = () => Promise.reject(new Error("not loaded"));
	const modules = modulesOf({
		"../../../../../mods/actions/pages/actions.svelte": page,
		"../../../../../mods/actions/pages/actions/[action].svelte": page,
		"../../../../../mods/actions/pages/actions/[action]/edit.svelte": page,
		"../../../../../mods/monitors/pages/monitors.svelte": page,
		"../../../../../mods/monitors/pages/monitors/flows/[id]/edit.svelte": page,
	} as never);

	test("each mod with a pages/ folder is a module named by its folder; the page itself comes first", () => {
		const real = scan(root);
		expect(moduleRoutes(real, "yard:studio")).toEqual(["/studio"]);
		expect(moduleRoutes(real, "yard:plan")).toEqual([]);
		expect(moduleRoutes(real, "yard:calendar")).toEqual([]);
		expect(moduleRoutes(modules, "yard:actions")[0]).toBe("/actions");
		expect(moduleRoutes(modules, "yard:monitors")[0]).toBe("/monitors");
		expect(moduleRoutes(modules, "yard:monitors")).toContain("/monitors/flows/[id]/edit");
	});

	test("a copied folder under another name is a module of its own, with the same addresses", () => {
		const files = { "../../../../../mods/acme-plan/pages/plan.svelte": () => Promise.reject(new Error("x")), "../../../../../mods/acme-plan/pages/calendar.svelte": () => Promise.reject(new Error("x")) };
		expect(Object.keys(modulesOf(files))).toEqual(["yard:acme-plan"]);
		expect(moduleRoutes(modulesOf(files), "yard:acme-plan").sort()).toEqual(["/calendar", "/plan"]);
	});

	test("an address under the workspace", () => {
		expect(workspacePath("/northport/w/shop/monitors/flows/f1")).toBe("/monitors/flows/f1");
		expect(workspacePath("/northport/w/shop/plan/")).toBe("/plan");
		expect(workspacePath("/northport/w/shop")).toBe("/");
		expect(workspacePath("/northport/settings")).toBeNull();
		expect(workspacePath("/northport/SHOP/calendar/c1")).toBe("/calendar/c1");
		expect(workspacePath("/northport/SHOP")).toBe("/");
		expect(workspacePath("/northport/all/calendar")).toBeNull();
		expect(workspacePath(null)).toBeNull();
	});

	test("an address a mod names opens under the workspace the page is in", () => {
		const at = "/northport/w/shop/tickets";
		expect(inWorkspace("/c/fix-login", at)).toBe("/northport/w/shop/c/fix-login");
		// The address the docs once gave for a project opens at its route; the list of projects stays.
		expect(inWorkspace("/projects/fix-login", at)).toBe("/northport/w/shop/c/fix-login");
		expect(inWorkspace("/projects/fix-login?tab=changes", at)).toBe("/northport/w/shop/c/fix-login?tab=changes");
		expect(inWorkspace("/projects", at)).toBe("/northport/w/shop/projects");
		expect(inWorkspace("/plan?task=tsk_1", at)).toBe("/northport/w/shop/plan?task=tsk_1");
		expect(inWorkspace("/", at)).toBe("/northport/w/shop");
		expect(inWorkspace("/northport/w/shop/inbox", at)).toBe("/northport/w/shop/inbox");
		expect(inWorkspace("/calendar?day=1", "/northport/SHOP/calendar")).toBe("/northport/SHOP/calendar?day=1");
		expect(inWorkspace("//evil.example/x", at)).toBeNull();
		expect(inWorkspace("https://evil.example", at)).toBeNull();
		expect(inWorkspace("/projects/x", "/northport/settings")).toBeNull();
	});

	test("a route matches its address and gives its params", () => {
		expect(matchRoute("/actions/[action]/runs/[run]", "/actions/deploy/runs/r%201")).toEqual({ action: "deploy", run: "r 1" });
		expect(matchRoute("/actions/[action]", "/actions/deploy/edit")).toBeNull();
		expect(matchRoute("/plan", "/plan")).toEqual({});
		expect(matchRoute("/plan", "/calendar")).toBeNull();
	});

	test("a module draws the address's part, or its first", () => {
		const at = (src: string, path: string | null) => modulePart(modules, src, path);
		expect(at("yard:actions", "/o/w/ws/actions/deploy/edit")).toMatchObject({ part: { route: "/actions/[action]/edit" }, params: { action: "deploy" } });
		expect(at("yard:actions", "/o/w/ws/plan")).toMatchObject({ part: { route: "/actions" }, params: {} });
		expect(at("yard:actions", null)).toMatchObject({ part: { route: "/actions" } });
		expect(at("yard:nope", null)).toBeNull();
	});
});

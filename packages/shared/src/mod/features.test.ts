import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkModFiles, FEATURE_DEFS, FEATURES, featureOfMod, featureOfModule, featureOfOp, featureOffMessage, featureOfPlace, featureOfRoute, featureOfSheet, isYardModule, shellParts, yardModules } from "./index.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);

describe("Yard's features as mods (plan 05)", () => {
	test("each feature has its By Yard mod in the repo, which says it is that feature", () => {
		const root = join(import.meta.dir, "../../../../mods");
		for (const key of FEATURES) {
			const file = join(root, FEATURE_DEFS[key].mod, "mod.json");
			expect(existsSync(file)).toBe(true);
			const manifest = JSON.parse(readFileSync(file, "utf8")) as { feature?: string; by?: string };
			expect(manifest).toMatchObject({ feature: key, by: "yard" });
		}
	});

	test("a box command and a place belong to their feature; the core's belong to none", () => {
		expect(featureOfOp("monitors.list")).toBe("health");
		expect(featureOfOp("incidents.list")).toBe("health");
		expect(featureOfOp("insights.ask")).toBe("insights");
		expect(featureOfOp("feedback")).toBe("feedback");
		expect(featureOfOp("apps.propose")).toBe("hosting");
		expect(featureOfOp("task.add")).toBe("plan");
		expect(featureOfOp("mods.list")).toBeNull();
		expect(featureOfOp("projects.list")).toBeNull();
		expect(featureOfPlace("monitors")).toBe("health");
		expect(featureOfPlace("calendar")).toBe("plan");
		expect(featureOfPlace("prototype")).toBe("prototypes");
		expect(featureOfPlace("studio")).toBe("studio");
		expect(featureOfPlace("home")).toBeNull();
		expect(featureOfPlace("mods")).toBeNull();
	});

	test("a copy keeps the feature; another mod may not claim it", () => {
		expect(featureOfMod("health-checks", "health")).toBe("health");
		expect(featureOfMod("health-checks", undefined)).toBeNull();
		const claimed = checkModFiles({ "mod.json": JSON.stringify({ id: "my-checks", name: "Mine", version: "1.0.0", feature: "health" }) }, parse, "my-checks");
		expect(claimed.problems.map((p) => p.path)).toContain("mod.json#feature");
		const page = JSON.stringify({ id: "page", title: "Monitors", slot: "pane.tab", body: [{ module: { src: "yard:health-checks" } }] });
		const copy = checkModFiles({ "mod.json": JSON.stringify({ id: "health-checks", name: "Health checks", version: "1.0.1", feature: "health", views: ["views/page.json"] }), "views/page.json": page }, parse, "health-checks");
		expect(copy.problems).toEqual([]);
	});

	test("a feature's page view draws its page: an empty body is refused, a module must be one of Yard's", () => {
		const manifest = JSON.stringify({ id: "health-checks", name: "Health checks", version: "1.0.1", feature: "health", views: ["views/page.json"] });
		const check = (body: unknown[]) => checkModFiles({ "mod.json": manifest, "views/page.json": JSON.stringify({ id: "page", title: "Monitors", slot: "pane.tab", body }) }, parse, "health-checks").problems;
		expect(check([]).map((p) => p.message).join()).toContain("the page draws nothing");
		expect(check([{ module: { src: "yard:nope" } }]).map((p) => p.message).join()).toContain("not one of Yard's modules");
		// Elements of its own in place of Yard's page, or around it.
		expect(check([{ text: "Our own monitors page" }])).toEqual([]);
		expect(check([{ text: "Above" }, { module: { src: "yard:health-checks" } }])).toEqual([]);
		// A mod's own code is never a module: it runs in a frame.
		expect(check([{ module: { src: "https://evil.example/x.js" } }]).map((p) => p.message).join()).toContain("runs in a frame");
	});

	test("Yard's modules are the pages of its features, named by their mods", () => {
		expect(yardModules()).toContain("yard:plan");
		expect(yardModules()).toContain("yard:health-checks");
		expect(yardModules()).not.toContain("yard:sidebar");
		expect(yardModules()).not.toContain("yard:messages");
		expect(isYardModule("yard:docs")).toBe(true);
		expect(featureOfModule("yard:health-checks")).toBe("health");
		expect(featureOfModule("yard:composer")).toBeNull();
		expect(featureOfModule("plan")).toBeNull();
	});

	test("a copy of a feature with a page keeps its page view; a part of the frame has none to keep", () => {
		const pageless = checkModFiles({ "mod.json": JSON.stringify({ id: "docs", name: "Docs", version: "1.0.1", feature: "docs" }) }, parse, "docs");
		expect(pageless.problems.map((p) => p.path)).toEqual(["views/page.json"]);
		const frame = checkModFiles({ "mod.json": JSON.stringify({ id: "sidebar", name: "Sidebar", version: "1.0.1", feature: "sidebar" }) }, parse, "sidebar");
		expect(frame.problems).toEqual([]);
	});

	test("a REST route belongs to its feature; the core's and look-alikes belong to none (plan 17)", () => {
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/actions")).toBe("actions");
		expect(featureOfRoute("post", "/v1/actions/{id}/runs")).toBe("actions");
		expect(featureOfRoute("GET", "/v1/workspaces/:ws/monitors/flows")).toBe("health");
		expect(featureOfRoute("GET", "/v1/status/{slug}/history")).toBe("health");
		expect(featureOfRoute("GET", "/v1/status/unsubscribe/{token}")).toBeNull();
		expect(featureOfRoute("GET", "/v1/containers/{id}/apps")).toBe("hosting");
		expect(featureOfRoute("PATCH", "/v1/tasks/{id}")).toBe("plan");
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/sheets")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/docs")).toBe("docs");
		// A prefix holds what is under it, not a longer name.
		expect(featureOfRoute("GET", "/v1/actions-library")).toBeNull();
		expect(featureOfRoute("POST", "/v1/feedback")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/containers")).toBeNull();
		expect(featureOfSheet("canvas")).toBeNull();
		expect(featureOfSheet("tab")).toBe("docs");
		expect(featureOfSheet("investigation")).toBeNull();
	});

	test("each feature with a page has its page view in its mod (plan 17)", () => {
		const root = join(import.meta.dir, "../../../../mods");
		for (const key of FEATURES) {
			if (!FEATURE_DEFS[key].places.length) continue;
			const dir = join(root, FEATURE_DEFS[key].mod);
			const manifest = JSON.parse(readFileSync(join(dir, "mod.json"), "utf8")) as { views?: string[] };
			expect(manifest.views).toContain("views/page.json");
			// Every file of the mod: a feature may add actions, rules and other views beside its page (Studio does).
			const files = Object.fromEntries([...new Bun.Glob("**/*").scanSync({ cwd: dir })].map((path) => [path, readFileSync(join(dir, path), "utf8")]));
			const checked = checkModFiles(files, parse, FEATURE_DEFS[key].mod);
			expect(checked.problems).toEqual([]);
			const pages = checked.views.filter((v) => v.path === "views/page.json");
			expect(pages.map((v) => ({ path: v.path, id: v.view.id, slots: v.view.slots }))).toEqual([{ path: "views/page.json", id: "page", slots: ["pane.tab"] }]);
			// The view is the page: it draws Yard's page module, by its mod's name.
			expect(pages[0]!.view.body).toEqual([{ type: "module", src: `yard:${FEATURE_DEFS[key].mod}` }]);
		}
	});

	test("the workspace shell's parts are features: each part goes with its mod, the rest stays (the whole app as mods)", () => {
		expect(shellParts([])).toEqual({ sidebar: true, composer: true, preview: true, running: true, everything: true });
		expect(shellParts(new Set(["sidebar", "health"] as const))).toEqual({ sidebar: false, composer: true, preview: true, running: true, everything: true });
		expect(shellParts(["sidebar", "composer", "preview", "running", "everything"])).toEqual({ sidebar: false, composer: false, preview: false, running: false, everything: false });
		// Running and Everything are pages (their page view gates them); the others are parts of the frame with no routes.
		expect(featureOfPlace("running")).toBe("running");
		expect(featureOfPlace("files")).toBe("everything");
		for (const key of ["sidebar", "composer", "preview", "running", "everything"] as const) {
			expect(FEATURE_DEFS[key]).toMatchObject({ mod: key, routes: [], ops: [] });
			expect(featureOfMod(key, key)).toBe(key);
		}
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/apps/running")).toBe("hosting");
		expect(featureOfOp("previews.list")).toBe("hosting");
	});

	test("the message says what is off and that nothing was removed", () => {
		expect(featureOffMessage("health")).toContain("Health checks is turned off here");
		expect(featureOffMessage("health")).toContain("nothing it kept was removed");
	});
});

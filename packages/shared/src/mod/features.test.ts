import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkModFiles, FEATURE_DEFS, FEATURES, featureMods, featureOfMod, featureOfOp, featureOffMessage, featureOfRoute, featureOfSheet, shellParts } from "./index.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);
const root = join(import.meta.dir, "../../../../mods");

describe("Yard's features as mods (plan 05)", () => {
	test("each feature is claimed by a By Yard mod in the repo, whatever its folder is called", () => {
		const claimed = new Set<string>();
		for (const dir of readdirSync(root).filter((name) => existsSync(join(root, name, "mod.json")))) {
			const manifest = JSON.parse(readFileSync(join(root, dir, "mod.json"), "utf8")) as { feature?: string; by?: string };
			if (manifest.feature) claimed.add(manifest.feature);
		}
		for (const key of FEATURES) expect({ key, claimed: claimed.has(key) }).toEqual({ key, claimed: true });
	});

	test("the table names no mod: only what the core serves", () => {
		for (const key of FEATURES) expect(Object.keys(FEATURE_DEFS[key]).sort()).toEqual(["name", "ops", "routes"]);
	});

	test("a box command belongs to its feature; the core's belong to none", () => {
		expect(featureOfOp("monitors.list")).toBe("health");
		expect(featureOfOp("incidents.list")).toBe("health");
		expect(featureOfOp("insights.ask")).toBe("insights");
		expect(featureOfOp("feedback")).toBe("feedback");
		expect(featureOfOp("apps.propose")).toBe("hosting");
		expect(featureOfOp("task.add")).toBe("plan");
		expect(featureOfOp("mods.list")).toBeNull();
		expect(featureOfOp("projects.list")).toBeNull();
	});

	test("any mod may claim a feature, under any name: the person chose to install it", () => {
		expect(featureOfMod("health")).toBe("health");
		expect(featureOfMod("nope")).toBeNull();
		expect(featureOfMod(undefined)).toBeNull();
		const page = JSON.stringify({ id: "page", title: "Monitors", slot: "pane.tab", body: [{ module: { src: "yard:health-checks" } }] });
		const mine = checkModFiles({ "mod.json": JSON.stringify({ id: "my-checks", name: "Mine", version: "1.0.0", feature: "health", views: ["views/page.json"] }), "views/page.json": page }, parse, "my-checks");
		expect(mine.problems).toEqual([]);
		// A feature with no page of its own is fine: its routes and commands are what the claim switches.
		const pageless = checkModFiles({ "mod.json": JSON.stringify({ id: "acme-docs", name: "Docs", version: "1.0.1", feature: "docs" }) }, parse, "acme-docs");
		expect(pageless.problems).toEqual([]);
	});

	test("the person's or the workspace's own claimant comes before Yard's", () => {
		const mods = [
			{ id: "plan", feature: "plan", source: "byyard" },
			{ id: "acme-plan", feature: "plan", source: "workspace" },
			{ id: "jira", feature: null, source: "workspace" },
		];
		expect(featureMods(mods, "plan").map((m) => m.id)).toEqual(["acme-plan", "plan"]);
		expect(featureMods(mods, "insights")).toEqual([]);
	});

	test("a page view must draw something: an empty body is refused, a module must be one of Yard's", () => {
		const manifest = JSON.stringify({ id: "my-checks", name: "Health checks", version: "1.0.1", views: ["views/page.json"] });
		const check = (body: unknown[], modules?: string[]) =>
			checkModFiles({ "mod.json": manifest, "views/page.json": JSON.stringify({ id: "page", title: "Monitors", slot: "pane.tab", body }) }, parse, "my-checks", { modules }).problems;
		expect(check([]).map((p) => p.message).join()).toContain("the page draws nothing");
		// Only the modules this build ships, when the caller knows them.
		expect(check([{ module: { src: "yard:nope" } }], ["yard:health-checks"]).map((p) => p.message).join()).toContain("not one of Yard's modules");
		expect(check([{ module: { src: "yard:health-checks" } }], ["yard:health-checks"])).toEqual([]);
		// Elements of its own in place of Yard's page, or around it.
		expect(check([{ text: "Our own monitors page" }])).toEqual([]);
		expect(check([{ text: "Above" }, { module: { src: "yard:health-checks" } }])).toEqual([]);
		// A mod's own code is never a module: it runs in a frame.
		expect(check([{ module: { src: "https://evil.example/x.js" } }]).map((p) => p.message).join()).toContain("runs in a frame");
	});

	test("a REST route the core serves belongs to its feature; the core's and look-alikes belong to none (plan 17)", () => {
		expect(featureOfRoute("GET", "/v1/workspaces/:ws/conversations")).toBe("messages");
		expect(featureOfRoute("post", "/v1/conversations/{id}/read")).toBe("messages");
		expect(featureOfRoute("GET", "/v1/status/{slug}/history")).toBe("health");
		expect(featureOfRoute("GET", "/v1/status/unsubscribe/{token}")).toBeNull();
		expect(featureOfRoute("GET", "/v1/containers/{id}/apps")).toBe("hosting");
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/sheets")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/docs")).toBe("docs");
		// A route in a mod's `api/` is its feature's by the mod that added it (the API's `lib/mods/routes.ts`): no line here.
		expect(featureOfRoute("PATCH", "/v1/tasks/{id}")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/actions")).toBeNull();
		// A prefix holds what is under it, not a longer name.
		expect(featureOfRoute("GET", "/v1/conversations-archive")).toBeNull();
		expect(featureOfRoute("POST", "/v1/feedback")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/containers")).toBeNull();
		expect(featureOfSheet("canvas")).toBeNull();
		expect(featureOfSheet("tab")).toBe("docs");
		expect(featureOfSheet("investigation")).toBeNull();
	});

	test("each By Yard mod with a page view checks clean, and its page draws its own folder's module", () => {
		for (const dir of readdirSync(root).filter((name) => existsSync(join(root, name, "mod.json")))) {
			const manifest = JSON.parse(readFileSync(join(root, dir, "mod.json"), "utf8")) as { views?: string[] };
			if (!manifest.views?.includes("views/page.json")) continue;
			// Every file of the mod but its pages (code Yard builds, not files the checker reads).
			const files = Object.fromEntries([...new Bun.Glob("**/*").scanSync({ cwd: join(root, dir) })].filter((path) => !path.startsWith("pages/")).map((path) => [path, readFileSync(join(root, dir, path), "utf8")]));
			const checked = checkModFiles(files, parse, dir);
			expect({ dir, problems: checked.problems }).toEqual({ dir, problems: [] });
			const page = checked.views.find((v) => v.path === "views/page.json");
			expect(page?.view.slots).toEqual(["pane.tab"]);
			const built = [...new Bun.Glob("pages/**/*.svelte").scanSync({ cwd: join(root, dir) })].length > 0;
			// A mod with built pages draws its own folder's module; one without (Tickets) draws plain files, a frame.
			if (built) expect(page?.view.body).toEqual([{ type: "module", src: `yard:${dir}` }]);
			else expect(page?.view.body.every((node) => node.type !== "module")).toBe(true);
		}
	});

	test("the workspace shell's parts are features: each part goes with its mod, the rest stays (the whole app as mods)", () => {
		expect(shellParts([])).toEqual({ sidebar: true, composer: true, preview: true, running: true, everything: true });
		expect(shellParts(new Set(["sidebar", "health"] as const))).toEqual({ sidebar: false, composer: true, preview: true, running: true, everything: true });
		expect(shellParts(["sidebar", "composer", "preview", "running", "everything"])).toEqual({ sidebar: false, composer: false, preview: false, running: false, everything: false });
		for (const key of ["sidebar", "composer", "preview", "running", "everything"] as const) expect(FEATURE_DEFS[key]).toMatchObject({ routes: [], ops: [] });
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/apps/running")).toBe("hosting");
		expect(featureOfOp("previews.list")).toBe("hosting");
	});

	test("the message says what is off and that nothing was removed", () => {
		expect(featureOffMessage("health")).toContain("Health checks is turned off here");
		expect(featureOffMessage("health")).toContain("nothing it kept was removed");
	});
});

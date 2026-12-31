import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ALWAYS_ON, checkModFiles, CORE_FEATURE_MODS, FEATURE_DEFS, FEATURES, featureOfOp, featureOffMessage, featureOfRoute, isFeature, shellParts, STAY_MODS } from "./index.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);
const root = join(import.meta.dir, "../../../../mods");

describe("Yard's core features (spec D5)", () => {
	test("calendar, insights, feedback, preview and research switch; composer, sidebar, messages and checklist are always on", () => {
		expect([...FEATURES]).toEqual(["calendar", "insights", "feedback", "preview", "research"]);
		expect([...ALWAYS_ON]).toEqual(["composer", "sidebar", "messages", "checklist"]);
		// Research was never a By Yard mod, so it is no folded mod id.
		expect([...CORE_FEATURE_MODS].sort()).toEqual([...FEATURES.filter((f) => f !== "research"), ...ALWAYS_ON].sort());
		for (const key of ALWAYS_ON) expect(isFeature(key)).toBe(false);
	});

	test("no mod is a feature: the add-ons that stay mods are integrations, not parts of Yard", () => {
		expect([...STAY_MODS]).toEqual(["studio", "local-models", "jira"]);
		for (const dir of readdirSync(root).filter((name) => existsSync(join(root, name, "mod.json")))) expect({ dir, core: (CORE_FEATURE_MODS as readonly string[]).includes(dir) }).toEqual({ dir, core: false });
	});

	test("the table holds only what the core serves", () => {
		for (const key of FEATURES) expect(Object.keys(FEATURE_DEFS[key]).sort()).toEqual(["description", "name", "ops", "routes"]);
	});

	test("a box command belongs to its feature; the core's belong to none", () => {
		expect(featureOfOp("insights.ask")).toBe("insights");
		expect(featureOfOp("feedback")).toBe("feedback");
		expect(featureOfOp("feedback.connect")).toBe("feedback");
		expect(featureOfOp("calendar.add")).toBe("calendar");
		expect(featureOfOp("monitors.list")).toBeNull();
		expect(featureOfOp("apps.propose")).toBeNull();
		expect(featureOfOp("task.add")).toBeNull();
		expect(featureOfOp("mods.list")).toBeNull();
	});

	test("an older mod's `feature` field still checks clean: it turns nothing on or off", () => {
		const old = checkModFiles({ "mod.json": JSON.stringify({ id: "my-studio", name: "Studio", version: "1.0.0", feature: "studio" }) }, parse, "my-studio");
		expect(old.problems).toEqual([]);
	});

	test("a page view must draw something: an empty body is refused, a module must be one of Yard's", () => {
		const manifest = JSON.stringify({ id: "my-checks", name: "Checks", version: "1.0.1", views: ["views/page.json"] });
		const check = (body: unknown[], modules?: string[]) =>
			checkModFiles({ "mod.json": manifest, "views/page.json": JSON.stringify({ id: "page", title: "Checks", slot: "pane.tab", body }) }, parse, "my-checks", { modules }).problems;
		expect(check([]).map((p) => p.message).join()).toContain("the page draws nothing");
		expect(check([{ module: { src: "yard:nope" } }], ["yard:studio"]).map((p) => p.message).join()).toContain("not one of Yard's modules");
		expect(check([{ module: { src: "yard:studio" } }], ["yard:studio"])).toEqual([]);
		expect(check([{ text: "Our own page" }])).toEqual([]);
		expect(check([{ module: { src: "https://evil.example/x.js" } }]).map((p) => p.message).join()).toContain("runs in a frame");
	});

	test("a REST route belongs to its feature; the core's and look-alikes belong to none", () => {
		expect(featureOfRoute("GET", "/v1/workspaces/:ws/calendar")).toBe("calendar");
		expect(featureOfRoute("patch", "/v1/calendar-entries/{id}")).toBe("calendar");
		expect(featureOfRoute("GET", "/v1/insights/boards/{id}")).toBe("insights");
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/stats")).toBe("insights");
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/feedback")).toBe("feedback");
		expect(featureOfRoute("POST", "/v1/feedback-forms/{slug}")).toBe("feedback");
		// Feedback to Yard itself, and the admin's insights, are not the project's feature.
		expect(featureOfRoute("POST", "/v1/feedback")).toBeNull();
		expect(featureOfRoute("GET", "/v1/admin/insights/usage")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/conversations")).toBeNull();
		expect(featureOfRoute("GET", "/v1/workspaces/{ws}/docs")).toBeNull();
		expect(featureOfRoute("GET", "/v1/calendar-entries-archive")).toBeNull();
	});

	test("the shell's preview goes with its feature", () => {
		expect(shellParts([])).toEqual({ preview: true });
		expect(shellParts(new Set(["preview"] as const))).toEqual({ preview: false });
		expect(shellParts(["calendar"])).toEqual({ preview: true });
	});

	test("the message says what is off, where to turn it on, and that nothing was removed", () => {
		expect(featureOffMessage("calendar")).toContain("Calendar is turned off here");
		expect(featureOffMessage("calendar")).toContain("Settings › Features");
		expect(featureOffMessage("calendar")).toContain("nothing it kept was removed");
	});
});

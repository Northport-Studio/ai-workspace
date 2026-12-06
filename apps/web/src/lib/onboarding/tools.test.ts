// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { addOther, checkTask, codeChoice, customTools, emptyPicks, FEATURE_ROWS, pickedMods, removeOther, taskKind, TOOL_GROUPS, toggleFeature, toggleTool } from "./tools.ts";

const group = (id: string) => TOOL_GROUPS.find((g) => g.id === id)!;

describe("onboarding tools (plan 11)", () => {
	test("Jira turns on its mod and is offered for the first project; Linear is a custom tool", () => {
		let p = toggleTool(emptyPicks(), group("tasks"), "jira");
		p = toggleTool(p, group("tasks"), "linear");
		expect(pickedMods(p)).toEqual(["jira"]);
		expect(taskKind(p)).toBe("jira.issue");
		expect(customTools(p)).toEqual([{ group: "tasks", name: "Linear" }]);
	});

	test("code keeps one pick; GitHub is built in, not a custom tool", () => {
		let p = toggleTool(emptyPicks(), group("code"), "gitlab");
		p = toggleTool(p, group("code"), "github");
		expect(p.picked.code).toEqual(["github"]);
		expect(codeChoice(p)).toBe("github");
		expect(customTools(p)).toEqual([]);
		p = addOther(p, group("code"), "Bitbucket");
		expect(p.picked.code).toEqual([]);
		expect(codeChoice(p)).toBe("other");
		p = toggleTool(p, group("code"), "none");
		expect(codeChoice(p)).toBe("folder");
		expect(p.other.code).toEqual([]);
	});

	test("Other names are trimmed, deduplicated and removable", () => {
		let p = addOther(emptyPicks(), group("chat"), "  Discord ");
		p = addOther(p, group("chat"), "discord");
		p = addOther(p, group("chat"), " ");
		expect(customTools(p)).toEqual([{ group: "chat", name: "Discord" }]);
		p = removeOther(p, "chat", "Discord");
		expect(customTools(p)).toEqual([]);
	});

	test("None clears a group and picking again clears None", () => {
		let p = toggleTool(emptyPicks(), group("tasks"), "jira");
		p = toggleTool(p, group("tasks"), "none");
		expect(pickedMods(p)).toEqual([]);
		expect(p.none).toEqual(["tasks"]);
		p = toggleTool(p, group("tasks"), "jira");
		expect(p.none).toEqual([]);
	});

	test("features are all on until switched off", () => {
		expect(FEATURE_ROWS.length).toBeGreaterThan(5);
		let p = toggleFeature(emptyPicks(), "canvas", false);
		p = toggleFeature(p, "canvas", false);
		expect(p.featuresOff).toEqual(["canvas"]);
		expect(toggleFeature(p, "canvas", true).featuresOff).toEqual([]);
	});

	test("the check asks for a verdict and a draft only on yes", () => {
		const task = checkTask({ group: "payments", name: "Stripe" });
		expect(task).toContain("Stripe (payments)");
		expect(task).toContain("Do not write anything yet");
	});
});

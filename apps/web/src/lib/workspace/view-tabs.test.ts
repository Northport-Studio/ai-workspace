// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { projectTabs, projectViewHref, projectViewOf, workspaceTabs } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("a workspace has Canvas · Files · Git, a project Canvas · Spec · Files · Git · Apps, the first four keyed 1–4 in that order", () => {
		expect(workspaceTabs(BASE).map((tab) => [tab.id, tab.href, tab.key])).toEqual([
			["canvas", BASE, "1"],
			["files", `${BASE}/files`, "2"],
			["git", `${BASE}/git`, "3"],
		]);
		expect(projectTabs(BASE, "bulk").map((tab) => [tab.label, tab.href, tab.key])).toEqual([
			["Canvas", `${BASE}/c/bulk`, "1"],
			["Spec", `${BASE}/c/bulk?tab=spec`, "2"],
			["Files", `${BASE}/c/bulk?tab=files`, "3"],
			["Git", `${BASE}/c/bulk?tab=git`, "4"],
			["Apps", `${BASE}/c/bulk?tab=apps`, ""],
		]);
	});

	test("the address names the project view; Files may name a worktree", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", "spec", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=spec`);
		expect(projectViewOf(new URLSearchParams("tab=spec"))).toBe("spec");
		expect(projectViewOf(new URLSearchParams("tab=git"))).toBe("git");
		expect(projectViewOf(new URLSearchParams("tab=apps"))).toBe("apps");
		// Old links to the canvas-and-spec split, and anything unknown, land on the canvas.
		expect(projectViewOf(new URLSearchParams(""))).toBe("canvas");
		expect(projectViewOf(new URLSearchParams("tab=nope"))).toBe("canvas");
	});
});

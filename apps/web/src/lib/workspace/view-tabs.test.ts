// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { projectTabs, projectViewHref, projectViewOf } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("a project has Context · Spec · Progress · Files · Git · Apps, the first four keyed 1–4 in that order", () => {
		expect(projectTabs(BASE, "bulk", { progress: "4 of 9" }).map((tab) => [tab.label, tab.href, tab.key, tab.count])).toEqual([
			["Context", `${BASE}/c/bulk`, "1", undefined],
			["Spec", `${BASE}/c/bulk?tab=spec`, "2", undefined],
			["Progress", `${BASE}/c/bulk?tab=progress`, "3", "4 of 9"],
			["Files", `${BASE}/c/bulk?tab=files`, "4", undefined],
			["Git", `${BASE}/c/bulk?tab=git`, "", undefined],
			["Apps", `${BASE}/c/bulk?tab=apps`, "", undefined],
		]);
	});

	test("the address names the project view; Files may name a worktree", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", "spec", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=spec`);
		expect(projectViewOf(new URLSearchParams("tab=spec"))).toBe("spec");
		expect(projectViewOf(new URLSearchParams("tab=progress"))).toBe("progress");
		expect(projectViewOf(new URLSearchParams("tab=apps"))).toBe("apps");
		// Old links to the project canvas, and anything unknown, land on Context.
		expect(projectViewOf(new URLSearchParams(""))).toBe("context");
		expect(projectViewOf(new URLSearchParams("tab=canvas"))).toBe("context");
		expect(projectViewOf(new URLSearchParams("tab=nope"))).toBe("context");
	});
});

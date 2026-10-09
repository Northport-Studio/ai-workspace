// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { projectTabs, projectViewHref, projectViewOf } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("a project has Spec · Context · Progress · Files · Git · Apps, the first four keyed 1–4 in that order", () => {
		expect(projectTabs(BASE, "bulk", { progress: "4 of 9" }).map((tab) => [tab.label, tab.href, tab.key, tab.count])).toEqual([
			["Spec", `${BASE}/c/bulk`, "1", undefined],
			["Context", `${BASE}/c/bulk?tab=context`, "2", undefined],
			["Progress", `${BASE}/c/bulk?tab=progress`, "3", "4 of 9"],
			["Files", `${BASE}/c/bulk?tab=files`, "4", undefined],
			["Git", `${BASE}/c/bulk?tab=git`, "", undefined],
			["Apps", `${BASE}/c/bulk?tab=apps`, "", undefined],
		]);
	});

	test("the address names the project view; Files may name a worktree", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", "spec", "repo:atlas")).toBe(`${BASE}/c/bulk`);
		expect(projectViewHref(BASE, "bulk", "context")).toBe(`${BASE}/c/bulk?tab=context`);
		expect(projectViewOf(new URLSearchParams("tab=spec"))).toBe("spec");
		expect(projectViewOf(new URLSearchParams("tab=context"))).toBe("context");
		expect(projectViewOf(new URLSearchParams("tab=progress"))).toBe("progress");
		expect(projectViewOf(new URLSearchParams("tab=apps"))).toBe("apps");
		// Old links to the project canvas land on Context; no tab, or an unknown one, on Spec.
		expect(projectViewOf(new URLSearchParams("tab=canvas"))).toBe("context");
		expect(projectViewOf(new URLSearchParams(""))).toBe("spec");
		expect(projectViewOf(new URLSearchParams("tab=nope"))).toBe("spec");
	});
});

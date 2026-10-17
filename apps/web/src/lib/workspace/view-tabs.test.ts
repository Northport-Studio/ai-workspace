// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { placeTabs, projectPageHref, projectRedirect, projectSectionOf, projectTabs, projectViewHref, projectViewOf, sectionTab } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("the keys 1 to 3 go to Home, Work and Monitors", () => {
		expect(placeTabs(BASE).map((tab) => [tab.label, tab.href, tab.key])).toEqual([
			["Home", `${BASE}/home`, "1"],
			["Work", `${BASE}/projects`, "2"],
			["Monitors", `${BASE}/monitors`, "3"],
		]);
	});

	test("a project has six tabs, the first four keyed 1 to 4", () => {
		expect(projectTabs(BASE, "bulk", { changes: "31 files" }).map((tab) => [tab.label, tab.href, tab.key, tab.count])).toEqual([
			["Overview", `${BASE}/c/bulk`, "1", undefined],
			["Plan", `${BASE}/c/bulk?tab=plan`, "2", undefined],
			["Changes", `${BASE}/c/bulk?tab=changes`, "3", "31 files"],
			["Files", `${BASE}/c/bulk?tab=files`, "4", undefined],
			["Apps", `${BASE}/c/bulk?tab=apps`, "", undefined],
			["Context", `${BASE}/c/bulk?tab=context`, "", undefined],
		]);
	});

	test("the address names the tab; Files may name a worktree; anything else is the Overview", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", "overview", "repo:atlas")).toBe(`${BASE}/c/bulk`);
		for (const id of ["plan", "changes", "files", "apps", "context"]) expect(projectViewOf(new URLSearchParams(`tab=${id}`))).toBe(id);
		for (const query of ["", "tab=nope", "tab=page", "tab=overview", "tab=spec"]) expect(projectViewOf(new URLSearchParams(query))).toBe("overview");
	});

	test("the names from before the tabs show the tab that has that now", () => {
		expect(projectViewOf(new URLSearchParams("tab=git"))).toBe("changes");
		expect(projectViewOf(new URLSearchParams("tab=ports"))).toBe("apps");
		expect(projectViewOf(new URLSearchParams("tab=progress"))).toBe("plan");
		expect(projectViewOf(new URLSearchParams("tab=canvas"))).toBe("context");
	});

	test("an old address is rewritten to its tab: the opened spec, Plan, Changes, Apps or Context", () => {
		expect(projectRedirect(new URLSearchParams("tab=spec"))).toEqual({ tab: "overview", open: "spec" });
		expect(projectRedirect(new URLSearchParams("tab=progress"))).toEqual({ tab: "plan" });
		expect(projectRedirect(new URLSearchParams("tab=git"))).toEqual({ tab: "changes" });
		expect(projectRedirect(new URLSearchParams("tab=ports"))).toEqual({ tab: "apps" });
		expect(projectRedirect(new URLSearchParams("tab=page"))).toEqual({ tab: "overview" });
		// The project's own board is gone: what was on it is listed under Context.
		expect(projectRedirect(new URLSearchParams("tab=canvas&board"))).toEqual({ tab: "context" });
		for (const query of ["", "tab=files", "tab=plan", "tab=changes", "tab=apps", "tab=context", "open=spec"]) expect(projectRedirect(new URLSearchParams(query))).toBeNull();
	});

	test("a section is on its tab: the spec on the Overview, the rest on Context", () => {
		expect(projectPageHref(BASE, "bulk", { open: "spec" })).toBe(`${BASE}/c/bulk?open=spec`);
		expect(projectPageHref(BASE, "bulk", { section: "context" })).toBe(`${BASE}/c/bulk?tab=context#context`);
		expect(projectPageHref(BASE, "bulk", { section: "spec" })).toBe(`${BASE}/c/bulk#spec`);
		expect(projectPageHref(BASE, "bulk")).toBe(`${BASE}/c/bulk`);
		expect(projectSectionOf("#worktrees")).toBe("worktrees");
		expect(projectSectionOf("#nope")).toBeNull();
		expect(projectSectionOf("")).toBeNull();
		expect(sectionTab("spec")).toBe("overview");
		for (const section of ["context", "worktrees", "made"] as const) expect(sectionTab(section)).toBe("context");
	});
});

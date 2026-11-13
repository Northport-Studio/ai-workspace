// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { criteriaNarrowed, placeTabs, projectCriteriaHref, projectPageHref, projectRedirect, projectSectionOf, projectTabs, projectViewHref, projectViewOf, sectionTab } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("the keys 1 to 3 go to Home, Work and Monitors", () => {
		expect(placeTabs(BASE).map((tab) => [tab.label, tab.href, tab.key])).toEqual([
			["Home", BASE, "1"],
			["Projects", `${BASE}/projects`, "2"],
			["Monitors", `${BASE}/monitors`, "3"],
		]);
	});

	test("a project's commonest tabs are keyed 1 to 4", () => {
		expect(projectTabs(BASE, "bulk", { changes: "#31" }).map((tab) => [tab.label, tab.href, tab.key, tab.count])).toEqual([
			["Changes", `${BASE}/c/bulk?tab=changes`, "1", "#31"],
			["Plan", `${BASE}/c/bulk?tab=plan`, "2", undefined],
			["Files", `${BASE}/c/bulk?tab=files`, "3", undefined],
			["Apps", `${BASE}/c/bulk?tab=apps`, "4", undefined],
		]);
	});

	test("the address names the tab; Files may name a worktree; anything else is the first it has", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", null, "repo:atlas")).toBe(`${BASE}/c/bulk`);
		for (const id of ["overview", "changes", "context", "plan", "pages", "screens", "sheet", "files", "apps", "crew"]) expect(projectViewOf(new URLSearchParams(`tab=${id}`))).toBe(id as never);
		for (const query of ["", "tab=nope", "tab=page"]) expect(projectViewOf(new URLSearchParams(query))).toBeNull();
	});

	test("the names from before the tabs show the tab that has that now", () => {
		expect(projectViewOf(new URLSearchParams("tab=git"))).toBe("changes");
		expect(projectViewOf(new URLSearchParams("tab=ports"))).toBe("apps");
		expect(projectViewOf(new URLSearchParams("tab=progress"))).toBe("plan");
		expect(projectViewOf(new URLSearchParams("tab=spec"))).toBe("plan");
		expect(projectViewOf(new URLSearchParams("tab=canvas"))).toBe("context");
		expect(projectViewOf(new URLSearchParams("tab=attached"))).toBe("context");
		expect(projectViewOf(new URLSearchParams("tab=docs"))).toBe("context");
	});

	test("an old address is rewritten to its tab", () => {
		expect(projectRedirect(new URLSearchParams("tab=spec"))).toEqual({ tab: "plan" });
		expect(projectRedirect(new URLSearchParams("open=spec"))).toEqual({ tab: "plan" });
		expect(projectRedirect(new URLSearchParams("tab=progress"))).toEqual({ tab: "plan" });
		expect(projectRedirect(new URLSearchParams("tab=git"))).toEqual({ tab: "changes" });
		expect(projectRedirect(new URLSearchParams("tab=ports"))).toEqual({ tab: "apps" });
		expect(projectRedirect(new URLSearchParams("tab=page"))).toEqual({ tab: null });
		expect(projectRedirect(new URLSearchParams("tab=canvas&board"))).toEqual({ tab: "context" });
		expect(projectRedirect(new URLSearchParams("tab=docs"))).toEqual({ tab: "context" });
		expect(projectRedirect(new URLSearchParams("tab=attached"))).toEqual({ tab: "context" });
		for (const query of ["", "tab=overview", "tab=files", "tab=plan", "tab=changes", "tab=apps", "tab=context"]) expect(projectRedirect(new URLSearchParams(query))).toBeNull();
	});

	test("a section is on its tab: the spec on Plan, the rest on Context", () => {
		expect(projectPageHref(BASE, "bulk", { open: "spec" })).toBe(`${BASE}/c/bulk?tab=plan`);
		expect(projectPageHref(BASE, "bulk", { section: "context" })).toBe(`${BASE}/c/bulk?tab=context#context`);
		expect(projectPageHref(BASE, "bulk", { section: "spec" })).toBe(`${BASE}/c/bulk?tab=plan#spec`);
		expect(projectPageHref(BASE, "bulk")).toBe(`${BASE}/c/bulk`);
		expect(projectSectionOf("#worktrees")).toBe("worktrees");
		expect(projectSectionOf("#nope")).toBeNull();
		expect(projectSectionOf("")).toBeNull();
		expect(sectionTab("spec")).toBe("plan");
		for (const section of ["context", "worktrees", "made"] as const) expect(sectionTab(section)).toBe("context");
	});
});

describe("the address of what holds the merge", () => {
	test("is Plan, narrowed, and only that address asks for it", () => {
		expect(projectCriteriaHref("/o/w/a", "bulk")).toBe("/o/w/a/c/bulk?tab=plan&criteria=must-open");
		expect(projectViewOf(new URLSearchParams("tab=plan&criteria=must-open"))).toBe("plan");
		expect(criteriaNarrowed(new URLSearchParams("tab=plan&criteria=must-open"))).toBe(true);
		expect(criteriaNarrowed(new URLSearchParams("tab=plan"))).toBe(false);
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { placeTabs, projectPageHref, projectRedirect, projectSectionOf, projectTabs, projectViewHref, projectViewOf } from "./view-tabs.ts";

const BASE = "/acme/w/atlas";

describe("view tabs", () => {
	test("the keys 1 to 4 go to Home, the board tab that was open last, Projects and Monitors", () => {
		expect(placeTabs(BASE, `${BASE}?sheet=sht_1`).map((tab) => [tab.label, tab.href, tab.key])).toEqual([
			["Home", `${BASE}/home`, "1"],
			["Board", `${BASE}?sheet=sht_1`, "2"],
			["Projects", `${BASE}/projects`, "3"],
			["Monitors", `${BASE}/monitors`, "4"],
		]);
		expect(placeTabs(BASE)[1]!.href).toBe(BASE);
	});

	test("a project has its page and Files, Git, Apps and Ports, the first four keyed 1 to 4", () => {
		expect(projectTabs(BASE, "bulk", { git: "#214" }).map((tab) => [tab.label, tab.href, tab.key, tab.count])).toEqual([
			["Project", `${BASE}/c/bulk`, "1", undefined],
			["Files", `${BASE}/c/bulk?tab=files`, "2", undefined],
			["Git", `${BASE}/c/bulk?tab=git`, "3", "#214"],
			["Apps", `${BASE}/c/bulk?tab=apps`, "4", undefined],
			["Ports", `${BASE}/c/bulk?tab=ports`, "", undefined],
		]);
	});

	test("the address names the view; Files may name a worktree; anything else is the page", () => {
		expect(projectViewHref(BASE, "bulk", "files", "repo:atlas")).toBe(`${BASE}/c/bulk?tab=files&root=repo%3Aatlas`);
		expect(projectViewHref(BASE, "bulk", "page", "repo:atlas")).toBe(`${BASE}/c/bulk`);
		expect(projectViewOf(new URLSearchParams("tab=files"))).toBe("files");
		expect(projectViewOf(new URLSearchParams("tab=git"))).toBe("git");
		expect(projectViewOf(new URLSearchParams("tab=apps"))).toBe("apps");
		expect(projectViewOf(new URLSearchParams("tab=ports"))).toBe("ports");
		for (const query of ["", "tab=spec", "tab=context", "tab=progress", "tab=canvas", "tab=nope", "tab=page"]) expect(projectViewOf(new URLSearchParams(query))).toBe("page");
	});

	test("addresses of the tabs that are gone lead to the page: the opened spec, its plan, or the Context section", () => {
		expect(projectRedirect(new URLSearchParams("tab=spec"))).toEqual({ open: "spec", section: "spec" });
		expect(projectRedirect(new URLSearchParams("tab=progress"))).toEqual({ open: "plan", section: "spec" });
		expect(projectRedirect(new URLSearchParams("tab=context"))).toEqual({ section: "context" });
		// The project's own board is gone: what was on it is listed under Context.
		expect(projectRedirect(new URLSearchParams("tab=canvas&board"))).toEqual({ section: "context" });
		for (const query of ["", "tab=files", "tab=git", "tab=apps", "open=spec"]) expect(projectRedirect(new URLSearchParams(query))).toBeNull();
		expect(projectPageHref(BASE, "bulk", { open: "spec" })).toBe(`${BASE}/c/bulk?open=spec`);
		expect(projectPageHref(BASE, "bulk", { section: "context" })).toBe(`${BASE}/c/bulk#context`);
		expect(projectPageHref(BASE, "bulk")).toBe(`${BASE}/c/bulk`);
		expect(projectSectionOf("#worktrees")).toBe("worktrees");
		expect(projectSectionOf("#nope")).toBeNull();
		expect(projectSectionOf("")).toBeNull();
	});
});

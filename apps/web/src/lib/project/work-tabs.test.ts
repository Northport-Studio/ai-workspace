// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { firstWorkTab, modTabOf, modTabs, MORE_VIEWS, rowTabIds, workTabCount, workTabDiff, workTabIds } from "./work-tabs.ts";

const none = { worktrees: 0, proof: false, context: 0, plan: false, prototypes: 0, sheets: 0 };

describe("the work tabs", () => {
	test("Plan counts what holds the merge, Context what it holds, and neither shows 0", () => {
		expect(workTabCount("plan", { holding: 9, context: 4 })).toBe(9);
		expect(workTabCount("plan", { holding: 0, context: 4 })).toBeNull();
		expect(workTabCount("context", { holding: 9, context: 4 })).toBe(4);
		expect(workTabCount("context", { holding: 9, context: 0 })).toBeNull();
		expect(workTabCount("apps", { holding: 9, context: 4 })).toBeNull();
		expect(workTabCount("changes", { holding: 9, context: 4 })).toBeNull();
	});

	test("appear for what exists", () => {
		expect(workTabIds(none)).toEqual(["files", "apps", "talk", "crew"]);
		expect(workTabIds({ ...none, worktrees: 1, context: 2, plan: true, prototypes: 1, sheets: 1 })).toEqual(["overview", "changes", "context", "plan", "screens", "sheet", "files", "apps", "talk", "crew"]);
		expect(workTabIds({ ...none })).toEqual(["files", "apps", "talk", "crew"]);
	});

	test("the mod switches are in the menu, not on the row; each mod's view is a tab named by the mod", () => {
		const ids = workTabIds({ ...none, modSwitches: true });
		expect(ids).toContain("mods");
		expect(MORE_VIEWS).toContain("mods");
		expect(rowTabIds(ids, "files")).not.toContain("mods");
		expect(rowTabIds(ids, "mods")).toEqual(["files", "apps", "talk", "mods"]);
		expect(workTabIds({ ...none, modSwitches: false })).not.toContain("mods");

		expect(modTabs([{ key: "pulse/today", mod: "pulse", title: "Pulse" }, { key: "jira/board", mod: "jira", title: "Board" }, { key: "linear/board", mod: "linear", title: "Board" }])).toEqual([
			{ value: "mod:pulse/today", key: "pulse/today", label: "Pulse" },
			{ value: "mod:jira/board", key: "jira/board", label: "Board · jira" },
			{ value: "mod:linear/board", key: "linear/board", label: "Board · linear" },
		]);
		expect(modTabOf("mod:pulse/today")).toBe("pulse/today");
		expect(modTabOf("mod:")).toBeNull();
		expect(modTabOf("files")).toBeNull();
		expect(modTabOf(null)).toBeNull();
	});

	test("Overview leads whatever there is to sum up; Changes is only for a worktree", () => {
		expect(workTabIds({ ...none, proof: true })).toEqual(["overview", "files", "apps", "talk", "crew"]);
		expect(workTabIds({ ...none, plan: true }).slice(0, 2)).toEqual(["overview", "plan"]);
		expect(workTabIds({ ...none, worktrees: 1 }).slice(0, 2)).toEqual(["overview", "changes"]);
		expect(workTabIds({ ...none, context: 1 })).toEqual(["context", "files", "apps", "talk", "crew"]);
	});

	test("a spec to review opens on Plan, anything to sum up on Overview, else Changes, else the first tab of the row", () => {
		expect(firstWorkTab(["overview", "changes", "plan", "files"], true)).toBe("plan");
		expect(firstWorkTab(["overview", "changes", "plan", "files"], false)).toBe("overview");
		expect(firstWorkTab(workTabIds({ ...none, worktrees: 1 }), false)).toBe("overview");
		expect(firstWorkTab(["overview", "plan", "files"], false)).toBe("overview");
		expect(firstWorkTab(["changes", "files", "apps", "crew"], false)).toBe("changes");
		expect(firstWorkTab(["context", "files", "apps", "crew"], false)).toBe("files");
		expect(firstWorkTab([], false)).toBe("files");
	});

	test("Overview leads the row; Context and Crew leave it, and come back on it while one is open", () => {
		const ids = workTabIds({ ...none, worktrees: 1, context: 2, plan: true });
		expect(rowTabIds(ids, "changes")).toEqual(["overview", "plan", "changes", "files", "apps", "talk"]);
		expect(rowTabIds(ids, "crew")).toEqual(["overview", "plan", "changes", "files", "apps", "talk", "crew"]);
		expect(rowTabIds(["files", "apps", "crew"], "screens")).toEqual(["files", "apps", "screens"]);
		expect(rowTabIds(["files", "apps", "crew"], "files")).toEqual(["files", "apps"]);
	});
});

describe("the Changes tab's count", () => {
	test("is the files changed, once known, and none at 0", () => {
		expect(workTabCount("changes", { holding: 9, context: 4, changed: 7 })).toBe(7);
		expect(workTabCount("changes", { holding: 9, context: 4, changed: 0 })).toBeNull();
		expect(workTabCount("changes", { holding: 9, context: 4, changed: null })).toBeNull();
	});
	test("until then, the worktrees' lines added and removed stand in", () => {
		const repo = (mode: string, additions: number, deletions: number, worktreeRemoved?: boolean) => ({ mode, additions, deletions, worktreeRemoved });
		expect(workTabDiff([repo("worktree", 12, 3), repo("worktree", 8, 0), repo("reference", 99, 99), repo("worktree", 50, 50, true)])).toEqual({ additions: 20, deletions: 3 });
		expect(workTabDiff([repo("worktree", 0, 0)])).toBeNull();
	});
});

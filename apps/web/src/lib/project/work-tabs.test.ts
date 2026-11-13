// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { firstWorkTab, rowTabIds, workTabCount, workTabDiff, workTabIds } from "./work-tabs.ts";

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
		expect(workTabIds(none)).toEqual(["files", "apps", "crew"]);
		expect(workTabIds({ ...none, worktrees: 1, context: 2, plan: true, prototypes: 1, sheets: 1 })).toEqual(["overview", "changes", "context", "plan", "screens", "sheet", "files", "apps", "crew"]);
		expect(workTabIds({ ...none })).toEqual(["files", "apps", "crew"]);
	});

	test("Overview leads whatever there is to sum up; Changes is only for a worktree", () => {
		expect(workTabIds({ ...none, proof: true })).toEqual(["overview", "files", "apps", "crew"]);
		expect(workTabIds({ ...none, plan: true }).slice(0, 2)).toEqual(["overview", "plan"]);
		expect(workTabIds({ ...none, worktrees: 1 }).slice(0, 2)).toEqual(["overview", "changes"]);
		expect(workTabIds({ ...none, context: 1 })).toEqual(["context", "files", "apps", "crew"]);
	});

	test("a spec to review opens on Plan, work on Changes, anything else on the first tab of the row", () => {
		expect(firstWorkTab(["overview", "changes", "plan", "files"], true)).toBe("plan");
		expect(firstWorkTab(["overview", "changes", "plan", "files"], false)).toBe("changes");
		expect(firstWorkTab(["overview", "plan", "files"], false)).toBe("plan");
		expect(firstWorkTab([], false)).toBe("files");
	});

	test("Overview, Context and Crew leave the row, and come back on it while one is open", () => {
		const ids = workTabIds({ ...none, worktrees: 1, context: 2, plan: true });
		expect(rowTabIds(ids, "changes")).toEqual(["plan", "changes", "files", "apps"]);
		expect(rowTabIds(ids, "crew")).toEqual(["plan", "changes", "files", "apps", "crew"]);
		expect(rowTabIds(["files", "apps", "crew"], "screens")).toEqual(["files", "apps", "screens"]);
	});
});

describe("the Pages tab", () => {
	test("shows when the project has a page, between Changes and Files, counting them; never without one", () => {
		expect(workTabIds({ ...none, pages: 0 })).not.toContain("pages");
		const ids = workTabIds({ ...none, worktrees: 1, plan: true, pages: 3 });
		expect(ids).toContain("pages");
		expect(rowTabIds(ids, "changes")).toEqual(["plan", "changes", "pages", "files", "apps"]);
		expect(rowTabIds(workTabIds({ ...none, worktrees: 1, prototypes: 1, pages: 1 }), "pages")).toEqual(["changes", "pages", "screens", "files", "apps"]);
		expect(workTabCount("pages", { holding: 0, context: 0, pages: 3 })).toBe(3);
		expect(workTabCount("pages", { holding: 0, context: 0, pages: 0 })).toBeNull();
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

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { firstWorkTab, workTabCount, workTabIds } from "./work-tabs.ts";

const none = { worktrees: 0, proof: false, attached: 0, plan: false, prototypes: 0, docs: 0, sheets: 0 };

describe("the work tabs", () => {
	test("Plan counts what holds the merge, Apps what runs, and neither shows 0", () => {
		expect(workTabCount("plan", { running: 2, holding: 9 })).toBe(9);
		expect(workTabCount("plan", { running: 2, holding: 0 })).toBeNull();
		expect(workTabCount("apps", { running: 2, holding: 9 })).toBe(2);
		expect(workTabCount("changes", { running: 2, holding: 9 })).toBeNull();
	});

	test("appear for what exists", () => {
		expect(workTabIds(none)).toEqual(["files", "apps", "crew"]);
		expect(workTabIds({ ...none, worktrees: 1, attached: 2, plan: true, prototypes: 1, docs: 1, sheets: 1 })).toEqual(["changes", "attached", "plan", "screens", "docs", "sheet", "files", "apps", "crew"]);
		expect(workTabIds({ ...none })).toEqual(["files", "apps", "crew"]);
		expect(workTabIds({ ...none, proof: true })[0]).toBe("changes");
	});

	test("a spec to review opens on Plan, anything else on the first tab", () => {
		expect(firstWorkTab(["changes", "plan", "files"], true)).toBe("plan");
		expect(firstWorkTab(["changes", "plan", "files"], false)).toBe("changes");
		expect(firstWorkTab([], false)).toBe("files");
	});
});

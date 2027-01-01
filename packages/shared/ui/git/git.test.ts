import { describe, expect, test } from "bun:test";
import { aheadBehind, canCreateBranch, changeMove, filterBranches, lanesWidth, laneShapes, splitPath } from "./git.ts";

describe("laneShapes", () => {
	test("a head commit: a line through and a filled node", () => {
		expect(laneShapes([{ col: 0, color: 1, kind: "commit", head: true }])).toEqual({ lines: [{ d: "M12 0 V32", color: 1 }], nodes: [{ cx: 12, color: 1, head: true }] });
	});
	test("a merge curves into the next column", () => {
		const s = laneShapes([{ col: 0, color: 1, kind: "merge" }]);
		expect(s.lines[1]).toEqual({ d: "M12 16 C12 24 28 24 28 32", color: 2 });
	});
	test("pass has no node; start and end are half lines", () => {
		const s = laneShapes([{ col: 0, color: 1, kind: "pass" }, { col: 1, color: 2, kind: "start" }, { col: 2, color: 3, kind: "end" }]);
		expect(s.nodes.map((n) => n.cx)).toEqual([28, 44]);
		expect(s.lines.map((l) => l.d)).toEqual(["M12 0 V32", "M28 16 V32", "M44 0 V16"]);
	});
	test("width fits the columns", () => {
		expect(lanesWidth([{ col: 0, color: 1, kind: "commit" }])).toBe(48);
		expect(lanesWidth([{ col: 3, color: 1, kind: "commit" }])).toBe(72);
	});
});

describe("branches", () => {
	const all = [
		{ name: "origin/main", remote: true },
		{ name: "feature/a", updated: "2026-01-02" },
		{ name: "main", current: true, ahead: 2, behind: 1 },
		{ name: "feature/b", updated: "2026-01-03" },
	];
	test("local first, current first, then newest", () => {
		expect(filterBranches(all, "").map((b) => b.name)).toEqual(["main", "feature/b", "feature/a", "origin/main"]);
		expect(filterBranches(all, "FEAT").map((b) => b.name)).toEqual(["feature/b", "feature/a"]);
	});
	test("ahead and behind words", () => {
		expect(aheadBehind({ ahead: 2, behind: 1 })).toBe("2 up 1 down");
		expect(aheadBehind({})).toBe("");
	});
	test("only a new, valid name can be made", () => {
		expect(canCreateBranch(all, "feature/c")).toBe(true);
		expect(canCreateBranch(all, "main")).toBe(false);
		expect(canCreateBranch(all, "a b")).toBe(false);
		expect(canCreateBranch(all, "")).toBe(false);
	});
});

describe("changes", () => {
	test("split a path", () => {
		expect(splitPath("web/css/code.css")).toEqual({ name: "code.css", dir: "web/css" });
		expect(splitPath("README")).toEqual({ name: "README", dir: "" });
	});
	test("move clamps at the ends", () => {
		const keys = ["staged:a", "unstaged:b", "unstaged:c"];
		expect(changeMove(keys, null, 1)).toBe("staged:a");
		expect(changeMove(keys, "staged:a", 1)).toBe("unstaged:b");
		expect(changeMove(keys, "unstaged:c", 1)).toBe("unstaged:c");
		expect(changeMove(keys, "staged:a", -1)).toBe("staged:a");
		expect(changeMove([], null, 1)).toBeNull();
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { addTab, closeTab, groupMatches, rankFiles, splitMatch } from "./search.ts";

describe("rankFiles", () => {
	const files = ["apps/web/src/users/UserTable.tsx", "apps/web/src/users/BulkActionBar.tsx", "src/i_n_d_e_x.ts", "src/index.ts", "README.md"];

	test("a match in the file name beats one spread across folders", () => {
		expect(rankFiles(files, "usertab")[0]).toBe("apps/web/src/users/UserTable.tsx");
		expect(rankFiles(files, "index").slice(0, 2)).toEqual(["src/index.ts", "src/i_n_d_e_x.ts"]);
	});

	test("no match is left out; an empty query keeps the order", () => {
		expect(rankFiles(files, "zzz")).toEqual([]);
		expect(rankFiles(files, "  ", 2)).toEqual(files.slice(0, 2));
	});
});

test("groupMatches groups by file in first-seen order, lines ascending", () => {
	const groups = groupMatches([
		{ path: "b.ts", line: 9, text: "x" },
		{ path: "a.ts", line: 2, text: "y" },
		{ path: "b.ts", line: 3, text: "z" },
	]);
	expect(groups.map((g) => g.path)).toEqual(["b.ts", "a.ts"]);
	expect(groups[0]!.hits.map((h) => h.line)).toEqual([3, 9]);
});

test("splitMatch marks every match, ignoring case and indentation", () => {
	expect(splitMatch("  onClear(); ONCLEAR", "onclear")).toEqual([
		{ text: "onClear", hit: true },
		{ text: "(); ", hit: false },
		{ text: "ONCLEAR", hit: true },
	]);
	expect(splitMatch("abc", "")).toEqual([{ text: "abc", hit: false }]);
});

describe("tabs", () => {
	test("a new tab goes after the one on screen; an open one stays put", () => {
		expect(addTab(["a", "b", "c"], "d", "a")).toEqual(["a", "d", "b", "c"]);
		expect(addTab(["a", "b"], "a", "b")).toEqual(["a", "b"]);
		expect(addTab(["a"], "b")).toEqual(["a", "b"]);
	});

	test("closing the tab on screen shows its right neighbour, else the left one", () => {
		expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], next: "c" });
		expect(closeTab(["a", "b"], "b", "b")).toEqual({ tabs: ["a"], next: "a" });
		expect(closeTab(["a"], "a", "a")).toEqual({ tabs: [], next: null });
		expect(closeTab(["a", "b"], "a", "b")).toEqual({ tabs: ["b"], next: "b" });
	});
});

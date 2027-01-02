// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { gitTarget, scopeOf, stepFile } from "./changes.svelte.ts";
import { COLUMN_MOVES, itemHref, labelColor, queryOf, runLabel, shortAgo, statusAfterMove, STATUS_ORDER, viewOf } from "./format.ts";
import { ITEM_TABS, overflowTabs, shownTabs, tabOf, tabValue } from "./tabs.ts";

describe("item status", () => {
	test("every column's move shows the item in that column", () => {
		for (const status of STATUS_ORDER) expect(statusAfterMove(COLUMN_MOVES[status], "planned")).toBe(status);
	});
	test("back to automatic keeps what the item showed", () => {
		expect(statusAfterMove(null, "agents_working")).toBe("agents_working");
		expect(statusAfterMove("dropped", "planned")).toBe("done");
	});
});

describe("labels and runs (w18 F2)", () => {
	test("a label's colour is one of the ten label tokens", () => {
		expect(labelColor(3)).toBe("var(--label-3)");
		expect(labelColor(0)).toBe("var(--label-1)");
		expect(labelColor(42)).toBe("var(--label-10)");
	});
	test("an item's run reads as its number and machine", () => {
		expect(runLabel({ id: "run_1", number: 1192, status: "running", machine: "gpu-box" })).toBe("run #1192 · gpu-box");
		expect(runLabel({ id: "run_1", number: 7, status: "queued", machine: null })).toBe("run #7");
		expect(runLabel(null)).toBeNull();
	});
});

describe("views", () => {
	test("an unknown view reads as All items; extra views are found", () => {
		expect(viewOf("nope").id).toBe("");
		expect(viewOf(null).id).toBe("");
		expect(viewOf("cross", [{ id: "cross", label: "Cross", q: "is:open", layout: "list" }]).q).toBe("is:open");
	});
	test("the query puts the view's tokens before what was typed", () => {
		expect(queryOf(viewOf("mine"), "  login ")).toBe("assignee:me login");
		expect(queryOf(viewOf(""), "")).toBe("");
	});
	test("item addresses", () => {
		expect(itemHref("north", "ACME", "ACME-4")).toBe("/north/ACME/items/ACME-4");
		expect(itemHref("north", "all", "ACME-4", "changes")).toBe("/north/all/items/ACME-4?tab=changes");
	});
});

describe("short times", () => {
	const now = Date.parse("2026-03-10T12:00:00Z");
	test("ago", () => {
		expect(shortAgo("2026-03-10T11:59:50Z", now)).toBe("now");
		expect(shortAgo("2026-03-10T11:57:00Z", now)).toBe("3m");
		expect(shortAgo("2026-03-10T10:00:00Z", now)).toBe("2h");
		expect(shortAgo("2026-03-06T12:00:00Z", now)).toBe("4d");
		expect(shortAgo("garbage", now)).toBe("");
	});
});

describe("tabs", () => {
	test("the Preview mod off leaves the Preview tab out", () => {
		expect(shownTabs()).toEqual(ITEM_TABS.filter((t) => t !== "runs"));
		expect(shownTabs({ preview: false })).not.toContain("preview");
		expect(shownTabs({ preview: false })).toHaveLength(ITEM_TABS.length - 2);
	});
	test("before the work starts only the talk, the plan and More; the side view keeps the essentials; the tab shown is always there", () => {
		expect(shownTabs({ box: false })).toEqual(["conversation", "details", "plan", "more"]);
		expect(shownTabs({ split: true })).toEqual(["conversation", "details", "plan", "changes"]);
		expect(shownTabs({ split: true, outputs: true })).toEqual(["conversation", "details", "plan", "changes", "outputs"]);
		expect(shownTabs({ split: true, box: false, current: "terminals" })).toEqual(["conversation", "details", "plan", "terminals"]);
	});
	test("values round-trip", () => {
		for (const value of [null, "plan", "changes", "terminals", "context", "crew", "mod:notes"]) expect(tabValue(tabOf(value))).toBe(value);
	});
	test("unknown tabs open the conversation; More opens on Context", () => {
		expect(tabOf("nope")).toEqual({ tab: "conversation", more: null, mod: null });
		expect(tabOf("more").more).toBe("context");
		expect(tabOf("mod:x")).toEqual({ tab: "more", more: "mods", mod: "x" });
	});
});

describe("changes scope", () => {
	test("scopes read as git selections and back", () => {
		expect(gitTarget("uncommitted", "abc")).toBe("uncommitted");
		expect(gitTarget("branch", "abc")).toBe("all");
		expect(gitTarget("last", "abc")).toBe("abc");
		expect(gitTarget("last", null)).toBe("all");
		expect(gitTarget("sha:def", "abc")).toBe("def");
		expect(scopeOf("abc", "abc")).toBe("last");
		expect(scopeOf("all", "abc")).toBe("branch");
		expect(scopeOf("def", "abc")).toBe("sha:def");
	});
	test("file steps wrap", () => {
		expect(stepFile([], null, 1)).toBeNull();
		expect(stepFile(["a", "b"], null, 1)).toBe("a");
		expect(stepFile(["a", "b"], null, -1)).toBe("b");
		expect(stepFile(["a", "b"], "b", 1)).toBe("a");
		expect(stepFile(["a", "b"], "a", -1)).toBe("b");
	});
});

describe("the tab strip's overflow", () => {
	const order = ["a", "b", "c", "d", "e"];
	const widths = new Map(order.map((v) => [v, 100]));
	test("every tab fitting leaves none to the menu", () => {
		expect(overflowTabs(order, widths, 500, 40, "a")).toEqual([]);
	});
	test("the ones past the room go to the menu, in order", () => {
		expect(overflowTabs(order, widths, 360, 40, "a")).toEqual(["d", "e"]);
	});
	test("the chosen tab stays on the strip", () => {
		expect(overflowTabs(order, widths, 360, 40, "e")).toEqual(["c", "d"]);
	});
});

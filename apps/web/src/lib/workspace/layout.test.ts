// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { closePane, insertPane, MAX_PANES, moveTab, nextInPane, panesOf, readLayout, resetLayout, resizeSplit, single, splitPane, stepZoom, syncTabs, tidyZooms, zoneAt, type PaneNode, type PaneSplit } from "./layout.ts";

describe("zoom", () => {
	test("steps in and out stop at 50 and 200 %, 0 goes back to 100 %", () => {
		expect(stepZoom(100, 1)).toBe(110);
		expect(stepZoom(100, -1)).toBe(90);
		expect(stepZoom(200, 1)).toBe(200);
		expect(stepZoom(50, -1)).toBe(50);
		expect(stepZoom(133, 0)).toBe(100);
		expect(stepZoom(133, 1)).toBe(150);
	});
});

const tabsOf = (tree: PaneNode) => panesOf(tree).map((pane) => [pane.id, pane.tabs.join(","), pane.active]);

describe("splitting", () => {
	test("a side splits a pane in two, and the moved tab leaves where it was", () => {
		const { tree, id } = splitPane(single(["a", "b"], "b"), "p1", "right", ["b"]);
		expect(id).toBe("p2");
		expect(tree).toMatchObject({ kind: "split", axis: "x", sizes: [0.5, 0.5] });
		expect(tabsOf(tree)).toEqual([["p1", "a", "a"], ["p2", "b", "b"]]);
	});

	test("left and top put the new pane first; a row inside a column nests", () => {
		const right = splitPane(single(["a", "b", "c"], "a"), "p1", "left", ["b"]).tree;
		expect(panesOf(right).map((pane) => pane.id)).toEqual(["p2", "p1"]);
		const nested = splitPane(right, "p1", "bottom", ["c"]).tree as PaneSplit;
		expect(nested.axis).toBe("x");
		expect(nested.children[1]).toMatchObject({ kind: "split", axis: "y" });
		expect(tabsOf(nested)).toEqual([["p2", "b", "b"], ["p1", "a", "a"], ["p3", "c", "c"]]);
	});

	test("the same axis adds a sibling that takes half the pane's room", () => {
		const two = splitPane(single(["a", "b", "c"], "a"), "p1", "right", ["b"]).tree;
		const three = splitPane(two, "p2", "right", ["c"]).tree as PaneSplit;
		expect(three.children).toHaveLength(3);
		expect(three.sizes).toEqual([0.5, 0.25, 0.25]);
	});

	test("a pane between two takes a third of each one's room", () => {
		const two = splitPane(single(["a", "b", "c"], "a"), "p1", "right", ["b"]).tree as PaneSplit;
		const three = insertPane(two, two.id, 1, ["c"]).tree as PaneSplit;
		expect(panesOf(three).map((pane) => pane.tabs.join())).toEqual(["a", "c", "b"]);
		expect(three.sizes.map((size) => Math.round(size * 1000) / 1000)).toEqual([0.333, 0.333, 0.333]);
	});

	test("moving a pane's last tab out closes that pane", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree;
		const back = splitPane(two, "p1", "left", ["b"]).tree;
		expect(tabsOf(back)).toEqual([["p3", "b", "b"], ["p1", "a", "a"]]);
	});
});

describe("resizing and closing", () => {
	test("a line moves within the pair and keeps each pane a minimum", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree as PaneSplit;
		expect((resizeSplit(two, two.id, 1, 0.7) as PaneSplit).sizes.map((size) => Math.round(size * 10) / 10)).toEqual([0.7, 0.3]);
		expect((resizeSplit(two, two.id, 1, 0.99) as PaneSplit).sizes).toEqual([0.9, 0.09999999999999998]);
	});

	test("closing a pane gives its room to its neighbours, and the last pane stays", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree;
		const one = closePane(two, "p2");
		expect(one).toEqual(single(["a"], "a"));
		expect(closePane(one, "p1")).toBe(one);
		expect(tabsOf(closePane(two, "p2", "p1"))).toEqual([["p1", "a,b", "a"]]);
	});

	test("reset is one pane with every tab, showing the focused pane's", () => {
		const two = splitPane(single(["a", "b", "c"], "a"), "p1", "right", ["b", "c"], "c").tree;
		expect(resetLayout(two, "p2")).toEqual(single(["a", "b", "c"], "c"));
	});
});

describe("tabs follow the open tabs", () => {
	test("one pane is the open tabs in their order", () => {
		expect(syncTabs(single(["a", "b"], "a"), ["b", "c"], "p1")).toEqual(single(["b", "c"], "b"));
	});

	test("a new tab joins the focused pane; a closed pane's last tab closes it", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree;
		expect(tabsOf(syncTabs(two, ["a", "b", "c"], "p2"))).toEqual([["p1", "a", "a"], ["p2", "b,c", "b"]]);
		expect(syncTabs(two, ["a"], "p2")).toEqual(single(["a"], "a"));
	});

	test("a tab moves to another pane, before a tab there", () => {
		const two = splitPane(single(["a", "b", "c"], "a"), "p1", "right", ["c"]).tree;
		expect(tabsOf(moveTab(two, "b", "p2", "c"))).toEqual([["p1", "a", "a"], ["p2", "b,c", "b"]]);
		expect(nextInPane(two, "a")).toBe("b");
	});
});

test("a drop zone is the nearest edge band, else the middle", () => {
	const rect = { left: 0, top: 0, width: 1000, height: 800 };
	expect(zoneAt(rect, 990, 400)).toBe("right");
	expect(zoneAt(rect, 10, 400)).toBe("left");
	expect(zoneAt(rect, 500, 790)).toBe("bottom");
	expect(zoneAt(rect, 500, 400)).toBe("middle");
	expect(zoneAt(rect, 1200, 400)).toBeNull();
});

describe("stored", () => {
	test("a stored layout reads back", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree;
		expect(readLayout(JSON.stringify({ tree: two, focused: "p2" }))).toEqual({ tree: two, focused: "p2" });
	});

	test("each pane's zoom reads back, within 50–200 %, for panes the tree has", () => {
		const two = splitPane(single(["a", "b"], "a"), "p1", "right", ["b"]).tree;
		expect(readLayout(JSON.stringify({ tree: two, focused: "p1", zoom: { p1: 150, p2: 100, p7: 80 } }))).toEqual({ tree: two, focused: "p1", zoom: { p1: 150 } });
		expect(tidyZooms({ p1: 400, p2: 10, p3: "x" }, two)).toEqual({ p1: 200, p2: 50 });
	});

	test("more than four panes is not a layout to trust", () => {
		const children = Array.from({ length: MAX_PANES + 1 }, (_, at) => single([`t${at}`], `t${at}`, `p${at + 1}`));
		const tree = { kind: "split", id: "s1", axis: "x", children, sizes: children.map(() => 1) };
		expect(readLayout(JSON.stringify({ tree, focused: "p1" }))).toBeNull();
		expect(readLayout(JSON.stringify({ tree: { ...tree, children: children.slice(0, MAX_PANES), sizes: [1, 1, 1, 1] }, focused: "p1" }))).not.toBeNull();
	});

	test("what cannot be trusted is dropped", () => {
		expect(readLayout("{")).toBeNull();
		expect(readLayout(JSON.stringify({ tree: { kind: "split", id: "s1", axis: "z", children: [], sizes: [] } }))).toBeNull();
		expect(readLayout(JSON.stringify({ tree: { kind: "pane", id: "<script>", tabs: [] } }))).toBeNull();
		const dup = { kind: "split", id: "s1", axis: "x", sizes: [1, 1], children: [{ kind: "pane", id: "p1", tabs: ["a"], active: "a" }, { kind: "pane", id: "p2", tabs: ["a", 3, "b"], active: "a" }] };
		expect(tabsOf(readLayout(JSON.stringify({ tree: dup, focused: "p9" }))!.tree)).toEqual([["p1", "a", "a"], ["p2", "b", null]]);
	});
});

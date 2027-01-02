// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { PANES_KEY, PaneState, resizeFrom, tabSearch } from "./panes.svelte.ts";

describe("a tab's remembered query", () => {
	test("keeps the view, drops one-shot asks such as ?new=1", () => {
		expect(tabSearch("?view=board&new=1&in=SHED")).toBe("?view=board");
		expect(tabSearch("?new=1")).toBe("");
		expect(tabSearch("")).toBe("");
	});
});

const memory = () => {
	const data = new Map<string, string>();
	return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

const withTabs = (...keys: string[]) => {
	const p = new PaneState({ storage: null });
	for (const key of keys) p.open(key, { title: key.toUpperCase() });
	return p;
};

describe("pane tabs", () => {
	test("open adds to the focused pane and shows it; opening again shows it where it is", () => {
		const p = withTabs("a", "b", "c");
		expect(p.panes).toHaveLength(1);
		expect(p.focusedPane.tabs).toEqual(["a", "b", "c"]);
		expect(p.active).toBe("c");
		p.open("a", { title: "A" });
		expect(p.active).toBe("a");
		expect(p.focusedPane.tabs).toEqual(["a", "b", "c"]);
	});

	/** A fresh state gone through `keys` one by one. */
	const through = (...keys: string[]) => {
		const p = new PaneState({ storage: null });
		for (const key of keys) p.navigate(key, { title: key });
		return p;
	};

	test("every navigation reuses the pane's one current tab, whatever app it goes to", () => {
		const p = through("inbox/1", "docs/a", "files");
		expect(p.focusedPane.tabs).toEqual(["files"]);
		expect(Object.keys(p.info)).toEqual(["files"]);
		expect(p.tabsOf(p.focusedPane)[0]).toMatchObject({ preview: true, pinned: false });
	});

	test("a pinned tab keeps its page and its place; an open page is shown where it is", () => {
		const p = through("docs/a");
		p.pin();
		p.navigate("inbox", { title: "Inbox" });
		p.navigate("files", { title: "Files" });
		expect(p.focusedPane.tabs).toEqual(["docs/a", "files"]);
		p.navigate("docs/a", { title: "other" });
		expect(p.focusedPane.tabs).toEqual(["docs/a", "files"]);
		expect(p.active).toBe("docs/a");
		// From a pinned tab, the current one is still the one that changes.
		p.navigate("runs", { title: "Runs" });
		expect(p.focusedPane.tabs).toEqual(["docs/a", "runs"]);
		expect(p.active).toBe("runs");
	});

	test("a tab asked for stays, once; asking for the page on screen keeps its tab", () => {
		const p = through("a");
		p.openNext("tab");
		p.navigate("b", { title: "B" });
		p.openedNext();
		expect(p.focusedPane.tabs).toEqual(["a", "b"]);
		expect(p.pinned).toEqual(["b"]);
		p.navigate("c", { title: "C" });
		expect(p.focusedPane.tabs).toEqual(["c", "b"]);
		p.openNext("right");
		p.navigate("d", { title: "D" });
		expect(p.panes.map((x) => x.tabs)).toEqual([["c", "b"], ["d"]]);
		// Each pane has a current tab of its own.
		p.navigate("e", { title: "E" });
		expect(p.panes.map((x) => x.tabs)).toEqual([["c", "b"], ["d", "e"]]);
		p.openNext("tab");
		p.openedNext();
		expect(p.pinned).toContain("e");
		p.navigate("f", { title: "F" });
		expect(p.focusedPane.tabs).toEqual(["d", "e", "f"]);
	});

	test("a dragged tab stays, where it was dropped", () => {
		const p = withTabs("a", "b");
		p.navigate("c", { title: "C" });
		p.drop("c", "p1", { before: "b" });
		expect(p.tabsOf(p.focusedPane).map((t) => [t.id, t.pinned])).toEqual([["a", true], ["c", true], ["b", true]]);
		p.drop("a", "p1");
		expect(p.focusedPane.tabs).toEqual(["c", "b", "a"]);
		expect(p.active).toBe("a");
		p.navigate("d", { title: "D" });
		expect(p.focusedPane.tabs).toEqual(["c", "b", "a", "d"]);
	});

	test("letting a pinned tab go makes it the current one in place of the one that was", () => {
		const p = withTabs("a", "b");
		p.navigate("c", { title: "C" });
		p.togglePin("a");
		expect(p.focusedPane.tabs).toEqual(["a", "b"]);
		expect(p.active).toBe("a");
		expect(p.reopen()).toBe("c");
		expect(p.pinned).toEqual(["b", "c"]);
	});

	test("close others and close to the right leave the tab they were asked on", () => {
		const p = withTabs("a", "b", "c", "d");
		p.closeOthers("b", "after");
		expect(p.focusedPane.tabs).toEqual(["a", "b"]);
		p.closeOthers("b");
		expect(p.focusedPane.tabs).toEqual(["b"]);
	});

	test("split right takes the shown tab into a new pane, focused", () => {
		const p = withTabs("a", "b");
		const id = p.split("right");
		expect(id).toBe("p2");
		expect(p.panes.map((x) => x.tabs)).toEqual([["a"], ["b"]]);
		expect(p.focused).toBe("p2");
		expect(p.tree.kind === "split" && p.tree.axis).toBe("x");
		p.split("down");
		// The pane had one tab: the new one starts empty.
		expect(p.panes.map((x) => x.tabs)).toEqual([["a"], ["b"], []]);
		expect(p.tree.kind === "split" && p.tree.children[1]!.kind === "split" && p.tree.children[1]!.axis).toBe("y");
	});

	test("no more than four panes", () => {
		const p = withTabs("a", "b", "c", "d", "e");
		for (let i = 0; i < 5; i++) p.split("right");
		expect(p.panes).toHaveLength(4);
		expect(p.canSplit).toBe(false);
		expect(p.split("down")).toBeNull();
	});

	test("closing a tab shows its neighbour; closing a pane's last tab closes the pane; reopen puts it back", () => {
		const p = withTabs("a", "b", "c");
		p.select("p1", "b");
		expect(p.closeTab()).toBe(true);
		expect(p.focusedPane.tabs).toEqual(["a", "c"]);
		expect(p.active).toBe("c");
		p.split("right");
		expect(p.panes).toHaveLength(2);
		p.closeTab("c");
		expect(p.panes).toHaveLength(1);
		expect(p.closed.map((c) => c.key)).toEqual(["c", "b"]);
		expect(p.reopen()).toBe("c");
		expect(p.active).toBe("c");
		expect(p.info.c?.title).toBe("C");
		expect(p.reopen()).toBe("b");
		expect(p.focusedPane.tabs).toEqual(["a", "c", "b"]);
		expect(p.reopen()).toBeNull();
	});

	test("close pane keeps its tabs to reopen; the last pane stays", () => {
		const p = withTabs("a", "b");
		p.split("right");
		expect(p.closePane()).toBe(true);
		expect(p.panes.map((x) => x.tabs)).toEqual([["a"]]);
		expect(p.closePane()).toBe(false);
		expect(p.reopen()).toBe("b");
	});

	test("a pinned tab closes like any other, and reopens pinned", () => {
		const p = withTabs("a", "b");
		expect(p.closeTab()).toBe(true);
		expect(p.pinned).toEqual(["a"]);
		p.reopen();
		expect(p.pinned).toEqual(["a", "b"]);
	});

	test("dragging a tab to another pane, or to a pane's edge", () => {
		const p = withTabs("a", "b", "c");
		p.split("right");
		p.drop("a", "p2", { before: "c" });
		expect(p.panes.map((x) => x.tabs)).toEqual([["b"], ["a", "c"]]);
		expect(p.focused).toBe("p2");
		p.drop("c", "p1", { side: "bottom" });
		expect(p.panes.map((x) => x.tabs)).toEqual([["b"], ["c"], ["a"]]);
	});

	test("zoom steps per pane and forgets a closed pane", () => {
		const p = withTabs("a", "b");
		p.zoomStep(1);
		expect(p.zoomOf("p1")).toBe(110);
		p.zoomStep(-1);
		p.zoomStep(-1);
		expect(p.zoomOf("p1")).toBe(90);
		p.zoomStep(0);
		expect(p.zoom).toEqual({});
		p.split("right");
		p.zoomStep(1);
		p.closePane("p2");
		expect(p.zoom).toEqual({});
	});

	test("resizing keeps the later children's proportions", () => {
		const p = withTabs("a", "b", "c");
		p.split("right");
		p.focus("p1");
		p.split("right");
		const tree = p.tree;
		expect(tree.kind === "split" && tree.children.length).toBe(3);
		const next = resizeFrom(tree, tree.id, 0, 0.5);
		expect(next.kind === "split" && next.sizes.map((s) => Math.round(s * 100))).toEqual([50, 17, 33]);
	});

	test("restored from storage; reset is one pane with every tab", () => {
		const store = memory();
		const p = new PaneState({ storage: store });
		p.open("a", { title: "A", icon: "file" });
		p.open("b", { title: "B" });
		p.split("down");
		expect(store.data.has(PANES_KEY)).toBe(true);
		const q = new PaneState({ storage: store });
		expect(q.panes.map((x) => x.tabs)).toEqual([["a"], ["b"]]);
		expect(q.focused).toBe("p2");
		expect(q.info.a).toEqual({ title: "A", icon: "file" });
		expect(q.pinned).toEqual(["a", "b"]);
		q.reset();
		expect(q.panes).toHaveLength(1);
		expect(q.focusedPane.tabs).toEqual(["a", "b"]);
		store.setItem(PANES_KEY, "{not json");
		expect(new PaneState({ storage: store }).panes).toHaveLength(1);
	});

	test("a pile of unpinned tabs saved before there was a current tab is the one each pane showed, and the pinned ones", () => {
		const store = memory();
		const pane = (id: string, tabs: string[], active: string | null) => ({ kind: "pane", id, tabs, active });
		const info = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((k) => [k, { title: k }]));
		store.setItem(PANES_KEY, JSON.stringify({ tree: { kind: "split", id: "s1", axis: "x", sizes: [0.5, 0.5], children: [pane("p1", ["a", "b", "c"], "b"), pane("p2", ["d", "e", "f"], "d")] }, focused: "p2", info, pinned: ["d"] }));
		const p = new PaneState({ storage: store });
		expect(p.panes.map((x) => [x.tabs, x.active])).toEqual([[["b"], "b"], [["d", "f"], "d"]]);
		expect(p.focused).toBe("p2");
		expect(p.pinned).toEqual(["d"]);
		expect(Object.keys(p.info).sort()).toEqual(["b", "d", "f"]);
	});
});

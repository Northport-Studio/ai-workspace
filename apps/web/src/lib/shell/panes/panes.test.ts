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

	const sameApp = (app: string) => (open: string) => open.startsWith(app);

	test("moving around inside an app stays in its tab; another app gets its own", () => {
		const p = withTabs("inbox/1", "docs/a");
		p.navigate("docs/b", { title: "B" }, sameApp("docs"));
		expect(p.focusedPane.tabs).toEqual(["inbox/1", "docs/b"]);
		expect(p.active).toBe("docs/b");
		// The app's tab is found when another is shown.
		p.navigate("inbox/2", { title: "2" }, sameApp("inbox"));
		expect(p.focusedPane.tabs).toEqual(["inbox/2", "docs/b"]);
		expect(p.active).toBe("inbox/2");
		p.navigate("files", { title: "Files" }, sameApp("files"));
		expect(p.focusedPane.tabs).toEqual(["inbox/2", "docs/b", "files"]);
	});

	test("an open page is shown where it is, a pinned tab keeps its page, and a new tab is used once when asked for", () => {
		const p = withTabs("docs/a", "docs/b");
		p.navigate("docs/a", { title: "A" }, sameApp("docs"));
		expect(p.focusedPane.tabs).toEqual(["docs/a", "docs/b"]);
		expect(p.active).toBe("docs/a");
		const pinned = withTabs("docs/a");
		pinned.togglePin("docs/a");
		pinned.navigate("docs/b", { title: "B" }, sameApp("docs"));
		expect(pinned.focusedPane.tabs).toEqual(["docs/a", "docs/b"]);
		pinned.openNext("tab");
		pinned.navigate("docs/c", { title: "C" }, sameApp("docs"));
		expect(pinned.focusedPane.tabs).toEqual(["docs/a", "docs/b", "docs/c"]);
		pinned.navigate("docs/d", { title: "D" }, sameApp("docs"));
		expect(pinned.focusedPane.tabs).toEqual(["docs/a", "docs/b", "docs/d"]);
		pinned.openNext("right");
		pinned.navigate("docs/e", { title: "E" }, sameApp("docs"));
		expect(pinned.panes.map((x) => x.tabs)).toEqual([["docs/a", "docs/b", "docs/d"], ["docs/e"]]);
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

	test("a pinned tab sits first, is not closed by close tab, and reopens pinned", () => {
		const p = withTabs("a", "b", "c");
		p.togglePin("c");
		expect(p.tabsOf(p.focusedPane).map((t) => [t.id, !!t.pinned])).toEqual([["c", true], ["a", false], ["b", false]]);
		expect(p.closeTab("c")).toBe(false);
		expect(p.closeTab("c", { force: true })).toBe(true);
		p.reopen();
		expect(p.pinned).toEqual(["c"]);
		p.togglePin("c");
		expect(p.pinned).toEqual([]);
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
		p.togglePin("b");
		expect(store.data.has(PANES_KEY)).toBe(true);
		const q = new PaneState({ storage: store });
		expect(q.panes.map((x) => x.tabs)).toEqual([["a"], ["b"]]);
		expect(q.focused).toBe("p2");
		expect(q.info.a).toEqual({ title: "A", icon: "file" });
		expect(q.pinned).toEqual(["b"]);
		q.reset();
		expect(q.panes).toHaveLength(1);
		expect(q.focusedPane.tabs).toEqual(["a", "b"]);
		store.setItem(PANES_KEY, "{not json");
		expect(new PaneState({ storage: store }).panes).toHaveLength(1);
	});
});

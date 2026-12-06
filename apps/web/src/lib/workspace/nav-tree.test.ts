// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { NavTree as NavTreeType, paneStateOf as paneStateOfType } from "./nav-tree.svelte.ts";

let NavTree: typeof NavTreeType;
let paneStateOf: typeof paneStateOfType;
const store = new Map<string, string>();
beforeAll(async () => {
	(globalThis as { localStorage?: unknown }).localStorage = {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
	};
	({ NavTree, paneStateOf } = await import("./nav-tree.svelte.ts"));
});
beforeEach(() => store.clear());

describe("NavTree hidden rows", () => {
	test("starts with Prototypes, Sheets and Repos hidden", () => {
		expect([...new NavTree("ws1").hidden].sort()).toEqual(["canvases", "prototypes", "repos"]);
	});

	test("toggles a row, and showAll resets", () => {
		const tree = new NavTree("ws1");
		tree.setHidden("repos", true);
		expect(tree.isHidden("repos")).toBe(true);
		tree.setHidden("repos", false);
		expect(tree.isHidden("repos")).toBe(false);
		tree.setHidden("research", true);
		tree.setHidden("docs", true);
		tree.showAll();
		expect(tree.hidden.size).toBe(0);
	});

	test("survives a reload, per workspace", () => {
		new NavTree("ws1").setHidden("research", true);
		new NavTree("ws1").setHidden("repos", false);
		expect(new NavTree("ws1").isHidden("research")).toBe(true);
		expect(new NavTree("ws1").isHidden("repos")).toBe(false);
		expect(new NavTree("ws2").isHidden("research")).toBe(false);
		expect(new NavTree("ws2").isHidden("repos")).toBe(true);
	});

	test("unknown ids are dropped", () => {
		store.set("yard:sidebar-hidden-v2:ws1", JSON.stringify(["repos", "home", "live", 3]));
		expect([...new NavTree("ws1").hidden]).toEqual(["repos"]);
	});


	test("a hidden section is not revealed", () => {
		const tree = new NavTree("ws1");
		tree.fold("docs", true);
		tree.setHidden("docs", true);
		tree.reveal("docs", "d1");
		expect(tree.folded("docs")).toBe(true);
	});
});

describe("NavTree", () => {
	test("a folded section opens while its page is on screen and folds again after", () => {
		const tree = new NavTree("ws1");
		tree.fold("docs", true);
		tree.peek("docs");
		expect(tree.folded("docs")).toBe(false);
		tree.peek("prototypes");
		expect(tree.folded("docs")).toBe(true);
	});

	test("the arrow on a section open for its page folds it; unfolded ones stay as they were", () => {
		const tree = new NavTree("ws1");
		tree.fold("docs");
		tree.peek("docs");
		tree.fold("docs");
		expect(tree.folded("docs")).toBe(true);
		tree.peek(null);
		tree.fold("docs", false);
		tree.peek("docs");
		tree.peek(null);
		expect(tree.folded("docs")).toBe(false);
	});

	test("starts with Recent unfolded and every kind folder folded", () => {
		const tree = new NavTree("ws1");
		expect(tree.folded("recent")).toBe(false);
		for (const kind of ["docs", "prototypes", "canvases", "repos", "research"] as const) expect(tree.folded(kind)).toBe(true);
	});

	test("the kind an older Resources chip showed starts unfolded", () => {
		store.set("yard:sidebar-panes:ws1", JSON.stringify({ folded: [], sizes: {}, chip: "repos", quietOpen: false }));
		const tree = new NavTree("ws1");
		expect(tree.folded("repos")).toBe(false);
		expect(tree.folded("docs")).toBe(true);
	});

	test("the fold state survives a reload, per workspace", () => {
		const tree = new NavTree("ws1");
		tree.fold("docs", false);
		const again = new NavTree("ws1");
		expect(again.folded("docs")).toBe(false);
		expect(again.folded("prototypes")).toBe(true);
		expect(new NavTree("ws2").folded("docs")).toBe(true);
	});

	test("the panes keep their folds, sizes and quiet line, per workspace", () => {
		const tree = new NavTree("ws1");
		expect(tree.panes).toEqual({ folded: [], sizes: {}, quietOpen: false });
		tree.foldPane("resources");
		tree.sizePanes({ projects: 0.7, resources: 0.3 });
		tree.toggleQuiet();
		const again = new NavTree("ws1");
		expect(again.paneFolded("resources")).toBe(true);
		expect(again.panes.sizes).toEqual({ projects: 0.7, resources: 0.3 });
		expect(again.panes.quietOpen).toBe(true);
		again.foldPane("resources");
		again.sizePanes(null);
		expect(new NavTree("ws1").paneFolded("resources")).toBe(false);
		expect(new NavTree("ws1").panes.sizes).toEqual({});
	});

	test("stored pane state that makes no sense is dropped", () => {
		expect(paneStateOf({ folded: ["projects", "nope"], sizes: { projects: 4, resources: 0.4 }, chip: "uploads", quietOpen: "yes" })).toEqual({ folded: ["projects"], sizes: { resources: 0.4 }, quietOpen: false });
	});

	test("an older tree's board folds are ignored", () => {
		store.set("yard:sidebar-folders:ws1", JSON.stringify({ folded: { boards: true }, boards: ["b1"], groups: ["b1:docs"] }));
		const tree = new NavTree("ws1");
		expect(tree.folded("docs")).toBe(true);
		expect(tree.folded("recent")).toBe(false);
	});

	test("going to an item unfolds its section, once", () => {
		const tree = new NavTree("ws1");
		tree.setHidden("prototypes", false);
		tree.fold("prototypes");
		tree.reveal("prototypes", "p1");
		expect(tree.folded("prototypes")).toBe(false);
		tree.fold("prototypes");
		tree.reveal("prototypes", "p1");
		expect(tree.folded("prototypes")).toBe(true);
		tree.reveal("prototypes", "p2");
		expect(tree.folded("prototypes")).toBe(false);
	});

	test("Work is a place now: an older fold, hide or order of its section is ignored", () => {
		store.set("yard:sidebar-folders:ws1", JSON.stringify({ kinds: ["projects", "docs"] }));
		store.set("yard:sidebar-hidden-v2:ws1", JSON.stringify(["projects", "research"]));
		store.set("yard:sidebar-order:ws1", JSON.stringify(["projects", "docs"]));
		const tree = new NavTree("ws1");
		expect(tree.folded("projects")).toBe(false);
		expect(tree.folded("docs")).toBe(true);
		expect([...tree.hidden]).toEqual(["research"]);
		expect(tree.order).toEqual(["docs"]);
	});

	test("Active shows its first rows until unfolded, remembered per workspace", () => {
		const tree = new NavTree("ws1");
		expect(tree.activeAll).toBe(false);
		tree.showAllActive();
		expect(tree.activeAll).toBe(true);
		expect(new NavTree("ws1").activeAll).toBe(true);
		expect(new NavTree("ws2").activeAll).toBe(false);
		tree.showAllActive(false);
		expect(new NavTree("ws1").activeAll).toBe(false);
	});

	test("a broken stored value is ignored", () => {
		store.set("yard:sidebar-folders:ws1", "{not json");
		const tree = new NavTree("ws1");
		expect(tree.folded("recent")).toBe(false);
		expect(tree.folded("docs")).toBe(true);
	});
});

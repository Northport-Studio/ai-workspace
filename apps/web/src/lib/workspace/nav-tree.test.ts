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
	test("starts with nothing hidden", () => {
		expect(new NavTree("ws1").hidden.size).toBe(0);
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
		expect(new NavTree("ws1").isHidden("research")).toBe(true);
		expect(new NavTree("ws2").isHidden("research")).toBe(false);
	});

	test("unknown ids are dropped", () => {
		store.set("yard:sidebar-hidden:ws1", JSON.stringify(["repos", "home", "live", 3]));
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

	test("starts with the Recent pane unfolded and every kind folder folded", () => {
		const tree = new NavTree("ws1");
		expect(tree.paneFolded("recent")).toBe(false);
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
		expect(tree.panes).toEqual({ folded: [], sizes: {}, quietOpen: false, order: ["workspace", "projects", "recent", "resources"] });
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
		expect(paneStateOf({ folded: ["projects", "nope"], sizes: { projects: 4, resources: 0.4 }, chip: "uploads", quietOpen: "yes" })).toEqual({ folded: ["projects"], sizes: { resources: 0.4 }, quietOpen: false, order: ["workspace", "projects", "recent", "resources"] });
	});

	test("a stored pane order drops unknown ids and duplicates, and appends the panes it lacks", () => {
		expect(paneStateOf({ order: ["resources", "nope", "resources", "projects"] }).order).toEqual(["resources", "projects", "workspace", "recent"]);
		// An order stored before Recent was a pane: Recent comes last until it is moved.
		expect(paneStateOf({ order: ["workspace", "resources", "projects"] }).order).toEqual(["workspace", "resources", "projects", "recent"]);
	});

	test("panes move by drag and by one place, keep folds and sizes, hold after a reload, per workspace, and reset", () => {
		const tree = new NavTree("ws1");
		tree.foldPane("recent");
		tree.sizePanes({ projects: 0.7, resources: 0.3 });
		tree.movePane("recent", "projects");
		expect(tree.panes.order).toEqual(["workspace", "recent", "projects", "resources"]);
		tree.movePane("workspace", null);
		expect(tree.panes.order).toEqual(["recent", "projects", "resources", "workspace"]);
		expect(tree.nudgePane("recent", -1)).toBe(false);
		expect(tree.nudgePane("recent", 1)).toBe(true);
		expect(tree.panes.order).toEqual(["projects", "recent", "resources", "workspace"]);
		const again = new NavTree("ws1");
		expect(again.panes.order).toEqual(["projects", "recent", "resources", "workspace"]);
		expect(again.paneFolded("recent")).toBe(true);
		expect(again.panes.sizes).toEqual({ projects: 0.7, resources: 0.3 });
		expect(new NavTree("ws2").panes.order).toEqual(["workspace", "projects", "recent", "resources"]);
		again.resetPaneOrder();
		expect(new NavTree("ws1").panes.order).toEqual(["workspace", "projects", "recent", "resources"]);
	});

	test("a folded Recent folder of before becomes a folded Recent pane, and its folder fold is dropped", () => {
		store.set("yard:sidebar-folders:ws1", JSON.stringify({ kinds: ["recent", "repos"] }));
		const tree = new NavTree("ws1");
		expect(tree.paneFolded("recent")).toBe(true);
		expect(tree.folded("repos")).toBe(true);
		expect(JSON.parse(store.get("yard:sidebar-folders:ws1")!).kinds).toEqual(["repos"]);
		// Unfolded once, it stays so.
		tree.foldPane("recent", false);
		expect(new NavTree("ws1").paneFolded("recent")).toBe(false);
	});

	test("a folder dropped before another takes its place in the person's order", () => {
		const tree = new NavTree("ws1");
		tree.place(["docs", "prototypes", "canvases", "repos"], "repos", "prototypes");
		expect(tree.order).toEqual(["docs", "repos", "prototypes", "canvases"]);
		tree.place(["docs", "repos", "prototypes", "canvases"], "docs", null);
		expect(new NavTree("ws1").order).toEqual(["repos", "prototypes", "canvases", "docs"]);
	});

	test("an older tree's board folds are ignored", () => {
		store.set("yard:sidebar-folders:ws1", JSON.stringify({ folded: { boards: true }, boards: ["b1"], groups: ["b1:docs"] }));
		const tree = new NavTree("ws1");
		expect(tree.folded("docs")).toBe(true);
		expect(tree.paneFolded("recent")).toBe(false);
	});

	test("going to an item unfolds its section, once", () => {
		const tree = new NavTree("ws1");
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
		store.set("yard:sidebar-hidden:ws1", JSON.stringify(["projects", "research"]));
		store.set("yard:sidebar-order:ws1", JSON.stringify(["projects", "docs"]));
		const tree = new NavTree("ws1");
		expect(tree.folded("projects")).toBe(false);
		expect(tree.folded("docs")).toBe(true);
		expect([...tree.hidden]).toEqual(["research"]);
		expect(tree.order).toEqual(["docs"]);
	});

	test("a broken stored value is ignored", () => {
		store.set("yard:sidebar-folders:ws1", "{not json");
		const tree = new NavTree("ws1");
		expect(tree.paneFolded("recent")).toBe(false);
		expect(tree.folded("docs")).toBe(true);
	});
});

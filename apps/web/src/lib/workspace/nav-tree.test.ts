// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { NavTree as NavTreeType } from "./nav-tree.svelte.ts";

let NavTree: typeof NavTreeType;
const store = new Map<string, string>();
beforeAll(async () => {
	(globalThis as { localStorage?: unknown }).localStorage = {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
	};
	({ NavTree } = await import("./nav-tree.svelte.ts"));
});
beforeEach(() => store.clear());

describe("NavTree", () => {
	test("starts with both sections unfolded and nothing open under them", () => {
		const tree = new NavTree("ws1");
		expect(tree.folded("boards")).toBe(false);
		expect(tree.folded("work")).toBe(false);
		expect(tree.boards.size).toBe(0);
		expect(tree.projects).toBe(false);
	});

	test("the fold state survives a reload, per workspace", () => {
		const tree = new NavTree("ws1");
		tree.fold("work");
		tree.toggleBoard("b1");
		tree.toggleProjects(true);
		const again = new NavTree("ws1");
		expect(again.folded("work")).toBe(true);
		expect(again.expanded("b1")).toBe(true);
		expect(again.projects).toBe(true);
		expect(new NavTree("ws2").folded("work")).toBe(false);
	});

	test("going to a board unfolds Boards and the board", () => {
		const tree = new NavTree("ws1");
		tree.fold("boards");
		tree.follow("b1", null);
		expect(tree.folded("boards")).toBe(false);
		expect(tree.expanded("b1")).toBe(true);
	});

	test("a board folded while on it stays folded until another is opened", () => {
		const tree = new NavTree("ws1");
		tree.follow("b1", null);
		tree.toggleBoard("b1");
		tree.follow("b1", null);
		expect(tree.expanded("b1")).toBe(false);
		tree.follow("b2", null);
		tree.follow("b1", null);
		expect(tree.expanded("b1")).toBe(true);
	});

	test("opening a project unfolds Work and Projects, once", () => {
		const tree = new NavTree("ws1");
		tree.fold("work");
		tree.follow(null, "p1");
		expect(tree.folded("work")).toBe(false);
		expect(tree.projects).toBe(true);
		tree.toggleProjects(false);
		tree.follow(null, "p1");
		expect(tree.projects).toBe(false);
		tree.follow(null, "p2");
		expect(tree.projects).toBe(true);
	});

	test("a broken stored value is ignored", () => {
		store.set("yard:nav-tree:ws1", "{not json");
		const tree = new NavTree("ws1");
		expect(tree.folded("boards")).toBe(false);
	});
});

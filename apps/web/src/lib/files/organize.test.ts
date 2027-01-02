// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ItemFolder } from "@yard/shared/contract";
import { classify, elsewhere, itemOfPath, placeCrumbs, tucked } from "./organize.ts";

/** A folder holding `names` (a name ending in `/` is a folder). */
const dir = (path: string, ...names: string[]) => ({ path, name: path.split("/").pop()!, dir: true, inside: { names, total: names.length } });
const file = (path: string) => ({ path, name: path.split("/").pop()!, dir: false });
const none = { items: new Set<string>() };
const kind = (entry: Parameters<typeof classify>[0], items: string[] = []) => classify(entry, { items: new Set(items) }).kind;

/** The top of a real project on each layout: every folder Yard has made there over time, and the person's own. */
const V1 = [dir(".yard", "canvas/", "docs/"), dir(".archived", "old-work/"), dir("canvas", "blk_20gtvdn019rh4njs387skv98r8.md", "blk_2a.json"), dir("uploads", "logo.png"), dir("contexts"), dir("sheets", "sht_01abc/"), dir("prototypes", "checkout-flow/"), dir("goals", "ship-it/"), dir("studio", "clips/", "videos/"), dir("actions", ".git/", "deploy/"), dir("repos", "atlas/"), dir("bulk-select", "spec.md", ".yard/", "atlas/"), dir("marketing", "plan.md"), file("notes.md")];
const V2 = [dir(".yard", "items/", "layout.json"), dir("canvas"), dir("uploads"), dir("files", "brand.pdf"), dir("contexts"), dir("sheets"), dir("goals"), dir("prototypes"), dir("studio", "capture/", "clips/", "graphics/", "videos/", "voice/"), dir("repos", "atlas/"), dir("marketing", "plan.md"), file("notes.md")];

describe("classify: the top of a project", () => {
	const shown = (entries: typeof V1, items: string[]) => entries.filter((e) => !tucked(classify(e, { items: new Set(items) })) && !elsewhere(classify(e, { items: new Set(items) }))).map((e) => classify(e, { items: new Set(items) }).label ?? e.name);

	test("layout v1: only the person's own and what they uploaded", () => {
		expect(shown(V1, ["bulk-select"])).toEqual(["Uploads", "marketing", "notes.md"]);
		expect(kind(V1.find((e) => e.name === "bulk-select")!, ["bulk-select"])).toBe("item");
		expect(kind(V1.find((e) => e.name === "repos")!)).toBe("repos");
	});

	test("layout v2: empty uploads is tucked away, files/ with something in it shows", () => {
		expect(shown(V2, [])).toEqual(["Shared files", "marketing", "notes.md"]);
	});

	test("every system folder says what it is, and none of Yard's folders can be moved", () => {
		for (const entry of [...V1, ...V2]) {
			const place = classify(entry, { items: new Set(["bulk-select"]) });
			if (place.kind === "system") expect(place.what).toBeTruthy();
			if (place.kind !== "own") expect(place.kept).toBe(true);
			else expect(place.kept).toBeUndefined();
		}
	});
});

describe("classify: a folder that only shares a name", () => {
	test("with the person's files in it, it shows", () => {
		for (const entry of [dir("canvas", "sketch.png"), dir("canvas", "blk_a1.md", "my-notes.md"), dir("goals", "2026.xlsx"), dir("sheets", "budget.csv"), dir("prototypes", "index.html"), dir("studio", "clips/", "Photos/"), dir("contexts", "persona.md"), dir("actions", "deploy/"), dir("actions", "todo.md")]) expect([entry.path, kind(entry)]).toEqual([entry.path, "own"]);
	});
	test("one that could not be looked into, or holds more than was read, shows", () => {
		expect(kind({ path: "canvas", name: "canvas", dir: true })).toBe("own");
		expect(kind({ ...dir("goals", "a/"), inside: { names: ["a/"], total: 500 } })).toBe("own");
	});
	test("an unknown folder shows, empty or not, and so does a file with a system name", () => {
		expect(kind(dir("drafts"))).toBe("own");
		expect(kind(dir("drafts", "a.md"))).toBe("own");
		expect(kind(file("goals"))).toBe("own");
	});
	test("only at the top: docs/canvas and docs/uploads are anybody's", () => {
		expect(kind(dir("docs/canvas"))).toBe("own");
		expect(kind(dir("docs/uploads", "a.png"))).toBe("own");
	});
});

describe("classify: items and what is under Yard's folders", () => {
	test("an item's folder nobody has a record of is told by its spec and its .yard", () => {
		expect(kind(dir("lost-work", "spec.md", ".yard/", "atlas/"))).toBe("item");
		expect(kind(dir("docs", "spec.md"))).toBe("own");
	});
	test("in an item's folder its own canvas/ and .yard/ are tucked away, its repo shows", () => {
		expect(kind(dir("bulk-select/canvas", "blk_a1.md"), ["bulk-select"])).toBe("system");
		expect(kind(dir("bulk-select/.yard"), ["bulk-select"])).toBe("system");
		expect(kind(dir("bulk-select/atlas", "src/"), ["bulk-select"])).toBe("own");
		expect(kind(dir(".archived/old/canvas"), [".archived/old"])).toBe("system");
	});
	test("browsing .yard and .archived shows what is there, and keeps it in place", () => {
		expect(classify(dir(".yard/items", "AL-1.item/"), none)).toEqual({ kind: "own", kept: true });
		expect(classify(dir(".archived/old"), none)).toEqual({ kind: "own", kept: true });
		expect(classify(file(".yard/docs/plan.ydoc/index.md"), none)).toEqual({ kind: "own" });
		expect(kind(file(".env"))).toBe("dot");
	});
});

const folders: ItemFolder[] = [
	{ path: "bulk-select", open: true, item: { id: "i1", key: "AL-1", title: "Bulk select for assets" }, title: "Bulk select for assets", mtimeMs: 1, checkouts: [] },
	{ path: ".yard/items/AL-2.item", open: true, item: { id: "i2", key: "AL-2", title: "Search" }, title: "Search", mtimeMs: 1, checkouts: [{ repo: "atlas", path: ".yard/worktrees/AL-2--atlas" }] },
];

describe("where a path is, in words", () => {
	const words = (path: string) => placeCrumbs(path, folders, (to) => `/${to}`).map((c) => (c.href ? `${c.label} -> ${c.href}` : c.label));
	test("an item's folder is under Items by its key and title, at any depth", () => {
		expect(words("bulk-select")).toEqual(["Files -> /", "Items -> /~items", "AL-1 Bulk select for assets"]);
		expect(words("bulk-select/atlas/src")).toEqual(["Files -> /", "Items -> /~items", "AL-1 Bulk select for assets -> /bulk-select", "atlas -> /bulk-select/atlas", "src"]);
		expect(words(".yard/worktrees/AL-2--atlas/src")).toEqual(["Files -> /", "Items -> /~items", "AL-2 Search -> /.yard/items/AL-2.item", "atlas -> /.yard/worktrees/AL-2--atlas", "src"]);
	});
	test("clones are under Repositories, uploads by their shown name, the rest by their folders", () => {
		expect(words("repos/atlas/src")).toEqual(["Files -> /", "Repositories -> /~repos", "atlas -> /repos/atlas", "src"]);
		expect(words("uploads")).toEqual(["Files -> /", "Uploads"]);
		expect(words("docs/uploads")).toEqual(["Files -> /", "docs -> /docs", "uploads"]);
		expect(words("")).toEqual(["Files"]);
	});
	test("bulk-select-2 is not in bulk-select", () => {
		expect(itemOfPath(folders, "bulk-select-2")).toBeNull();
	});
});

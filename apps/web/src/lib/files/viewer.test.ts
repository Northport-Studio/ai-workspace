import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ItemFolder } from "@yard/shared/contract";
import type { FolderRow } from "./listing.ts";
import { folderMenu, rowMenu } from "./row-menu.ts";

const silent = () => new Promise(() => {});
mock.module("#lib/api.ts", () => ({ api: { GET: silent, POST: silent, PUT: silent, PATCH: silent, DELETE: silent }, ApiRequestError, settle, unwrap }));

let viewer: typeof import("./viewer.svelte.ts");
let items: typeof import("./item-folders.svelte.ts");
let route: typeof import("./files-route.svelte.ts");
beforeAll(async () => {
	viewer = await import("./viewer.svelte.ts");
	items = await import("./item-folders.svelte.ts");
	route = await import("./files-route.svelte.ts");
});

const row = (path: string, over: Partial<FolderRow> = {}): FolderRow => ({ path, id: path, name: path.split("/").pop()!, dir: false, size: 1, mtimeMs: 1, kind: "File", bundle: false, ...over });
const ids = (list: { id: string; separator?: boolean; heading?: boolean }[]) => list.filter((i) => !i.separator && !i.heading).map((i) => i.id);

describe("the viewer", () => {
	test("what a file is drawn as; markup is read, never rendered; an unknown name is tried as text", () => {
		const kinds = Object.fromEntries(["a.md", "a.ts", "page.html", "logo.svg", "a.png", "a.mp4", "a.mp3", "a.pdf", "a.csv", "a.tsv", "a.ipynb", "a.glb", "a.zip", "Makefile.local", "LICENSE"].map((n) => [n, viewer.viewerKind(n)]));
		expect(kinds).toEqual({ "a.md": "markdown", "a.ts": "code", "page.html": "code", "logo.svg": "code", "a.png": "image", "a.mp4": "video", "a.mp3": "audio", "a.pdf": "pdf", "a.csv": "table", "a.tsv": "table", "a.ipynb": "notebook", "a.glb": "model", "a.zip": "other", "Makefile.local": "text", LICENSE: "text" });
	});

	test("the files beside it, in the folder's order, folders passed over", () => {
		const rows = [row("src", { dir: true }), row("a.md"), row("plan.ydoc", { dir: true, bundle: true }), row("b.md"), row("c.md")];
		const at = viewer.beside(rows, "b.md");
		expect([at.at, at.total, at.prev?.path, at.next?.path]).toEqual([1, 3, "a.md", "c.md"]);
		expect(viewer.beside(rows, "a.md").prev).toBeNull();
		const gone = viewer.beside(rows, "gone.md");
		expect([gone.at, gone.prev, gone.next]).toEqual([-1, null, null]);
	});
});

describe("the right-click menu", () => {
	const ctx = { starred: false, opens: true, reveal: null, busy: false, renames: true };
	test("a file, a folder, several", () => {
		expect(ids(rowMenu([row("a.md")], ctx))).toEqual(["open", "open-tab", "open-side", "open-browser", "edit", "rename", "move", "attach", "star", "download", "copy-path", "copy-link", "details", "trash"]);
		expect(ids(rowMenu([row("docs", { dir: true })], { ...ctx, starred: true }))).toEqual(["open", "open-tab", "open-side", "open-browser", "rename", "move", "star", "download", "copy-path", "copy-link", "details", "trash"]);
		expect(ids(rowMenu([row("a.md"), row("b.md")], ctx))).toEqual(["move", "attach", "ask", "download", "copy-path", "trash"]);
		expect(rowMenu([], ctx)).toEqual([]);
	});
	test("Yard's folders keep their place: rename, move and trash are off and say why", () => {
		const menu = rowMenu([row("uploads", { dir: true, place: { kind: "shared", kept: true } })], ctx);
		expect(menu.filter((i) => i.disabled).map((i) => [i.id, i.meta])).toEqual([["rename", "Kept by Yard"], ["move", "Kept by Yard"], ["trash", "Kept by Yard"]]);
	});
	test("beside the rows: the folder's own", () => {
		expect(ids(folderMenu({ showHidden: false, hidden: "System folders", busy: false }))).toEqual(["new-folder", "upload", "select-all", "hidden", "copy-folder-link"]);
	});
});

describe("the items' folders", () => {
	const folder = (path: string, key: string | null, title: string, open: boolean): ItemFolder => ({ path, open, item: key ? { id: path, key, title } : null, title, mtimeMs: 1, checkouts: [] });
	const list = [folder("bulk-select", "AL-1", "Bulk select for assets", true), folder("search", "AL-2", "Search", true), folder(".archived/old", "AL-3", "Old search", false)];

	test("open and closed apart, found by key or title", () => {
		const words = (typed: string) => Object.values(items.itemGroups(list, typed)).map((g) => g.map((f: ItemFolder) => f.item?.key));
		expect(words("")).toEqual([["AL-1", "AL-2"], ["AL-3"]]);
		expect(words("search")).toEqual([["AL-2"], ["AL-3"]]);
		expect(words("al-1")).toEqual([["AL-1"], []]);
	});

	test("a folder that is an item's by its contents but has no record is listed with the closed ones", async () => {
		const top = [{ path: "lost", name: "lost", dir: true, inside: { names: ["spec.md", ".yard/"], total: 2 } }, { path: "docs", name: "docs", dir: true, inside: { names: ["a.md"], total: 1 } }];
		const state = new items.ItemFoldersState(() => "p-items", () => top, { client: { itemFolders: async () => ({ folders: list }) } });
		expect(state.loaded).toBe(false);
		await state.load();
		expect(state.loaded).toBe(true);
		expect(state.folders.map((f) => [f.path, f.open])).toEqual([["bulk-select", true], ["search", true], [".archived/old", false], ["lost", false]]);
	});
});

describe("Move to…", () => {
	test("offers the project's folders, not where the file is, not into itself, not Yard's", async () => {
		const move = new route.MoveTo(() => "p", () => ["empty", "goals"], (path) => path === "goals", async () => ({ files: ["docs/specs/a.md", "docs/b.md", "src/x.ts"] }));
		await move.ask(["docs/b.md"]);
		expect(move.choices).toEqual(["", "empty", "src", "docs/specs"]);
		move.query = "spec";
		expect(move.choices).toEqual(["docs/specs"]);
		await move.ask(["docs"]);
		expect(move.choices).toEqual(["empty", "src"]);
	});
});

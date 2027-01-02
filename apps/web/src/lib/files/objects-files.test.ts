// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FolderEntry, FolderListing, TrashEntry } from "@yard/shared/contract";
import type { FilesClient } from "./client.ts";
import { FolderState } from "./folder.svelte.ts";
import { hiddenCount, visibleEntries } from "./hidden.ts";
import { filesHref, kindWord, nextSort, parseFilesPath, sortRows, toRow } from "./listing.ts";
import { projectOfScope } from "./scope.ts";
import { TrashState } from "./trash.svelte.ts";

const entry = (path: string, dir = false, size = 10, mtimeMs = 1): FolderEntry => ({ path, name: path.split("/").pop()!, dir, size, mtimeMs });

const ENTRIES = [entry("notes.md"), entry(".env"), entry(".yard", true), entry("src", true), entry("plan.ydoc", true), entry(".yard/report.md")];

const trashed = (id: string, from: string): TrashEntry => ({ id, name: from.split("/").pop()!, from, dir: false, size: 3, trashedAt: `2026-12-0${id.length}T10:00:00Z`, by: null, keptUntil: "2027-01-30T10:00:00Z", bundle: false });

function fakeClient(over: Partial<FilesClient> = {}): FilesClient {
	const fail = () => Promise.reject(new Error("not in this test"));
	return { projects: fail, folder: fail, trash: fail, putInTrash: fail, restore: fail, purge: fail, history: fail, diff: fail, revert: fail, ...over } as FilesClient;
}

describe("hidden files", () => {
	test("visibleEntries drops dotfiles and .yard bookkeeping unless shown, and keeps the work paths", () => {
		const shown = visibleEntries(ENTRIES, false).map((e) => e.path);
		expect(shown).toEqual(["notes.md", "src", "plan.ydoc", ".yard/report.md"]);
		expect(visibleEntries(ENTRIES, true)).toHaveLength(ENTRIES.length);
		expect(hiddenCount(ENTRIES)).toBe(2);
	});

	test("Yard's folders are behind the same switch; an item's folder and the clones are no rows at all", () => {
		const placed = [
			{ path: "docs", place: { kind: "own" as const } },
			{ path: "goals", place: { kind: "system" as const } },
			{ path: "bulk-select", place: { kind: "item" as const } },
			{ path: "repos", place: { kind: "repos" as const } },
		];
		expect(visibleEntries(placed, false).map((e) => e.path)).toEqual(["docs"]);
		expect(visibleEntries(placed, true).map((e) => e.path)).toEqual(["docs", "goals"]);
		expect(hiddenCount(placed)).toBe(1);
	});

	test("opening .yard shows what is in it", () => {
		expect(visibleEntries([entry(".yard/docs", true), entry(".yard/layout.json")], false)).toHaveLength(2);
	});
});

describe("listing", () => {
	test("the path segment names a folder, the history or the trash", () => {
		expect(parseFilesPath("")).toEqual({ view: "folder", path: "" });
		expect(parseFilesPath("src/lib")).toEqual({ view: "folder", path: "src/lib" });
		expect(parseFilesPath("~history")).toEqual({ view: "history" });
		expect(parseFilesPath("~trash")).toEqual({ view: "trash" });
		expect(filesHref("northport", "SHED", "docs/a b")).toBe("/northport/SHED/files/docs/a%20b");
		expect(filesHref("northport", "SHED", "")).toBe("/northport/SHED/files");
	});

	test("the items' folders and the clones have a page of their own", () => {
		expect(parseFilesPath("~items")).toEqual({ view: "items" });
		expect(parseFilesPath("~repos")).toEqual({ view: "repos" });
	});

	test("plain folders sort first, bundles with files, numbers in order", () => {
		const rows = [entry("b10.md"), entry("b2.md"), entry("zeta", true), entry("plan.ydoc", true)].map(toRow);
		expect(sortRows(rows, { key: "name", dir: "asc" }).map((r) => r.name)).toEqual(["zeta", "b2.md", "b10.md", "plan.ydoc"]);
		expect(kindWord("plan.ydoc", true)).toBe("Doc");
		expect(kindWord("notes.md", false)).toBe("Markdown");
		expect(nextSort({ key: "name", dir: "asc" }, "modified")).toEqual({ key: "modified", dir: "desc" });
	});

	test("a scope is all, a project key or a slug", () => {
		const projects = [{ id: "p1", key: "SHED", slug: "shed" }, { id: "p2", key: null, slug: "misc" }] as never[];
		expect(projectOfScope(projects, "all")).toBeNull();
		expect(projectOfScope(projects, "shed")).toMatchObject({ id: "p1" });
		expect(projectOfScope(projects, "misc")).toMatchObject({ id: "p2" });
		expect(projectOfScope(projects, "nope")).toBeUndefined();
	});
});

describe("FolderState: the Hidden files toggle", () => {
	const listing: FolderListing = { path: "", entries: ENTRIES, truncated: false, hidden: true, hiddenCount: 2 };

	test("starts from the remembered choice and remembers a change", async () => {
		const saved: boolean[] = [];
		const folder = new FolderState(() => "p1", () => "", { client: fakeClient({ folder: async () => listing }), remember: { get: () => true, set: (v) => saved.push(v) } });
		await folder.load();
		expect(folder.showHidden).toBe(true);
		expect(folder.rows.map((r) => r.path)).toContain(".env");
		folder.toggleHidden();
		expect(saved).toEqual([false]);
		expect(folder.rows.map((r) => r.path)).not.toContain(".env");
		expect(folder.hidden).toBe(2);
	});

	test("hiding drops hidden rows from the selection, so Trash never takes what is not shown", async () => {
		const asked: string[][] = [];
		const folder = new FolderState(() => "p1", () => "", {
			client: fakeClient({ folder: async () => listing, putInTrash: async (_p, paths) => (asked.push(paths), { trashed: [], failed: [] }) }),
			remember: { get: () => true, set: () => {} },
		});
		await folder.load();
		folder.select({ ids: [".env", "notes.md"], anchor: ".env", cursor: ".env" });
		folder.setHidden(false);
		expect(folder.selected).toEqual(["notes.md"]);
		expect(folder.selection.cursor).toBeNull();
		await folder.trash();
		expect(asked).toEqual([["notes.md"]]);
	});

	test("moving to Trash offers Undo, which restores", async () => {
		const notes: { text: string; undo?: () => void }[] = [];
		const restored: string[][] = [];
		const folder = new FolderState(() => "p1", () => "", {
			client: fakeClient({
				folder: async () => listing,
				putInTrash: async () => ({ trashed: [trashed("t1", "notes.md")], failed: [] }),
				restore: async (_p, ids) => (restored.push(ids), { restored: [{ id: "t1", path: "notes.md" }], failed: [] }),
			}),
			notify: (text, _tone, undo) => notes.push({ text, undo }),
			remember: { get: () => false, set: () => {} },
		});
		await folder.load();
		await folder.trash(["notes.md"]);
		expect(notes[0]!.text).toBe("Moved notes.md to Trash");
		notes[0]!.undo?.();
		await Promise.resolve();
		expect(restored).toEqual([["t1"]]);
	});
});

describe("TrashState: restore and delete forever", () => {
	test("restore takes the item out of the trash and says where it went", async () => {
		const notes: string[] = [];
		const trash = new TrashState(() => "p1", {
			client: fakeClient({
				trash: async () => ({ entries: [trashed("t1", "docs/a.md"), trashed("t22", "b.md")], truncated: false, keptDays: 30 }),
				restore: async () => ({ restored: [{ id: "t1", path: "docs/a.md" }], failed: [] }),
			}),
			notify: (text) => notes.push(text),
		});
		await trash.load();
		expect(trash.rows.map((r) => r.id)).toEqual(["t22", "t1"]);
		await trash.restore(["t1"]);
		expect(trash.rows.map((r) => r.id)).toEqual(["t22"]);
		expect(notes).toEqual(["Restored docs/a.md"]);
	});

	test("a restore onto a taken path stays in the trash and says why", async () => {
		const notes: string[] = [];
		const trash = new TrashState(() => "p1", {
			client: fakeClient({
				trash: async () => ({ entries: [trashed("t1", "a.md")], truncated: false, keptDays: 30 }),
				restore: async () => ({ restored: [], failed: [{ id: "t1", code: "exists", message: "exists" }] }),
			}),
			notify: (text) => notes.push(text),
		});
		await trash.load();
		await trash.restore(["t1"]);
		expect(trash.rows).toHaveLength(1);
		expect(notes[0]).toContain("something else is there now");
	});

	test("deleting more than 20 forever asks for the count typed", async () => {
		const many = Array.from({ length: 21 }, (_, i) => trashed(`t${i}`, `f${i}.md`));
		const purged: string[][] = [];
		const trash = new TrashState(() => "p1", {
			client: fakeClient({ trash: async () => ({ entries: many, truncated: false, keptDays: 30 }), purge: async (_p, ids) => (purged.push(ids), { removed: ids }) }),
		});
		await trash.load();
		trash.askEmpty();
		expect(trash.confirm?.typed).toBe(true);
		expect(trash.confirmReady).toBe(false);
		await trash.confirmPurge();
		expect(purged).toEqual([]);
		trash.typeConfirm(" 21 ");
		expect(trash.confirmReady).toBe(true);
		await trash.confirmPurge();
		expect(purged[0]).toHaveLength(21);
		expect(trash.rows).toHaveLength(0);
		expect(trash.confirm).toBeNull();
	});

	test("a few are deleted with a plain confirm", async () => {
		const trash = new TrashState(() => "p1", {
			client: fakeClient({ trash: async () => ({ entries: [trashed("t1", "a.md")], truncated: false, keptDays: 30 }), purge: async (_p, ids) => ({ removed: ids }) }),
		});
		await trash.load();
		trash.askPurge(["t1"]);
		expect(trash.confirm?.typed).toBe(false);
		expect(trash.confirmReady).toBe(true);
		trash.cancelPurge();
		expect(trash.confirm).toBeNull();
	});
});

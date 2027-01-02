/**
 * The Files page's routes (plan A6, A12): one folder with or without its hidden entries, the trash (a bundle put back
 * is live again in the object registry), and the history (diff of a commit, revert or restore as the caller).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FileCopies, FileMoveResult, FileVersionContent, FileVersions, FolderListing, HistoryDiff, ItemFolders, ProjectHistory, TrashList, TrashRestoreResult } from "@yard/shared/contract";
import { eq, inArray } from "drizzle-orm";
import { alias, container, item, object, objectLink, project } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { fileCopy } from "./files.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let ada: TestUser;
let wsId: string;
let orgId: string;
let features: string[] = ["objects@1", "trash@1"];
const calls: { method: string; params: Record<string, unknown> }[] = [];
/** What the fake runner's disk has, for fs.stat (moves and new folders check it first). */
const disk = new Set(["shed/plan.md", "shed/notes.md", "shed/taken.md", ".yard/docs/brief.ydoc", "shed/sub"]);

/** Folders with entries of their own, by path: a name that ends in `/` is a folder. Any other path lists the same three. */
const tree: Record<string, string[]> = {};
const listed = (path: string, name: string) => ({ path: [path, name.replace(/\/$/, "")].filter(Boolean).join("/"), name: name.replace(/\/$/, ""), dir: name.endsWith("/"), size: 0, mtimeMs: 1 });

beforeAll(async () => {
	t = await createTestApp();
	ada = await t.signUp("ada@northport.dev", "Ada Shed");
	orgId = await t.createOrg(ada, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, ada, { slug: "shed", name: "Shed", runnerId });
	fakeRunner(t, runnerId, (method, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === "fs.stat") return { exists: disk.has(params.path as string) };
		if (method === "fs.move") {
			disk.delete(params.from as string);
			disk.add(params.to as string);
			return { ok: true };
		}
		if (method === "fs.list" && String(params.path).endsWith("/.meta/history"))
			return { entries: [{ path: ".yard/docs/brief.ydoc/.meta/history/2026-12-29T12-00-00.md", name: "2026-12-29T12-00-00.md", dir: false, size: 40, mtimeMs: Date.parse("2026-12-29T12:00:00Z") }], truncated: false };
		if (method === "fs.list" && tree[params.path as string]) return { entries: tree[params.path as string]!.map((name) => listed(params.path as string, name)), truncated: false };
		if (method === "git.show") return { exists: true, text: "# Brief, as it was\n", size: 19, truncated: false, sha: params.ref };
		if (method === "fs.read") return { content: "# Brief, a snapshot\n", encoding: "utf8", size: 20, truncated: false };
		if (method === "fs.list")
			return {
				entries: [
					{ path: "shed/.yard", name: ".yard", dir: true, size: 0, mtimeMs: 1 },
					{ path: "shed/.env", name: ".env", dir: false, size: 10, mtimeMs: 1 },
					{ path: "shed/plan.md", name: "plan.md", dir: false, size: 120, mtimeMs: 2 },
				],
				truncated: false,
			};
		if (method === "trash.list") return { entries: [{ id: "plan.md-1767000000000", name: "plan.md", from: "shed/plan.md", dir: false, size: 120, trashedAt: 1_767_000_000_000, by: "Ada Shed", bundle: false }], truncated: false };
		if (method === "trash.put") return { trashed: [], failed: [] };
		if (method === "trash.restore") return { restored: (params.ids as string[]).map((id) => ({ id, path: id.startsWith("remap") ? ".yard/prototypes/remap.yproto" : "shed/plan.md" })), failed: [] };
		if (method === "git.log") return { commits: [{ sha: "a".repeat(40), short: "aaaaaaa", message: "Plan edits (run_abc12345)", author: "Ada", email: "ada@northport.dev", date: "2026-12-29T10:00:00Z" }] };
		if (method === "git.diffFiles") return { files: [{ path: "shed/plan.md", status: "M", additions: 2, deletions: 1, binary: false }] };
		if (method === "git.diff") return { diff: "@@ -1 +1 @@\n-a\n+b\n", truncated: false };
		if (method === "git.revert" || method === "history.restore") return { sha: "b".repeat(40) };
		return { ok: true };
	});
	t.deps.links.capabilities = () => ({ ...caps, features });
});
afterAll(() => t?.close());

describe("GET /v1/projects/{project}/files", () => {
	test("hidden entries are left out, and counted, unless asked for", async () => {
		const off = (await (await ada.get(`/v1/projects/${wsId}/files?path=shed`)).json()) as FolderListing;
		expect(off.entries.map((e) => e.name)).toEqual(["plan.md"]);
		expect(off.hiddenCount).toBe(2);
		const on = (await (await ada.get(`/v1/projects/${wsId}/files?path=shed&hidden=1`)).json()) as FolderListing;
		expect(on.entries.map((e) => e.name)).toEqual([".yard", ".env", "plan.md"]);
		expect(on.hidden).toBe(true);
		expect(on.hiddenCount).toBe(0);
	});
	test("a path out of the project is refused before the runner sees it", async () => {
		expect((await ada.get(`/v1/projects/${wsId}/files?path=../etc`)).status).toBe(400);
	});
});

describe("what is in the folders", () => {
	test("inside=1 says what each plain folder holds, and nothing for a bundle or a file", async () => {
		tree.look = ["docs/", "plan.ydoc/", "notes.md"];
		tree["look/docs"] = ["a.md", ".env", "sub/"];
		const plain = (await (await ada.get(`/v1/projects/${wsId}/files?path=look`)).json()) as FolderListing;
		expect(plain.entries.some((e) => e.inside)).toBe(false);
		calls.length = 0;
		const got = (await (await ada.get(`/v1/projects/${wsId}/files?path=look&inside=1`)).json()) as FolderListing;
		expect(got.entries.map((e) => e.inside ?? null)).toEqual([{ names: ["a.md", ".env", "sub/"], total: 3 }, null, null]);
		expect(calls.filter((c) => c.method === "fs.list").map((c) => c.params.path)).toEqual(["look", "look/docs"]);
	});

	test("items: each item's folder with its key and title, open ones first; a folder that is no item's is left out", async () => {
		const { db } = t.deps;
		await db.update(project).set({ key: "SHED", layoutVersion: 2 }).where(eq(project.id, wsId));
		const box = async (slug: string, title: string, over: Partial<typeof container.$inferInsert> = {}) => (await db.insert(container).values({ workspaceId: wsId, slug, title, instructions: title, status: "ready", createdBy: ada.id, ...over }).returning({ id: container.id }))[0]!.id;
		const make = async (number: number, title: string, over: Partial<typeof item.$inferInsert> = {}) => (await db.insert(item).values({ orgId, projectId: wsId, number, title, ...over }).returning({ id: item.id }))[0]!.id;
		await make(101, "Bulk select", { containerId: await box("bulk-select", "Bulk select"), derivedStatus: "agents_working" });
		await make(102, "Old work", { containerId: await box("old-work", "Old work", { closedAt: new Date() }), derivedStatus: "done" });
		await make(103, "A bundle", { derivedStatus: "queued" });
		const moved = await make(104, "Renamed since");
		await db.insert(alias).values({ orgId, kind: "container_slug", scopeId: wsId, oldValue: "first-name", targetKind: "item", targetId: moved });
		tree[""] = ["bulk-select/", "first-name/", "docs/", "readme.md"];
		tree[".archived"] = ["old-work/", "nobody-knows/"];
		tree[".yard/items"] = ["SHED-103.item/"];
		tree[".yard/archive/items"] = [];
		tree[".yard/worktrees"] = ["SHED-103--atlas/", "SHED-103--site--f2/"];
		const { folders } = (await (await ada.get(`/v1/projects/${wsId}/files/items`)).json()) as ItemFolders;
		expect(folders.map((f) => [f.path, f.item?.key ?? null, f.title, f.open])).toEqual([
			["first-name", "SHED-104", "Renamed since", true],
			[".yard/items/SHED-103.item", "SHED-103", "A bundle", true],
			["bulk-select", "SHED-101", "Bulk select", true],
			[".archived/old-work", "SHED-102", "Old work", false],
			[".archived/nobody-knows", null, "nobody-knows", false],
		]);
		expect(folders[1]!.checkouts).toEqual([
			{ repo: "atlas", path: ".yard/worktrees/SHED-103--atlas" },
			{ repo: "site", path: ".yard/worktrees/SHED-103--site--f2" },
		]);
		delete tree[""];
	});

	test("another org's project has no folders to tell of", async () => {
		const eve = await t.signUp("eve@elsewhere.dev", "Eve");
		expect((await eve.get(`/v1/projects/${wsId}/files/items`)).status).toBe(404);
	});
});

describe("the trash", () => {
	test("lists with who and until when", async () => {
		const list = (await (await ada.get(`/v1/projects/${wsId}/files/trash`)).json()) as TrashList;
		expect(list.entries[0]).toMatchObject({ id: "plan.md-1767000000000", by: "Ada Shed", trashedAt: new Date(1_767_000_000_000).toISOString(), keptUntil: new Date(1_767_000_000_000 + 30 * 86_400_000).toISOString() });
	});
	test("putting away says who did it", async () => {
		calls.length = 0;
		await ada.post(`/v1/projects/${wsId}/files/trash`, { paths: ["shed/plan.md"] });
		expect(calls.find((c) => c.method === "trash.put")?.params).toMatchObject({ paths: ["shed/plan.md"], by: "Ada Shed" });
	});
	test("restoring a bundle makes its object live again", async () => {
		const [row] = await t.deps.db.insert(object).values({ orgId, projectId: wsId, kind: "prototype", refId: ".yard/prototypes/remap.yproto", path: ".yard/trash/remap.yproto-1767000000000", title: "Remap", deletedAt: new Date() }).returning();
		const res = (await (await ada.post(`/v1/projects/${wsId}/files/restore`, { ids: ["remap.yproto-1767000000000", "plan.md-1767000000000"] })).json()) as TrashRestoreResult;
		expect(res.restored.map((r) => r.path)).toEqual([".yard/prototypes/remap.yproto", "shed/plan.md"]);
		const [after] = await t.deps.db.select().from(object).where(eq(object.id, row!.id));
		expect(after?.path).toBe(".yard/prototypes/remap.yproto");
		expect(after?.deletedAt).toBeNull();
	});
	test("a runner without trash@1 is told to update", async () => {
		features = ["objects@1"];
		const res = await ada.get(`/v1/projects/${wsId}/files/trash`);
		features = ["objects@1", "trash@1"];
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("runner_outdated");
	});
});

describe("history", () => {
	test("commits name their run", async () => {
		const h = (await (await ada.get(`/v1/projects/${wsId}/history`)).json()) as ProjectHistory;
		expect(h.commits[0]).toMatchObject({ short: "aaaaaaa", run: "run_abc12345" });
	});
	test("a commit's diff: its files and the first file's text", async () => {
		const d = (await (await ada.get(`/v1/projects/${wsId}/history/${"a".repeat(40)}/diff`)).json()) as HistoryDiff;
		expect(d.files.map((f) => f.path)).toEqual(["shed/plan.md"]);
		expect(d.path).toBe("shed/plan.md");
		expect(d.diff).toContain("+b");
	});
	test("revert and restore go to the runner as the caller", async () => {
		calls.length = 0;
		await ada.post(`/v1/projects/${wsId}/history/${"a".repeat(40)}/revert`, { mode: "revert" });
		await ada.post(`/v1/projects/${wsId}/history/${"a".repeat(40)}/revert`, { mode: "restore" });
		expect(calls.map((c) => c.method)).toEqual(["git.revert", "history.restore"]);
		expect(calls[0]?.params.author).toEqual({ name: "Ada Shed", email: "ada@northport.dev" });
	});
});

describe("new folder, rename and move", () => {
	test("a new folder is refused when the name is taken", async () => {
		expect((await ada.post(`/v1/projects/${wsId}/files/folder`, { path: "shed/sub" })).status).toBe(409);
		expect((await ada.post(`/v1/projects/${wsId}/files/folder`, { path: "shed/fresh" })).status).toBe(200);
		expect((await ada.post(`/v1/projects/${wsId}/files/folder`, { path: "shed/a/b" })).status).toBe(200);
		expect((await ada.post(`/v1/projects/${wsId}/files/folder`, { path: "shed/ bad" })).status).toBe(400);
	});
	test("a move onto a taken name, into itself, or off its bundle suffix is refused; the rest go", async () => {
		const res = (await (
			await ada.post(`/v1/projects/${wsId}/files/move`, {
				moves: [
					{ from: "shed/notes.md", to: "shed/taken.md" },
					{ from: "shed/sub", to: "shed/sub/deeper" },
					{ from: ".yard/docs/brief.ydoc", to: ".yard/docs/brief.md" },
					{ from: "shed/gone.md", to: "shed/here.md" },
					{ from: "shed/notes.md", to: "shed/sub/notes.md" },
				],
			})
		).json()) as FileMoveResult;
		expect(res.failed.map((f) => f.code)).toEqual(["exists", "into_itself", "suffix", "missing"]);
		expect(res.moved).toEqual([{ from: "shed/notes.md", to: "shed/sub/notes.md" }]);
	});
	test("a renamed bundle takes its object along", async () => {
		const [row] = await t.deps.db.insert(object).values({ orgId, projectId: wsId, kind: "doc", refId: ".yard/docs/brief.ydoc", path: ".yard/docs/brief.ydoc", title: "Brief" }).returning();
		const res = (await (await ada.post(`/v1/projects/${wsId}/files/move`, { moves: [{ from: ".yard/docs/brief.ydoc", to: ".yard/docs/plan.ydoc" }] })).json()) as FileMoveResult;
		expect(res.moved).toHaveLength(1);
		const [after] = await t.deps.db.select().from(object).where(eq(object.id, row!.id));
		expect(after).toMatchObject({ path: ".yard/docs/plan.ydoc", refId: ".yard/docs/plan.ydoc" });
		await ada.post(`/v1/projects/${wsId}/files/move`, { moves: [{ from: ".yard/docs/plan.ydoc", to: ".yard/docs/brief.ydoc" }] });
	});
});

describe("the inspector", () => {
	test("versions: a doc's commits on its main file, and its snapshots, newest first", async () => {
		features = ["objects@1", "trash@1", "files-versions@1"];
		calls.length = 0;
		const v = (await (await ada.get(`/v1/projects/${wsId}/files/versions?path=.yard/docs/brief.ydoc`)).json()) as FileVersions;
		expect(v.file).toBe(".yard/docs/brief.ydoc/index.md");
		expect(calls.find((c) => c.method === "git.log")?.params).toMatchObject({ path: ".yard/docs/brief.ydoc/index.md" });
		expect(v.versions.map((x) => x.source)).toEqual(["snapshot", "git"]);
		expect(v.versions[1]).toMatchObject({ id: "a".repeat(40), run: "run_abc12345" });
	});
	test("a runner without files-versions@1 is told to update", async () => {
		features = ["objects@1", "trash@1"];
		const res = await ada.get(`/v1/projects/${wsId}/files/versions?path=shed/plan.md`);
		expect(res.status).toBe(409);
	});
	test("one version's text, from a commit or a snapshot of its own bundle only", async () => {
		const git = (await (await ada.get(`/v1/projects/${wsId}/files/versions/content?path=.yard/docs/brief.ydoc&version=${"a".repeat(40)}`)).json()) as FileVersionContent;
		expect(git.text).toContain("as it was");
		const snap = (await (await ada.get(`/v1/projects/${wsId}/files/versions/content?path=.yard/docs/brief.ydoc&version=.yard/docs/brief.ydoc/.meta/history/2026-12-29T12-00-00.md`)).json()) as FileVersionContent;
		expect(snap.text).toContain("snapshot");
		expect((await ada.get(`/v1/projects/${wsId}/files/versions/content?path=.yard/docs/brief.ydoc&version=shed/plan.md`)).status).toBe(404);
		expect((await ada.get(`/v1/projects/${wsId}/files/versions/content?path=.yard/docs/brief.ydoc&version=.yard/docs/brief.ydoc/.meta/history/../../../x`)).status).toBe(404);
	});
	test("restoring a version writes the doc's main file", async () => {
		calls.length = 0;
		const r = (await (await ada.post(`/v1/projects/${wsId}/files/versions/restore`, { path: ".yard/docs/brief.ydoc", version: "a".repeat(40) })).json()) as { ok: true; file: string };
		expect(r.file).toBe(".yard/docs/brief.ydoc/index.md");
		expect(calls.find((c) => c.method === "fs.write")?.params).toMatchObject({ path: ".yard/docs/brief.ydoc/index.md", content: "# Brief, as it was\n" });
	});
	test("a file's object: made once, a bundle's own object, refused out of the project", async () => {
		const first = (await (await ada.post(`/v1/projects/${wsId}/files/object`, { path: "shed/plan.md" })).json()) as { id: string; kind: string };
		expect(first.kind).toBe("file");
		const again = (await (await ada.post(`/v1/projects/${wsId}/files/object`, { path: "shed/plan.md" })).json()) as { id: string };
		expect(again.id).toBe(first.id);
		const [bundle] = await t.deps.db.select({ id: object.id }).from(object).where(eq(object.path, ".yard/docs/brief.ydoc"));
		if (bundle) expect(((await (await ada.post(`/v1/projects/${wsId}/files/object`, { path: ".yard/docs/brief.ydoc" })).json()) as { id: string }).id).toBe(bundle.id);
		expect((await ada.post(`/v1/projects/${wsId}/files/object`, { path: "../etc/passwd" })).status).toBe(400);
		// Comments hang on it like on any object.
		expect((await ada.post(`/v1/objects/${first.id}/comments`, { body: "Is this still the plan?" })).status).toBe(200);
	});
	test("attach files to an item, then Undo: only the new links, only this project's item", async () => {
		const [it] = await t.deps.db.insert(item).values({ orgId, projectId: wsId, number: 7001, title: "Attach here" }).returning({ id: item.id });
		const res = await ada.post(`/v1/projects/${wsId}/files/attach`, { item: it!.id, paths: ["shed/plan.md", "shed/notes.md"] });
		expect(res.status).toBe(200);
		const made = ((await res.json()) as { links: { id: string; path: string }[] }).links;
		expect(made.map((l) => l.path)).toEqual(["shed/plan.md", "shed/notes.md"]);
		// Attached again: nothing new, so an Undo of this leaves the first.
		const again = (await (await ada.post(`/v1/projects/${wsId}/files/attach`, { item: it!.id, paths: ["shed/plan.md"] })).json()) as { links: unknown[] };
		expect(again.links).toEqual([]);
		expect((await ada.post(`/v1/projects/${wsId}/files/attach`, { item: "itm_nowhere", paths: ["shed/plan.md"] })).status).toBe(404);
		const undo = (await (await ada.post(`/v1/projects/${wsId}/files/detach`, { links: made.map((l) => l.id) })).json()) as { removed: number };
		expect(undo.removed).toBe(2);
		expect(await t.deps.db.select().from(objectLink).where(inArray(objectLink.id, made.map((l) => l.id)))).toEqual([]);
	});
	test("copies: the home runner holds a full copy", async () => {
		const c = (await (await ada.get(`/v1/projects/${wsId}/files/copies?path=shed/plan.md`)).json()) as FileCopies;
		expect(c.copies[0]).toMatchObject({ home: true, state: "full", label: "Full copy" });
	});
});

describe("fileCopy", () => {
	const m = { machineId: "m", name: "Laptop", role: "on_demand" as const, home: false, keep: false, online: true, state: null, pinned: false };
	test("in the words of the inspector", () => {
		expect(fileCopy(m).label).toBe("On demand");
		expect(fileCopy({ ...m, pinned: true }).state).toBe("pinned");
		expect(fileCopy({ ...m, role: "primary", keep: true, online: false }).label).toBe("Offline · catches up");
		expect(fileCopy({ ...m, role: "primary", keep: true, state: "catching_up" }).state).toBe("catching_up");
	});
});

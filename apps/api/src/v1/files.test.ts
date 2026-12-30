/**
 * The Files page's routes (plan A6, A12): one folder with or without its hidden entries, the trash (a bundle put back
 * is live again in the object registry), and the history (diff of a commit, revert or restore as the caller).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FolderListing, HistoryDiff, ProjectHistory, TrashList, TrashRestoreResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { object } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let ada: TestUser;
let wsId: string;
let orgId: string;
let features: string[] = ["objects@1", "trash@1"];
const calls: { method: string; params: Record<string, unknown> }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	ada = await t.signUp("ada@northport.dev", "Ada Shed");
	orgId = await t.createOrg(ada, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, ada, { slug: "shed", name: "Shed", runnerId });
	fakeRunner(t, runnerId, (method, params: Record<string, unknown>) => {
		calls.push({ method, params });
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

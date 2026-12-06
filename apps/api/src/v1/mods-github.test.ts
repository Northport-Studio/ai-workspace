/**
 * Mods on GitHub (plan 04): installing 2 of 4 mods from a repo writes `.yard/mods.lock`, a dependency in the same
 * repo comes along, an update arrives as a draft, and publishing commits, tags `<id>-v<version>` and makes a release.
 * GitHub is a local fake; the workspace's computer is faked through `links.call`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { InstalledFromRepo, ModDetail, ModLockDto, ModPublished, ModPublishPlan, ModRepoDto, ModRepoSearch } from "@yard/shared/contract";
import { parseLock } from "@yard/shared/mod";
import type { z } from "@hono/zod-openapi";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const manifest = (id: string, version: string, extra: Record<string, unknown> = {}) => `${JSON.stringify({ id, name: id[0]!.toUpperCase() + id.slice(1), version, entities: { [`${id}.item`]: ["Title"] }, ...extra })}\n`;

/** The fake repo northport/mods: four mods, `boards` needing `cards`. */
let repoFiles: Record<string, string> = {
	"README.md": "# Northport mods\n",
	"mods/cards/mod.json": manifest("cards", "1.0.0"),
	"mods/boards/mod.json": manifest("boards", "1.0.0", { needs: ["mod: cards >=1.0.0"] }),
	"mods/boards/README.md": "Boards\n",
	"mods/notes/mod.json": manifest("notes", "1.0.0"),
	"mods/timers/mod.json": manifest("timers", "1.0.0"),
};
let headSha = "a".repeat(40);
const calls: { call: string; body: unknown }[] = [];
const blobId = (path: string) => Buffer.from(`${headSha}:${path}`).toString("hex");

const github = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const body = req.method === "GET" ? null : await req.json().catch(() => null);
		calls.push({ call: `${req.method} ${url.pathname}`, body });
		const p = url.pathname;
		if (p === "/repos/northport/mods") return Response.json({ default_branch: "main", topics: [] });
		if (p === "/repos/northport/mods/commits/main") return Response.json({ sha: headSha });
		if (p === `/repos/northport/mods/git/trees/${headSha}`) return Response.json({ truncated: false, tree: Object.entries(repoFiles).map(([path, text]) => ({ path, type: "blob", sha: blobId(path), size: text.length })) });
		const blob = p.match(/^\/repos\/northport\/mods\/git\/blobs\/(\w+)$/);
		if (blob) {
			const [, path] = Buffer.from(blob[1]!, "hex").toString().split(/:(.+)/);
			return Response.json({ encoding: "base64", content: Buffer.from(repoFiles[path!] ?? "").toString("base64") });
		}
		if (p === "/repos/northport/mods/git/ref/heads/main") return Response.json({ object: { sha: headSha } });
		if (p === `/repos/northport/mods/git/commits/${headSha}`) return Response.json({ tree: { sha: "t".repeat(40) } });
		if (p === "/repos/northport/mods/git/trees" && req.method === "POST") return Response.json({ sha: "n".repeat(40) }, { status: 201 });
		if (p === "/repos/northport/mods/git/commits" && req.method === "POST") return Response.json({ sha: "c".repeat(40) }, { status: 201 });
		if (p === "/repos/northport/mods/git/refs/heads/main" && req.method === "PATCH") return Response.json({});
		if (p === "/repos/northport/mods/git/refs" && req.method === "POST") return Response.json({}, { status: 201 });
		if (p === "/repos/northport/mods/releases" && req.method === "POST") return Response.json({ html_url: `https://github.com/northport/mods/releases/tag/${(body as { tag_name: string }).tag_name}` }, { status: 201 });
		if (p === "/repos/northport/mods/topics") return Response.json({ names: (body as { names: string[] }).names });
		if (p === "/search/repositories") return Response.json({ items: [{ full_name: "someone/else", description: "x", stargazers_count: 9, updated_at: null, owner: { login: "someone" } }] });
		return Response.json({ message: "Not Found" }, { status: 404 });
	},
});

describe("mods on GitHub", () => {
	let t: TestApp;
	let alex: TestUser;
	let base: string;
	let ids: { orgId: string; workspaceId: string };
	const disk = new Map<string, string>();
	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};

	beforeAll(async () => {
		t = await createTestApp({ GITHUB_API_URL: `http://127.0.0.1:${github.port}` });
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.58.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		base = `/v1/workspaces/${ws!.id}`;
		ids = { orgId, workspaceId: ws!.id };
		t.deps.links.isOnline = () => true;
		t.deps.links.call = (async (_runner: string, method: string, params: { path: string; content?: string }) => {
			if (method === "fs.read") {
				if (!disk.has(params.path)) throw new Error("ENOENT");
				return { content: disk.get(params.path), encoding: "utf8", size: 0, truncated: false };
			}
			if (method === "fs.write") {
				disk.set(params.path, params.content!);
				return { size: params.content!.length };
			}
			throw new Error(`unexpected ${method}`);
		}) as unknown as typeof t.deps.links.call;
		t.deps.repos.installationWriteToken = async () => "ghs_fake_install_token";
		// A line someone wrote by hand stays.
		disk.set(".yard/mods.lock", "handmade other/repo . 0.1.0 deadbeef\n");
	});
	afterAll(() => {
		t.close();
		github.stop(true);
	});

	test("a repo of four mods shows each, with what it needs", async () => {
		const repo = await json<ModRepoDto>(alex.post(`${base}/mod-repos/inspect`, { repo: "northport/mods" }));
		expect(repo.sha).toBe(headSha);
		expect(repo.mods.map((m) => m.id).sort()).toEqual(["boards", "cards", "notes", "timers"]);
		const boards = repo.mods.find((m) => m.id === "boards")!;
		expect(boards).toMatchObject({ path: "mods/boards", missing: ["mod: cards >=1.0.0"], problems: [], runs: true, installed: null });
		expect(boards.adds.entities).toEqual(["boards.item"]);
	});

	test("installing 2 of 4 writes .yard/mods.lock, and a dependency in the repo comes along", async () => {
		const done = await json<InstalledFromRepo>(alex.post(`${base}/mod-repos/install`, { repo: "northport/mods", mods: ["mods/boards", "mods/notes"], for: "workspace" }));
		expect(done.installed.sort()).toEqual(["boards", "cards", "notes"]);
		expect(done.lock.written).toBe(true);
		const lock = parseLock(disk.get(".yard/mods.lock")!);
		expect(lock.map((e) => e.name)).toEqual(["boards", "cards", "handmade", "notes"]);
		expect(lock.find((e) => e.name === "boards")).toEqual({ name: "boards", repo: "northport/mods", path: "mods/boards", version: "1.0.0", sha: headSha });
		const detail = await json<z.infer<typeof ModDetail>>(alex.get(`${base}/mods/boards`));
		expect(detail.on).toBe(true);
		expect((await alex.post(`${base}/mod-repos/install`, { repo: "northport/mods", mods: ["mods/notes"], for: "workspace" })).status).toBe(409);
	});

	test("an update from the repo arrives as a draft; approving it moves the lock", async () => {
		repoFiles = { ...repoFiles, "mods/notes/mod.json": manifest("notes", "1.1.0", { description: "Notes, now with more" }) };
		headSha = "b".repeat(40);
		const up = await json<{ draft: { id: string; summary: string } | null }>(alex.post(`${base}/mods/notes/update`, {}));
		expect(up.draft!.summary).toContain("northport/mods 1.0.0 → 1.1.0");
		// Nothing changed yet.
		expect(parseLock(disk.get(".yard/mods.lock")!).find((e) => e.name === "notes")!.version).toBe("1.0.0");
		await json(alex.post(`${base}/mods/notes/drafts/${up.draft!.id}/decision`, { decision: "approve" }));
		expect(parseLock(disk.get(".yard/mods.lock")!).find((e) => e.name === "notes")).toMatchObject({ version: "1.1.0", sha: headSha });
		// Again: nothing new.
		expect((await json<{ draft: unknown }>(alex.post(`${base}/mods/notes/update`, {}))).draft).toBeNull();
	});

	test("publishing commits the folder, tags <id>-v<version> and makes a release", async () => {
		const draft = await json<{ id: string }>(alex.post(`${base}/mods/notes/drafts`, { summary: "Add a view", files: { "README.md": "# Notes\n\n![Notes](shot.png)\n" } }));
		await json(alex.post(`${base}/mods/notes/drafts/${draft.id}/decision`, { decision: "approve" }));
		const plan = await json<ModPublishPlan>(alex.post(`${base}/mods/notes/publish/plan`, { repo: "northport/mods" }));
		expect(plan).toMatchObject({ version: "1.1.1", bump: "patch", tag: "notes-v1.1.1", problems: [] });
		calls.length = 0;
		const published = await json<ModPublished>(alex.post(`${base}/mods/notes/publish`, { repo: "northport/mods" }));
		expect(published).toEqual({ tag: "notes-v1.1.1", sha: "c".repeat(40), release: "https://github.com/northport/mods/releases/tag/notes-v1.1.1" });
		const tree = calls.find((c) => c.call === "POST /repos/northport/mods/git/trees")!.body as { tree: { path: string; content?: string }[] };
		expect(tree.tree.map((e) => e.path).sort()).toEqual(["mods/notes/README.md", "mods/notes/mod.json"]);
		expect(JSON.parse(tree.tree.find((e) => e.path === "mods/notes/mod.json")!.content!).version).toBe("1.1.1");
		expect(calls.find((c) => c.call === "POST /repos/northport/mods/git/refs")!.body).toEqual({ ref: "refs/tags/notes-v1.1.1", sha: "c".repeat(40) });
		expect(calls.find((c) => c.call === "POST /repos/northport/mods/releases")!.body).toMatchObject({ tag_name: "notes-v1.1.1", name: "Notes 1.1.1" });
		expect(calls.find((c) => c.call === "PUT /repos/northport/mods/topics")!.body).toEqual({ names: ["yard-mod"] });
		// Published again without a change: the version must move.
		expect((await json<ModPublishPlan>(alex.post(`${base}/mods/notes/publish/plan`, { repo: "northport/mods", version: "1.1.1" }))).problems[0]!.message).toContain("not newer");
	});

	test("a key in a file stops a publish", async () => {
		const draft = await json<{ id: string }>(alex.post(`${base}/mods/cards/drafts`, { summary: "oops", files: { "notes.md": "token: ghp_abcdefghijklmnopqrstuvwxyz0123456789\n" } }));
		await json(alex.post(`${base}/mods/cards/drafts/${draft.id}/decision`, { decision: "approve" }));
		const res = await alex.post(`${base}/mods/cards/publish`, { repo: "northport/mods" });
		expect(res.status).toBe(400);
		expect(await res.text()).toContain("a GitHub token");
	});

	test("search finds repos with the yard-mod topic; remove takes a mod out of the lock", async () => {
		const found = await json<ModRepoSearch>(alex.get(`${base}/mod-repos/search?q=board`));
		expect(found.repos[0]).toMatchObject({ repo: "someone/else", stars: 9, org: false });
		expect(calls.some((c) => c.call === "GET /search/repositories")).toBe(true);
		const lock = await json<ModLockDto>(alex.delete(`${base}/mods/boards`));
		expect(lock.entries.map((e) => e.name)).toEqual(["cards", "handmade", "notes"]);
		expect(parseLock(disk.get(".yard/mods.lock")!).map((e) => e.name)).toEqual(["cards", "handmade", "notes"]);
		expect((await alex.get(`${base}/mods/boards`)).status).toBe(404);
	});

	test("yard mod add/update/check/publish/remove from a box", async () => {
		const { modBoxOp } = await import("../lib/mods/box-ops.ts");
		const caller = { ...ids, role: "editor" as const, userId: alex.id, container: null };
		const added = (await modBoxOp(t.deps, caller, { op: "mods.add", repo: "northport/mods", mods: ["mods/timers"], for: "me" })) as z.infer<typeof InstalledFromRepo>;
		expect(added.installed).toEqual(["timers"]);
		expect(parseLock(disk.get(".yard/mods.lock")!).map((e) => e.name)).toContain("timers");
		expect(((await modBoxOp(t.deps, caller, { op: "mods.update", mod: "timers" })) as { draft: unknown }).draft).toBeNull();
		const checked = (await modBoxOp(t.deps, caller, { op: "mods.check", mod: "timers", files: { "mod.json": manifest("timers", "1.0.1"), "x.md": "token: ghp_abcdefghijklmnopqrstuvwxyz0123456789\n" } })) as { problems: { message: string }[] };
		expect(checked.problems.map((p) => p.message).join()).toContain("a GitHub token");
		// Without --yes: the plan, nothing sent.
		calls.length = 0;
		const planned = (await modBoxOp(t.deps, caller, { op: "mods.publish", mod: "timers", yes: false })) as { plan: z.infer<typeof ModPublishPlan>; repo: string };
		expect(planned).toMatchObject({ repo: "northport/mods", plan: { tag: "timers-v1.0.1", problems: [] } });
		expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
		const removed = (await modBoxOp(t.deps, caller, { op: "mods.remove", mod: "timers" })) as { lock: z.infer<typeof ModLockDto> };
		expect(removed.lock.entries.map((e) => e.name)).not.toContain("timers");
		// A reader installs nothing.
		await expect(modBoxOp(t.deps, { ...caller, role: "viewer" }, { op: "mods.add", repo: "northport/mods", mods: ["mods/timers"], for: "workspace" })).rejects.toMatchObject({ status: 403 });
	});
});

/**
 * Switching a direct checkout to a worktree: the runner moves the commits to `ctr/<slug>`, the project's row becomes
 * a worktree on that branch, and the clone is no longer held. A dirty checkout is refused; a worktree is never
 * switched back to direct.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let ctrId: string;
let siteId: string;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const switches: Record<string, unknown>[] = [];
let dirty = false;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.57.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [site] = await db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main" }).returning();
	siteId = site!.id;
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	await db.insert(workspaceRepo).values([
		{ workspaceId: wsId, repoId: site!.id, status: "ready" as const, head: "1111111", directContainerId: ctrId },
		{ workspaceId: wsId, repoId: game!.id, status: "ready" as const, head: "1111111" },
	]);
	await db.insert(containerRepo).values([
		{ containerId: ctrId, repoId: site!.id, mode: "direct", directBranch: "workspace", branch: "main", base: "origin/main" },
		{ containerId: ctrId, repoId: game!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main" },
	]);
	links.isOnline = () => true;
	links.version = () => "0.57.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		if (method === "container.switchToWorktree") {
			if (dirty) throw new RunnerCallError("checkout_dirty", "Commit or discard the changes in repos/site first: they would stay behind in the repository's own checkout.");
			switches.push(params);
			return { branch: params.branch, warning: null };
		}
		return { repos: [], worktrees: [] };
	}) as never;
	const docs = new Map<string, Y.Doc>();
	const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
	t.deps.rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;
	t.deps.rooms.edit = (async (id: string, _r: string, edit: (doc: Y.Doc) => unknown) => edit(docOf(id))) as never;
	t.deps.rooms.drop = () => {};
}, 60_000);
afterAll(() => t.close());

const switchRepo = (slug: string) => alex.post(`/v1/containers/${ctrId}/repos/${slug}/switch-to-worktree`);
const siteLink = async () => (await t.deps.db.select().from(containerRepo).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId))))[0]!;
const holder = async () => (await t.deps.db.select({ id: workspaceRepo.directContainerId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, wsId), eq(workspaceRepo.repoId, siteId))))[0]!.id;

describe("Switch to a worktree", () => {
	test("a dirty checkout is refused with checkout_dirty, and nothing changes", async () => {
		dirty = true;
		const res = await switchRepo("site");
		dirty = false;
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("checkout_dirty");
		expect((await siteLink()).mode).toBe("direct");
		expect(await holder()).toBe(ctrId);
	});

	test("the direct checkout becomes a worktree on the project branch and the clone is let go", async () => {
		const res = await switchRepo("site");
		expect(res.status).toBe(200);
		expect(switches).toEqual([{ workspaceId: wsId, slug: "checkout", repo: "site", branch: "checkout", base: "origin/main" }]);
		expect(await siteLink()).toMatchObject({ mode: "worktree", directBranch: null, branch: "checkout", dir: "" });
		expect(await holder()).toBeNull();
	});

	test("a worktree is not switched (back) to direct: not_direct", async () => {
		const res = await switchRepo("game");
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("not_direct");
		expect(((await switchRepo("site")).status)).toBe(409);
	});
});

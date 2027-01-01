import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

/**
 * Checkouts an agent made with `git worktree add` in a project's directory, which Yard cannot adopt as the project's
 * own (that repository is checked out there already, or the checkout is deeper), are kept on the project as unmanaged
 * when it is measured, so the work in them is listed rather than unseen.
 */
let t: TestApp;
let alex: TestUser;
let wsId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	wsId = await t.addWorkspace(await t.createOrg(alex, "Northport"), alex);
}, 60_000);
afterAll(() => t.close());

test("a measure keeps stray checkouts as unmanaged, and drops them once they are gone", async () => {
	const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
	await t.deps.db.update(workspace).set({ runnerId: await t.addRunner(ws!.orgId) }).where(eq(workspace.id, wsId));
	const [r] = await t.deps.db.insert(repo).values({ orgId: ws!.orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git", defaultBranch: "main" } as never).returning();
	await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: r!.id } as never);
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "load-fix", title: "Load fix", instructions: "x", status: "ready", startedBy: alex.id }).returning();
	await t.deps.db.insert(containerRepo).values({ containerId: ctr!.id, repoId: r!.id, mode: "worktree", branch: "load-fix", base: "origin/main" });

	let found = [
		{ repo: "atlas", dir: "atlas", branch: "load-fix" },
		{ repo: "atlas", dir: "wt-load-fix", branch: "stray-fix" },
		{ repo: "atlas", dir: ".yard/scratch/wt", branch: null },
	];
	const links = t.deps.links as unknown as { isOnline: (id: string) => boolean; call: (...args: unknown[]) => Promise<unknown> };
	const { isOnline, call } = links;
	links.isOnline = () => true;
	links.call = async (_runner, method) => {
		if (method === "container.worktrees") return { worktrees: found };
		if (method === "container.status") return { repos: [] };
		// The project's canvas document, empty: its spec is not what this measures.
		if (method === "doc.load") return { state: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString("base64") };
		return call.call(links, _runner, method);
	};
	try {
		const measured = await t.deps.containers.refresh(ctr!);
		expect(measured.unmanagedWorktrees).toEqual([
			{ repo: "atlas", path: ".yard/scratch/wt", branch: null },
			{ repo: "atlas", path: "wt-load-fix", branch: "stray-fix" },
		]);
		expect((await t.deps.containers.toDto(measured)).unmanagedWorktrees).toHaveLength(2);
		// The project's own checkout stays its worktree: nothing else was added.
		expect(await t.deps.db.select().from(containerRepo).where(eq(containerRepo.containerId, ctr!.id))).toHaveLength(1);

		found = [{ repo: "atlas", dir: "atlas", branch: "load-fix" }];
		expect((await t.deps.containers.refresh(measured)).unmanagedWorktrees).toEqual([]);
	} finally {
		Object.assign(links, { isOnline, call });
	}
});

test("a measure stores how many files the diff touches, over every worktree (wave 19)", async () => {
	const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
	const [a] = await t.deps.db.insert(repo).values({ orgId: ws!.orgId, slug: "docks", fullName: "northport/docks", cloneUrl: "https://github.com/northport/docks.git", defaultBranch: "main" } as never).returning();
	const [b] = await t.deps.db.insert(repo).values({ orgId: ws!.orgId, slug: "piers", fullName: "northport/piers", cloneUrl: "https://github.com/northport/piers.git", defaultBranch: "main" } as never).returning();
	await t.deps.db.insert(workspaceRepo).values([{ workspaceId: wsId, repoId: a!.id }, { workspaceId: wsId, repoId: b!.id }] as never);
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "berths", title: "Berths", instructions: "x", status: "ready", startedBy: alex.id }).returning();
	await t.deps.db.insert(containerRepo).values([
		{ containerId: ctr!.id, repoId: a!.id, mode: "worktree", branch: "berths", base: "origin/main" },
		{ containerId: ctr!.id, repoId: b!.id, mode: "worktree", branch: "berths", base: "origin/main" },
	]);
	const stat = (slug: string, additions: number, deletions: number, files: number) => ({ slug, branch: "berths", additions, deletions, files, dirty: 0, commits: 1, pushed: false, unpushed: 1, aheadBase: 1, behindBase: 0, upstreamBehind: 0, operation: null, head: "h", conflicted: [] });
	const links = t.deps.links as unknown as { isOnline: (id: string) => boolean; call: (...args: unknown[]) => Promise<unknown> };
	const { isOnline, call } = links;
	links.isOnline = () => true;
	links.call = async (_runner, method) => {
		if (method === "container.worktrees") return { worktrees: [{ repo: "docks", dir: "docks", branch: "berths" }, { repo: "piers", dir: "piers", branch: "berths" }] };
		if (method === "container.status") return { repos: [stat("docks", 40, 2, 3), stat("piers", 8, 1, 2)] };
		if (method === "doc.load") return { state: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString("base64") };
		return call.call(links, _runner, method);
	};
	try {
		const measured = await t.deps.containers.refresh(ctr!);
		expect(measured).toMatchObject({ additions: 48, deletions: 3, filesChanged: 5 });
		const stats = (await t.deps.db.select().from(containerRepo).where(eq(containerRepo.containerId, ctr!.id))).map((r) => r.stats?.files).sort();
		expect(stats).toEqual([2, 3]);
	} finally {
		Object.assign(links, { isOnline, call });
	}
});

test("an unmanaged checkout can be removed, and only one Yard listed", async () => {
	const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
	const [r] = await t.deps.db.insert(repo).values({ orgId: ws!.orgId, slug: "beacon", fullName: "northport/beacon", cloneUrl: "https://github.com/northport/beacon.git", defaultBranch: "main" } as never).returning();
	await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: r!.id } as never);
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "beacon-fix", title: "Beacon fix", instructions: "x", status: "ready", startedBy: alex.id, unmanagedWorktrees: [{ repo: "beacon", path: "wt-beacon", branch: "side-fix" }] } as never).returning();
	await t.deps.db.insert(containerRepo).values({ containerId: ctr!.id, repoId: r!.id, mode: "worktree", branch: "beacon-fix", base: "origin/main" });

	let found = [
		{ repo: "beacon", dir: "beacon", branch: "beacon-fix" },
		{ repo: "beacon", dir: "wt-beacon", branch: "side-fix" },
	];
	const asked: Record<string, unknown>[] = [];
	const links = t.deps.links as unknown as { isOnline: (id: string) => boolean; call: (...args: unknown[]) => Promise<unknown> };
	const { isOnline, call } = links;
	links.isOnline = () => true;
	links.call = async (_runner, method, params) => {
		if (method === "container.removeWorktree") {
			const p = params as Record<string, unknown>;
			asked.push(p);

			found = found.filter((f) => f.dir !== p.path);
			return { removed: true, branch: "side-fix", ahead: 2, dirty: true };
		}
		if (method === "container.worktrees") return { worktrees: found };
		if (method === "container.status") return { repos: [] };
		if (method === "doc.load") return { state: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString("base64") };
		return call.call(links, _runner, method, params);
	};
	try {
		const base = `/v1/containers/${ctr!.id}/unmanaged-worktrees`;
		// A path the project does not list is refused before the runner is asked.
		expect((await alex.post(`${base}/remove`, { path: "beacon" })).status).toBe(404);
		expect(asked).toHaveLength(0);

		const removed = await alex.post(`${base}/remove`, { path: "wt-beacon" });
		expect(removed.status).toBe(200);
		expect(((await removed.json()) as { unmanagedWorktrees: unknown[] }).unmanagedWorktrees).toEqual([]);
		expect(asked[0]).toMatchObject({ slug: "beacon-fix", repo: "beacon", path: "wt-beacon", base: "beacon-fix", dryRun: false });
	} finally {
		Object.assign(links, { isOnline, call });
	}
});

/**
 * A project's own worktree from Files and Code: its branch renamed before it is pushed (the name checked, unique among
 * the workspace's projects, refused by the runner when git has it), and its checkout removed with the branch kept
 * (refused while it has uncommitted files, unless forced).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { container, containerRepo, repo, workspaceRepo } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let ctrId: string;
let siteId: string;
const calls: { method: string; params: Record<string, unknown> }[] = [];
let gitHas = new Set<string>();

const stats = { head: "abc1234", additions: 3, deletions: 1, commits: 2, dirty: 0, pushed: false, unpushed: 2, aheadBase: 2, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] };

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	const wsId = await t.addWorkspace(orgId, alex, { runnerId });
	const [site] = await db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main" }).returning();
	siteId = site!.id;
	await db.insert(workspaceRepo).values([
		{ workspaceId: wsId, repoId: site!.id, status: "ready" as const, head: "1111111" },
		{ workspaceId: wsId, repoId: game!.id, status: "ready" as const, head: "1111111" },
	]);
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	const [other] = await db.insert(container).values({ workspaceId: wsId, slug: "other", title: "Other", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	await db.insert(containerRepo).values([
		{ containerId: ctrId, repoId: site!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main", stats },
		{ containerId: ctrId, repoId: game!.id, mode: "readonly", branch: "main", base: "origin/main", stats },
		{ containerId: other!.id, repoId: site!.id, mode: "worktree", branch: "ctr/taken", base: "origin/main", stats },
	]);
	fakeRunner(t, runnerId, (method, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === "container.renameBranch") return gitHas.has(params.to as string) ? { renamed: false, reason: "exists" } : { renamed: true };
		if (method === "container.dropWorktrees") return { ok: true };
		return { repos: [], worktrees: [] };
	});
}, 60_000);
afterAll(() => t.close());

const site = async () => (await t.deps.db.select().from(containerRepo).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId))))[0]!;
const rename = (slug: string, branch: string) => alex.post(`/v1/containers/${ctrId}/repos/${slug}/rename-branch`, { branch });
const code = async (res: Response) => ((await res.json()) as { code: string }).code;

describe("rename a worktree's branch", () => {
	test("renames it on the runner and records the new name", async () => {
		const res = await rename("site", "feat/checkout-flow");
		expect(res.status).toBe(200);
		expect(calls.find((c) => c.method === "container.renameBranch")?.params).toMatchObject({ slug: "checkout", repo: "site", from: "ctr/checkout", to: "feat/checkout-flow" });
		expect((await site()).branch).toBe("feat/checkout-flow");
	});

	test("refuses a name git does not accept, one another project uses, and one git already has", async () => {
		const bad = await rename("site", "no spaces..here");
		expect(bad.status).toBe(400);
		expect(await code(bad)).toBe("invalid_branch");
		const taken = await rename("site", "ctr/taken");
		expect(taken.status).toBe(409);
		expect(await code(taken)).toBe("branch_exists");
		gitHas = new Set(["release"]);
		const exists = await rename("site", "release");
		expect(exists.status).toBe(409);
		expect(await code(exists)).toBe("branch_exists");
		expect((await site()).branch).toBe("feat/checkout-flow");
	});

	test("refuses a checkout that is not a worktree, and a repository the project lacks", async () => {
		expect(await code(await rename("game", "x"))).toBe("not_worktree");
		expect((await rename("nope", "x")).status).toBe(404);
	});

	test("refuses once the branch has a pull request", async () => {
		await t.deps.db.update(containerRepo).set({ prNumber: 12 }).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId)));
		expect(await code(await rename("site", "again"))).toBe("branch_pushed");
		await t.deps.db.update(containerRepo).set({ prNumber: null }).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId)));
	});
});

describe("remove a worktree", () => {
	const remove = (body: unknown) => alex.post(`/v1/containers/${ctrId}/repos/site/remove-worktree`, body);

	test("with uncommitted files it asks for force", async () => {
		await t.deps.db.update(containerRepo).set({ stats: { ...stats, dirty: 2 } }).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId)));
		const res = await remove({});
		expect(res.status).toBe(409);
		expect(await code(res)).toBe("worktree_dirty");
		expect(calls.some((c) => c.method === "container.dropWorktrees")).toBe(false);
	});

	test("forced, the checkout goes and the branch stays; it then counts as removed", async () => {
		const res = await remove({ force: true });
		expect(res.status).toBe(200);
		expect(calls.find((c) => c.method === "container.dropWorktrees")?.params).toMatchObject({ slug: "checkout", repos: [{ slug: "site", branch: "feat/checkout-flow", deleteBranch: false }] });
		expect((await site()).stats?.removed).toBe(true);
		const again = await remove({ force: true });
		expect(await code(again)).toBe("worktree_removed");
	});
});

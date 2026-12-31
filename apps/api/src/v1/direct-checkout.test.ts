/**
 * A project's direct checkout on the workspace branch: the project's Push leaves it alone, and the generic git push
 * refuses it with `use_push_to_main`. A worktree of the same project is pushed as usual.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { container, containerRepo, repo, workspaceRepo } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let ctrId: string;
const pushes: { branch?: string; repo: string }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db, githubUsers } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	const [site] = await db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main" }).returning();
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	await db.insert(workspaceRepo).values([
		{ workspaceId: wsId, repoId: site!.id, status: "ready" as const, head: "1111111", directContainerId: ctrId },
		{ workspaceId: wsId, repoId: game!.id, status: "ready" as const, head: "1111111" },
	]);
	const stats = { head: "abc1234", additions: 3, deletions: 1, commits: 2, dirty: 0, pushed: true, unpushed: 2, aheadBase: 2, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] };
	await db.insert(containerRepo).values([
		{ containerId: ctrId, repoId: site!.id, mode: "direct", directBranch: "workspace", branch: "main", base: "origin/main", stats },
		{ containerId: ctrId, repoId: game!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main", stats },
	]);
	fakeRunner(t, runnerId, (method, params: Record<string, unknown> & { root?: { repo: string }; branch?: string }) => {
		if (method === "git.push") {
			pushes.push({ repo: params.root!.repo, branch: params.branch });
			return { branch: params.branch ?? "ctr/checkout" };
		}
		return { repos: [], worktrees: [] };
	});
	githubUsers.actor = (async () => ({ token: "gho_person", author: { name: "Alex Kim", email: "alex@northport.dev" } })) as never;
}, 60_000);
afterAll(() => t.close());

describe("a direct checkout on the workspace branch", () => {
	test("the project's Push leaves it alone, and the generic push refuses it", async () => {
		expect((await alex.post(`/v1/containers/${ctrId}/push`)).status).toBe(200);
		expect(pushes.map((p) => p.repo)).toEqual(["game"]);
		pushes.length = 0;
		const res = await alex.post(`/v1/workspaces/${wsId}/git/push?scope=worktree&container=checkout&repo=site`);
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("use_push_to_main");
		expect(pushes).toEqual([]);
	});
});

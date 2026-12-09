/**
 * A project's direct checkout on the workspace branch.
 *
 * Push to main: pushed only by a person's button. With "Merging to main" in the workspace's Ask before it needs
 * `confirm`; an API key cannot push it; the generic pushes leave it alone; a push the remote refuses comes back as
 * `push_refused`.
 *
 * Switching to a worktree: the runner moves the commits to `ctr/<slug>`, the project's row becomes a worktree on that
 * branch, and the clone is no longer held. A dirty checkout is refused; a worktree is never switched back to direct.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { container, containerRepo, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let ctrId: string;
let siteId: string;
const pushes: { branch?: string; repo: string }[] = [];
const switches: Record<string, unknown>[] = [];
let refuse = false;
let dirty = false;

beforeAll(async () => {
	t = await createTestApp();
	const { db, githubUsers } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId, askBefore: [{ kind: "merge", label: "Merging to main" }] });
	const [site] = await db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main" }).returning();
	siteId = site!.id;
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
			if (refuse) throw new RunnerCallError("git_failed", "git push failed: remote: error: GH006: Protected branch update failed for refs/heads/main.  ! [remote rejected] abc1234 -> main (protected branch hook declined)");
			pushes.push({ repo: params.root!.repo, branch: params.branch });
			return { branch: params.branch ?? "ctr/checkout" };
		}
		if (method === "container.switchToWorktree") {
			if (dirty) throw new RunnerCallError("checkout_dirty", "Commit or discard the changes in repos/site first: they would stay behind in the repository's own checkout.");
			switches.push(params);
			return { branch: params.branch, warning: null };
		}
		return { repos: [], worktrees: [] };
	});
	githubUsers.actor = (async () => ({ token: "gho_person", author: { name: "Alex Kim", email: "alex@northport.dev" } })) as never;
}, 60_000);
afterAll(() => t.close());

const pushToMain = (body: unknown) => alex.post(`/v1/containers/${ctrId}/repos/site/push-direct`, body);
const switchRepo = (slug: string) => alex.post(`/v1/containers/${ctrId}/repos/${slug}/switch-to-worktree`);
const siteLink = async () => (await t.deps.db.select().from(containerRepo).where(and(eq(containerRepo.containerId, ctrId), eq(containerRepo.repoId, siteId))))[0]!;
const holder = async () => (await t.deps.db.select({ id: workspaceRepo.directContainerId }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, wsId), eq(workspaceRepo.repoId, siteId))))[0]!.id;

describe("Push to main", () => {
	test("the project's Push leaves the direct checkout on the workspace branch alone", async () => {
		expect((await alex.post(`/v1/containers/${ctrId}/push`)).status).toBe(200);
		expect(pushes.map((p) => p.repo)).toEqual(["game"]);
		pushes.length = 0;
		const res = await alex.post(`/v1/workspaces/${wsId}/git/push?scope=worktree&container=checkout&repo=site`);
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("use_push_to_main");
		expect(pushes).toEqual([]);
	});

	test("with Merging to main in Ask before, it asks first (409 ask_before), then pushes the workspace branch on confirm", async () => {
		const asked = await pushToMain({});
		expect(asked.status).toBe(409);
		expect(((await asked.json()) as { code: string }).code).toBe("ask_before");
		expect(pushes).toEqual([]);
		expect((await pushToMain({ confirm: true })).status).toBe(200);
		expect(pushes).toEqual([{ repo: "site", branch: "main" }]);
		pushes.length = 0;
	});

	test("without that rule, it pushes at once; a worktree is not pushed here", async () => {
		await t.deps.db.update(workspace).set({ askBefore: [] }).where(eq(workspace.id, wsId));
		expect((await pushToMain({})).status).toBe(200);
		expect(pushes).toEqual([{ repo: "site", branch: "main" }]);
		pushes.length = 0;
		const res = await alex.post(`/v1/containers/${ctrId}/repos/game/push-direct`, {});
		expect(((await res.json()) as { code: string }).code).toBe("not_direct");
	});

	test("a push the remote refuses is push_refused", async () => {
		refuse = true;
		const res = await pushToMain({ confirm: true });
		refuse = false;
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("push_refused");
	});

	test("an API key cannot press it", async () => {
		pushes.length = 0;
		const made = (await (await alex.post("/v1/me/api-keys", { name: "cli", scopes: ["read", "write"] })).json()) as { secret: string };
		const res = await t.request(`/v1/containers/${ctrId}/repos/site/push-direct`, { method: "POST", json: { confirm: true }, origin: null, headers: { authorization: `Bearer ${made.secret}` } });
		expect(res.status).toBe(403);
		expect(((await res.json()) as { code: string }).code).toBe("people_only");
		expect(pushes).toEqual([]);
	});
});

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
		expect((await switchRepo("site")).status).toBe(409);
	});
});

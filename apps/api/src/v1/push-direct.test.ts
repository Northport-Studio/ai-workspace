/**
 * Push to main: a project's direct checkout on the workspace branch is pushed only by a person's button. With
 * "Merging to main" in the workspace's Ask before it needs `confirm`; an API key cannot push it; the generic pushes
 * leave it alone; a push the remote refuses comes back as `push_refused`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let ctrId: string;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const pushes: { branch?: string; repo: string }[] = [];
let refuse = false;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, githubUsers } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id, askBefore: [{ kind: "merge", label: "Merging to main" }] }).returning();
	wsId = ws!.id;
	const [site] = await db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	const [game] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main" }).returning();
	await db.insert(workspaceRepo).values([site!, game!].map((r) => ({ workspaceId: wsId, repoId: r.id, status: "ready" as const, head: "1111111" })));
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	const stats = { head: "abc1234", additions: 3, deletions: 1, commits: 2, dirty: 0, pushed: true, unpushed: 2, aheadBase: 2, behindBase: 0, upstreamBehind: 0, operation: null, conflicted: [] };
	await db.insert(containerRepo).values([
		{ containerId: ctrId, repoId: site!.id, mode: "direct", directBranch: "workspace", branch: "main", base: "origin/main", stats },
		{ containerId: ctrId, repoId: game!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main", stats },
	]);
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { root?: { repo: string }; branch?: string }) => {
		if (method === "git.push") {
			if (refuse) throw new RunnerCallError("git_failed", "git push failed: remote: error: GH006: Protected branch update failed for refs/heads/main.  ! [remote rejected] abc1234 -> main (protected branch hook declined)");
			pushes.push({ repo: params.root!.repo, branch: params.branch });
			return { branch: params.branch ?? "ctr/checkout" };
		}
		return { repos: [], worktrees: [] };
	}) as never;
	const docs = new Map<string, Y.Doc>();
	const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
	t.deps.rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;
	t.deps.rooms.edit = (async (id: string, _r: string, edit: (doc: Y.Doc) => unknown) => edit(docOf(id))) as never;
	t.deps.rooms.drop = () => {};
	githubUsers.actor =(async () => ({ token: "gho_person", author: { name: "Alex Kim", email: "alex@northport.dev" } })) as never;
}, 60_000);
afterAll(() => t.close());

const pushToMain = (body: unknown) => alex.post(`/v1/containers/${ctrId}/repos/site/push-direct`, body);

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


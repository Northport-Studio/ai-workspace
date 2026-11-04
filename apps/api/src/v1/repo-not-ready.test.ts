/** A project cannot start on a repository that is not cloned yet; the refusal says which of the two it is, and why. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { cloneError } from "../lib/repos.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let failed: string;
let cloning: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.51.0", capabilities: { os: "linux", arch: "x64", hostname: "b", cpus: 1, memBytes: 1, docker: null, gpu: [], display: false, driver: "docker", posixMode: "numeric" } }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "game", name: "Game", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [a] = await db.insert(repo).values({ orgId, slug: "assets", fullName: "northport/assets", cloneUrl: "https://github.com/northport/assets.git" }).returning();
	const [b] = await db.insert(repo).values({ orgId, slug: "engine", fullName: "northport/engine", cloneUrl: "https://github.com/northport/engine.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: a!.id, status: "error", error: "northport/assets uses Git LFS, and git-lfs is not installed on the runner's machine." });
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: b!.id, status: "cloning" });
	failed = a!.id;
	cloning = b!.id;
	links.isOnline = () => true;
	links.call = (async () => ({})) as never;
});
afterAll(() => t.close());

describe("a project on a repository that is not ready", () => {
	test("a failed clone says it could not be cloned, with the reason", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Add a level", start: false, repos: [{ repoId: failed, mode: "worktree" }] });
		expect(res.status).toBe(409);
		const body = (await res.json()) as { code: string; error: string };
		expect(body.code).toBe("repo_not_ready");
		expect(body.error).toContain("could not be cloned");
		expect(body.error).toContain("git-lfs");
		expect(body.error).not.toContain("still being cloned");
	});

	test("a clone that runs says it is still being cloned", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Add a level", start: false, repos: [{ repoId: cloning, mode: "worktree" }] });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toContain("still being cloned");
	});

	test("git's LFS failures read as a sentence that names git-lfs", () => {
		for (const raw of ["git-lfs filter-process: git-lfs: command not found\nfatal: the remote end hung up unexpectedly", "This repository is configured for Git LFS but 'git-lfs' was not found on your path."]) {
			expect(cloneError(raw, "northport/assets")).toBe("northport/assets uses Git LFS, and git-lfs is not installed on the runner's machine. Install it (git lfs install), then fetch the repository again.");
		}
	});
});

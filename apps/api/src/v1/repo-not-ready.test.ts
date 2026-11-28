/** A project cannot start on a repository that is not cloned yet; the refusal says which of the two it is, and why. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { setupErrorText } from "../lib/containers.ts";
import { cloneError } from "../lib/repos.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let failed: string;
let cloning: string;
let ready: string;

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
	const [c] = await db.insert(repo).values({ orgId, slug: "levels", fullName: "northport/levels", cloneUrl: "https://github.com/northport/levels.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: c!.id, status: "ready" });
	ready = c!.id;
	failed = a!.id;
	cloning = b!.id;
	links.isOnline = () => true;
	// The runner's clone of northport/levels fails as git does without git-lfs.
	links.call = (async (_runner: string, method: string) => {
		if (method === "repo.ensure") throw Object.assign(new Error("git clone failed: git-lfs filter-process: git-lfs: command not found fatal: the remote end hung up unexpectedly"), { code: "git_failed" });
		return {};
	}) as never;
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

	test("a clone that fails during setup fails it with the step and a plain reason", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Add a level", start: false, repos: [{ repoId: ready, mode: "worktree" }] });
		expect(res.status).toBe(200);
		const id = ((await res.json()) as { id: string }).id;
		type Row = { status: string; agentState: string; error: string | null };
		let project: Row | null = null;
		for (let i = 0; i < 200; i++) {
			project = (await (await alex.get(`/v1/containers/${id}`)).json()) as Row;
			if (project?.agentState === "error") break;
			await Bun.sleep(20);
		}
		expect(project).toMatchObject({ status: "creating", agentState: "error" });
		expect(project!.error).toBe("Fetching the latest northport/levels: northport/levels uses Git LFS, and git-lfs is not installed on the runner's machine. Install it (git lfs install), then fetch the repository again.");
	});

	test("known causes read as sentences with what to do", () => {
		expect(setupErrorText("Starting the agent", Object.assign(new Error("x"), { code: "agent_not_connected" }))).toBe("Starting the agent: no agent CLI is installed on the runner's machine. Install Claude Code or Codex there (yard runner doctor --fix), then retry.");
		expect(setupErrorText("Creating the worktree for northport/game", Object.assign(new Error("missing"), { code: "home_missing" }))).toContain("Reset workspace files");
		// An LFS failure that is not a missing git-lfs no longer reads "Install git-lfs": git's own words are shown.
		expect(setupErrorText("Creating the worktree for northport/game", new Error("fatal: smudge filter lfs failed"))).toBe("Creating the worktree for northport/game: fatal: smudge filter lfs failed");
		expect(setupErrorText("Creating the worktree for northport/game", Object.assign(new Error("git worktree failed: git: 'lfs' is not a git command."), { code: "git_lfs_missing" }))).toContain("Install it on the runner's machine");
		expect(setupErrorText("Creating the worktree for northport/game", new Error("fatal: bad object"))).toBe("Creating the worktree for northport/game: fatal: bad object");
	});
});

/**
 * A project whose setup fails on the runner keeps what the failed git command left behind (its `detail`), quotes git's
 * own last line in the message whatever sentence Yard puts in front, and forgets the detail once a retry succeeds.
 * A project cannot start on a repository that is not cloned yet; the refusal says which of the two it is, and why.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { chat, chatMessage, repo, workspaceRepo } from "../db/schema/index.ts";
import { checkedOutBranch, gitLine, setupErrorText, storedDetail } from "../lib/containers.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { cloneError } from "../lib/repos.ts";
import { until } from "../testing/fake-runner.ts";
import { body, caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;
let failed: string;
let cloning: string;
let levels: string;
let failNext = true;
let lfsWarning: string | null = null;
/** The runner's next fetch fails as git does without git-lfs. */
let ensureFails = false;

const DETAIL = {
	step: "worktree",
	repo: "game",
	args: ["git", "-c", "credential.helper=", "worktree", "add", "-q", "--no-track", "-b", "project/x", "C:\\Users\\h\\yard\\ws\\project-x\\game", "main"],
	cwd: "C:\\Users\\h\\yard\\ws\\repos\\game",
	code: 128,
	timedOut: false,
	durationMs: 4200,
	output: "Downloading Art/hero.blend (12 MB)\nerror: external filter 'git-lfs filter-process' failed\nfatal: Art/hero.blend: smudge filter lfs failed",
	git: "C:\\Program Files\\Git\\bin\\git.exe",
	gitLfs: "git-lfs/3.8.1 (GitHub; windows amd64)",
	path: "C:\\Program Files\\Git\\bin;C:\\Windows",
	home: "C:\\Users\\h\\yard\\ws",
};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId, { capabilities: { ...caps, os: "win32", docker: null, driver: "process" } });
	wsId = await t.addWorkspace(orgId, alex, { slug: "game", name: "Game", runnerId });
	[repoId, failed, cloning, levels] = (
		await db
			.insert(repo)
			.values(["game", "assets", "engine", "levels"].map((slug) => ({ orgId, slug, fullName: `northport/${slug}`, cloneUrl: `https://github.com/northport/${slug}.git` })))
			.returning()
	).map((r) => r.id) as [string, string, string, string];
	await db.insert(workspaceRepo).values([
		{ workspaceId: wsId, repoId, status: "ready" },
		{ workspaceId: wsId, repoId: failed, status: "error", error: "northport/assets uses Git LFS, and git-lfs is not installed on the runner's machine." },
		{ workspaceId: wsId, repoId: cloning, status: "cloning" },
		{ workspaceId: wsId, repoId: levels, status: "ready" },
	]);
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string) => {
		if (method === "repo.ensure" && ensureFails) throw Object.assign(new Error("git clone failed: git-lfs filter-process: git-lfs: command not found fatal: the remote end hung up unexpectedly"), { code: "git_failed" });
		if (method === "container.create" && failNext) throw new RunnerCallError("git_lfs_other", "git worktree failed: error: external filter 'git-lfs filter-process' failed fatal: Art/hero.blend: smudge filter lfs failed", DETAIL);
		if (method === "repo.ensure") return { defaultBranch: "main", head: "abc123", warning: null };
		return method === "container.create" ? { path: "/x", ...(lfsWarning ? { warnings: [{ repo: "game", text: lfsWarning }] } : {}) } : {};
	}) as never;
});
afterAll(() => t.close());

type Row = { status: string; agentState: string; error: string | null; errorDetail?: typeof DETAIL | null };

async function waitFor(id: string, done: (row: Row) => boolean): Promise<Row> {
	let row!: Row;
	await until(async () => done((row = await body<Row>(alex.get(`/v1/containers/${id}`)))), "the project's setup");
	return row;
}

describe("a setup that fails on the runner", () => {
	let id: string;

	test("keeps git's detail and quotes git's own line in the message", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Make a level", start: false, repos: [{ repoId, mode: "worktree" }] });
		expect(res.status).toBe(200);
		id = ((await res.json()) as { id: string }).id;
		const row = await waitFor(id, (r) => r.agentState === "error");
		expect(row.error).toBe("Creating the worktree for northport/game: Git LFS could not check out the files. (git said: fatal: Art/hero.blend: smudge filter lfs failed)");
		expect(row.error).not.toContain("Install git-lfs");
		expect(row.errorDetail).toMatchObject({ step: "worktree", code: 128, durationMs: 4200, gitLfs: DETAIL.gitLfs, cwd: DETAIL.cwd });
		expect(row.errorDetail?.output).toContain("smudge filter lfs failed");
	});

	test("a retry that succeeds clears the error and its detail", async () => {
		failNext = false;
		expect((await alex.post(`/v1/containers/${id}/retry`, {})).status).toBeLessThan(300);
		const row = await waitFor(id, (r) => r.agentState !== "error" && r.error === null);
		expect(row.error).toBeNull();
		expect(row.errorDetail ?? null).toBeNull();
	});
});

describe("a setup without all of a repository's Git LFS files", () => {
	test("sets up, and says so in the project's chat with git's reason", async () => {
		failNext = false;
		lfsWarning = "Git LFS files could not be downloaded (GitHub refused the download): batch response: Authentication required";
		try {
			const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Make another level", start: false, repos: [{ repoId, mode: "worktree" }] });
			const id = ((await res.json()) as { id: string }).id;
			const row = await waitFor(id, (r) => r.status === "draft" || r.agentState === "error");
			expect(row.error).toBeNull();
			let notes: string[] = [];
			const systemNotes = () => t.deps.db.select({ text: chatMessage.text }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(and(eq(chat.containerId, id), eq(chatMessage.role, "system")));
			await until(async () => (notes = (await systemNotes()).map((m) => m.text).filter((text) => text.includes("Git LFS"))).length > 0, "the Git LFS note");
			expect(notes[0]).toContain("northport/game was set up without all of its Git LFS files");
			expect(notes[0]).toContain("Authentication required");
		} finally {
			lfsWarning = null;
		}
	});
});

describe("a project on a repository that is not ready", () => {
	const create = (id: string) => alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Add a level", start: false, repos: [{ repoId: id, mode: "worktree" }] });

	test("a failed clone says it could not be cloned, with the reason", async () => {
		const res = await create(failed);
		expect(res.status).toBe(409);
		const body = (await res.json()) as { code: string; error: string };
		expect(body.code).toBe("repo_not_ready");
		expect(body.error).toContain("could not be cloned");
		expect(body.error).toContain("git-lfs");
		expect(body.error).not.toContain("still being cloned");
	});

	test("a clone that runs says it is still being cloned", async () => {
		const res = await create(cloning);
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toContain("still being cloned");
	});

	test("a clone that fails during setup fails it with the step and a plain reason", async () => {
		ensureFails = true;
		try {
			const res = await create(levels);
			expect(res.status).toBe(200);
			const project = await waitFor(((await res.json()) as { id: string }).id, (r) => r.agentState === "error");
			expect(project).toMatchObject({ status: "creating", agentState: "error" });
			expect(project.error).toBe("Fetching the latest northport/levels: northport/levels uses Git LFS, and git-lfs is not installed on the computer. Install it (git lfs install), then fetch the repository again.");
		} finally {
			ensureFails = false;
		}
	});
});

describe("setupErrorText and the stored detail", () => {
	test("git's LFS failures read as a sentence that names git-lfs", () => {
		for (const raw of ["git-lfs filter-process: git-lfs: command not found\nfatal: the remote end hung up unexpectedly", "This repository is configured for Git LFS but 'git-lfs' was not found on your path."]) {
			expect(cloneError(raw, "northport/assets")).toBe("northport/assets uses Git LFS, and git-lfs is not installed on the computer. Install it (git lfs install), then fetch the repository again.");
		}
	});

	test("known causes read as sentences with what to do", () => {
		expect(setupErrorText("Starting the agent", Object.assign(new Error("x"), { code: "agent_not_connected" }))).toBe("Starting the agent: no agent CLI is installed on the computer. Install Claude Code or Codex there (yard runner doctor --fix), then retry.");
		expect(setupErrorText("Creating the worktree for northport/game", Object.assign(new Error("missing"), { code: "home_missing" }))).toContain("Reset workspace files");
		// An LFS failure that is not a missing git-lfs no longer reads "Install git-lfs": git's own words are shown.
		expect(setupErrorText("Creating the worktree for northport/game", new Error("fatal: smudge filter lfs failed"))).toBe("Creating the worktree for northport/game: fatal: smudge filter lfs failed");
		expect(setupErrorText("Creating the worktree for northport/game", Object.assign(new Error("git worktree failed: git: 'lfs' is not a git command."), { code: "git_lfs_missing" }))).toContain("Install it on the computer");
		expect(setupErrorText("Creating the worktree for northport/game", new Error("fatal: bad object"))).toBe("Creating the worktree for northport/game: fatal: bad object");
	});

	test("a branch checked out in another worktree is named, with what to do, from the runner's code or git's own words", () => {
		const fromRunner = new RunnerCallError("branch_checked_out", "'ui-2' is already checked out at '/ws/ui/game'", { branch: "ui-2", path: "/ws/ui/game" });
		expect(checkedOutBranch(fromRunner)).toBe("ui-2");
		expect(checkedOutBranch(new Error("git worktree failed: fatal: 'ui-2' is already checked out at '/ws/ui/game'"))).toBe("ui-2");
		expect(checkedOutBranch(new Error("git worktree failed: fatal: 'ui-2' is already used by worktree at '/ws/ui/game'"))).toBe("ui-2");
		expect(checkedOutBranch(new Error("fatal: bad object"))).toBeNull();
		const text = setupErrorText("Creating the worktree for northport/game", fromRunner);
		expect(text).toStartWith("Creating the worktree for northport/game: the branch ui-2 is already checked out in another worktree");
		expect(text).toContain("new branch");
	});

	test("git's line is quoted after any sentence, and not twice", () => {
		const err = Object.assign(new Error("git worktree failed: fatal: bad object main"), { code: "git_failed", detail: { output: "fatal: bad object main" } });
		expect(setupErrorText("Creating the worktree for northport/game", err)).toBe("Creating the worktree for northport/game: git worktree failed: fatal: bad object main");
	});

	test("a git command stopped by its time limit says so, never that git-lfs is missing", () => {
		const err = Object.assign(new Error("git worktree took longer than 30 minutes and was stopped."), { code: "git_timeout", detail: { output: "fatal: Art/hero.blend: smudge filter lfs failed", timedOut: true } });
		const text = setupErrorText("Creating the worktree for northport/game", err);
		expect(text).toStartWith("Creating the worktree for northport/game: git worktree took longer than 30 minutes and was stopped.");
		expect(text).not.toContain("Git LFS is missing");
		expect(text).not.toContain("git said");
	});

	test("each kind of Git LFS failure reads as its own sentence; only a missing git-lfs says to install it", () => {
		const step = "Creating the worktree for northport/game";
		const of = (code: string, line: string) => setupErrorText(step, Object.assign(new Error(`git worktree failed: ${line}`), { code, detail: { output: `Downloading a.blend\n${line}` } }));
		const missing = of("git_lfs_missing", "git: 'lfs' is not a git command. See 'git --help'.");
		expect(missing).toContain("git-lfs is not installed where Yard runs git on the computer");
		expect(missing).toContain("git said: git: 'lfs' is not a git command");
		const auth = of("git_lfs_auth", "batch response: Authentication required: Authorization error");
		expect(auth).toContain("GitHub refused the Git LFS download");
		expect(auth).not.toContain("Install");
		const notFound = of("git_lfs_not_found", "[abc] Object does not exist on the server: [404] Object does not exist on the server");
		expect(notFound).toContain("are not on GitHub");
		expect(notFound).not.toContain("Install");
		const other = of("git_lfs_other", "error: external filter 'git-lfs filter-process' failed");
		expect(other).toBe(`${step}: Git LFS could not check out the files. (git said: error: external filter 'git-lfs filter-process' failed)`);
	});

	test("the last fatal/error line is the one quoted", () => {
		expect(gitLine("a\nerror: one\nfatal: two\nhint: x")).toBe("fatal: two");
		expect(gitLine(undefined)).toBeNull();
	});

	test("a detail is stored in at most 8 KB, keeping git's last lines", () => {
		const long = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join("\n");
		const kept = storedDetail({ ...DETAIL, output: `${long}\nfatal: the end` })!;
		expect(JSON.stringify(kept).length).toBeLessThanOrEqual(8192);
		expect(kept.output!.endsWith("fatal: the end")).toBe(true);
	});
});

/**
 * A project whose setup fails on the runner keeps what the failed git command left behind (its `detail`), quotes git's
 * own last line in the message whatever sentence Yard puts in front, and forgets the detail once a retry succeeds.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { chat, chatMessage, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { gitLine, setupErrorText, storedDetail } from "../lib/containers.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;
let failNext = true;
let lfsWarning: string | null = null;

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
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.55.0", capabilities: { os: "win32", arch: "x64", hostname: "b", cpus: 1, memBytes: 1, docker: null, gpu: [], display: false, driver: "process", posixMode: "numeric" } }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "game", name: "Game", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [g] = await db.insert(repo).values({ orgId, slug: "game", fullName: "northport/game", cloneUrl: "https://github.com/northport/game.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: g!.id, status: "ready" });
	repoId = g!.id;
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string) => {
		if (method === "container.create" && failNext) throw new RunnerCallError("git_lfs_other", "git worktree failed: error: external filter 'git-lfs filter-process' failed fatal: Art/hero.blend: smudge filter lfs failed", DETAIL);
		if (method === "repo.ensure") return { defaultBranch: "main", head: "abc123", warning: null };
		return method === "container.create" ? { path: "/x", ...(lfsWarning ? { warnings: [{ repo: "game", text: lfsWarning }] } : {}) } : {};
	}) as never;
});
afterAll(() => t.close());

type Row = { status: string; agentState: string; error: string | null; errorDetail?: typeof DETAIL | null };

async function waitFor(id: string, done: (row: Row) => boolean): Promise<Row> {
	let row: Row | null = null;
	for (let i = 0; i < 300; i++) {
		row = (await (await alex.get(`/v1/containers/${id}`)).json()) as Row;
		if (done(row)) return row;
		await Bun.sleep(20);
	}
	return row!;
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
			for (let i = 0; i < 100 && !notes.length; i++) {
				notes = (await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(and(eq(chat.containerId, id), eq(chatMessage.role, "system")))).map((m) => m.text).filter((text) => text.includes("Git LFS"));
				if (!notes.length) await Bun.sleep(20);
			}
			expect(notes[0]).toContain("northport/game was set up without all of its Git LFS files");
			expect(notes[0]).toContain("Authentication required");
		} finally {
			lfsWarning = null;
		}
	});
});

describe("setupErrorText and the stored detail", () => {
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

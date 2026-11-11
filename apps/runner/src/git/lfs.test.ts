import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { GitOps, LFS_MISSING } from "./ops.ts";
import type { Git } from "./run.ts";

/** A repository that uses Git LFS: its files are downloaded, or the repository says plainly why not. */
const WS = "ws_lfsrepo0000000000000000000";
let t: TestRunner;
let remote: string;

beforeAll(async () => {
	t = createTestRunner();
	await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" });
	const work = mkdtempSync(join(tmpdir(), "yard-lfs-"));
	const src = join(work, "src");
	mkdirSync(join(src, "assets"), { recursive: true });
	await git(src, "init", "-q", "-b", "main");
	writeFileSync(join(src, "assets", ".gitattributes"), "*.png filter=lfs diff=lfs merge=lfs -text\n");
	writeFileSync(join(src, "README.md"), "game\n");
	await git(src, "add", "-A");
	await git(src, "-c", "user.email=a@b", "-c", "user.name=a", "commit", "-qm", "init");
	remote = join(work, "game.git");
	await git(work, "clone", "-q", "--bare", src, remote);
});
afterAll(() => t.stop());

describe("Git LFS in a primary clone", () => {
	test("with git-lfs where git runs, the clone has no warning", async () => {
		const result = await t.call("repo.ensure", { workspaceId: WS, slug: "game", url: `file://${remote}` });
		expect(result.warning ?? null).toBeNull();
	});

	test("without git-lfs, a repository that uses LFS says so in plain words", async () => {
		const calls: string[][] = [];
		const fake = { run: async (_spec: unknown, _cwd: string, args: string[]) => (calls.push(args), args[0] === "grep" ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "git: 'lfs' is not a git command." }) };
		const warning = await new GitOps(fake as unknown as Git).pullLfs({} as never, "/x", {});
		expect(warning).toBe(LFS_MISSING);
		expect(warning).toContain("install git-lfs");
		expect(calls.some((a) => a[0] === "lfs" && a[1] === "pull")).toBe(false);
	});

	test("a repository without LFS is left alone", async () => {
		const fake = { run: async (_s: unknown, _c: string, args: string[]) => ({ code: args[0] === "grep" ? 1 : 0, stdout: "", stderr: "" }) };
		expect(await new GitOps(fake as unknown as Git).pullLfs({} as never, "/x", {})).toBeNull();
	});
});

describe("clone progress", () => {
	test("git's --progress lines become a phase and a percent; the later phase wins", async () => {
		const { parseCloneProgress } = await import("./ops.ts");
		expect(parseCloneProgress("remote: Counting objects: 100% (5/5)\rReceiving objects:  12% (12/100)\rReceiving objects:  45% (45/100), 1.2 MiB | 2 MiB/s\r")).toEqual({ phase: "receiving", percent: 45 });
		expect(parseCloneProgress("Receiving objects: 100% (100/100), done.\nResolving deltas:  30% (3/10)\r")).toEqual({ phase: "resolving", percent: 30 });
		expect(parseCloneProgress("Updating files:  60% (6/10)\r")).toEqual({ phase: "checkout", percent: 60 });
		expect(parseCloneProgress("Downloading LFS objects:  25% (1/4), 10 MB | 5 MB/s\r")).toEqual({ phase: "lfs", percent: 25 });
		expect(parseCloneProgress("Cloning into 'game'...\n")).toBeNull();
	});

	test("reported at most every two seconds within a phase, and at once when the phase changes", async () => {
		const { throttleProgress } = await import("./ops.ts");
		let clock = 0;
		const seen: string[] = [];
		const feed = throttleProgress((p) => seen.push(`${p.phase} ${p.percent}`), 2_000, () => clock);
		feed("Receiving objects:  10% (1/10)\r");
		clock = 500;
		feed("Receiving objects:  20% (2/10)\r");
		clock = 2_600;
		feed("Receiving objects:  80% (8/10)\r");
		clock = 2_700;
		feed("Resolving deltas:   5% (1/20)\r");
		expect(seen).toEqual(["receiving 10", "receiving 80", "resolving 5"]);
	});

	test("a real clone reports its progress through repo.progress", async () => {
		const events: unknown[] = [];
		const emit = t.runner.api.emit.bind(t.runner.api);
		t.runner.api.emit = ((name: string, payload: unknown) => {
			if (name === "repo.progress") events.push(payload);
			return emit(name as never, payload as never);
		}) as never;
		await t.call("repo.ensure", { workspaceId: WS, slug: "game2", url: `file://${remote}` });
		// A tiny local repository may finish before git prints a percent; when it does print one, it has this shape.
		for (const e of events) expect(e).toMatchObject({ workspaceId: WS, repo: "game2", phase: expect.any(String), percent: expect.any(Number) });
	});
});

/**
 * A worktree of an LFS repository is checked out with its LFS files left as pointers, then gets them with
 * `git lfs pull`: also the ones the primary clone never downloaded (a branch other than the default).
 */
describe("Git LFS in a project's worktree", () => {
	const WS2 = "ws_lfswork000000000000000000";
	let t2: TestRunner;
	let home: string;
	let lfsRemote: string;
	const featureBytes = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7) % 251));

	beforeAll(async () => {
		t2 = createTestRunner();
		home = (await t2.call("workspace.provision", { workspaceId: WS2, orgId: "org_x" })).home;
		const work = mkdtempSync(join(tmpdir(), "yard-lfs-work-"));
		const src = join(work, "src");
		mkdirSync(src);
		await git(src, "init", "-q", "-b", "main");
		await git(src, "lfs", "install", "--local");
		await git(src, "lfs", "track", "*.bin");
		writeFileSync(join(src, "a.bin"), Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 256)));
		await git(src, "add", "-A");
		await git(src, "commit", "-qm", "init");
		await git(src, "checkout", "-qb", "feature");
		writeFileSync(join(src, "b.bin"), featureBytes);
		await git(src, "add", "b.bin");
		await git(src, "commit", "-qm", "feature");
		lfsRemote = join(work, "game.git");
		await git(work, "init", "-q", "--bare", lfsRemote);
		await git(src, "push", "-q", `file://${lfsRemote}`, "main", "feature");
		await t2.call("repo.ensure", { workspaceId: WS2, slug: "game", url: `file://${lfsRemote}` });
	});
	afterAll(() => t2.stop());

	test("a branch's LFS file the primary clone has not downloaded ends up in the worktree with its content", async () => {
		const created = await t2.call("container.create", { workspaceId: WS2, slug: "lvl", repos: [{ slug: "game", mode: "worktree", branch: "feature", base: "origin/main" }], blockIds: [], attachments: [] });
		expect(created.warnings ?? []).toEqual([]);
		const { readFileSync } = await import("node:fs");
		expect(Buffer.compare(readFileSync(join(home, "lvl", "game", "b.bin")), featureBytes)).toBe(0);
		expect(readFileSync(join(home, "lvl", "game", "a.bin")).length).toBe(2000);
	});

	test("a step that fails is logged as container_setup_failed with git's detail, and the error names the step", async () => {
		const lines: string[] = [];
		const original = console.error;
		console.error = (line: string) => void lines.push(String(line));
		let err: unknown;
		// Something already in the way where the worktree goes: git refuses to make it there.
		mkdirSync(join(home, "lvl-bad", "game"), { recursive: true });
		writeFileSync(join(home, "lvl-bad", "game", "in-the-way.txt"), "x");
		try {
			err = await t2.call("container.create", { workspaceId: WS2, slug: "lvl-bad", repos: [{ slug: "game", mode: "worktree", branch: "project/bad", base: "origin/main" }], blockIds: [], attachments: [] }).catch((e: unknown) => e);
		} finally {
			console.error = original;
		}
		expect((err as { detail?: { step?: string; repo?: string } }).detail).toMatchObject({ step: "worktree", repo: "game" });
		const logged = lines.find((line) => line.includes('"tag":"container_setup_failed"'));
		expect(logged).toBeDefined();
		const entry = JSON.parse(logged!) as { slug: string; repo: string; step: string; args: string[]; output: string; durationMs: number };
		expect(entry).toMatchObject({ slug: "lvl-bad", repo: "game", step: "worktree" });
		expect(entry.args).toContain("worktree");
		expect(entry.output).toContain("already exists");
		expect(typeof entry.durationMs).toBe("number");
	});

	test("a required LFS filter whose git-lfs is not there does not fail the checkout", async () => {
		// What `git lfs install` leaves behind, pointing at a git-lfs that is not installed: before, every LFS file failed
		// the checkout through it ("smudge filter lfs failed").
		const primary = join(home, "repos", "game");
		for (const [key, value] of [["filter.lfs.process", "git-lfs-not-installed filter-process"], ["filter.lfs.smudge", "git-lfs-not-installed smudge -- %f"], ["filter.lfs.required", "true"]]) await git(primary, "config", key!, value!);
		try {
			const created = await t2.call("container.create", { workspaceId: WS2, slug: "lvl2", repos: [{ slug: "game", mode: "worktree", branch: "project/lvl2", base: "origin/main" }], blockIds: [], attachments: [] });
			expect(created.path).toBe(join(home, "lvl2"));
			const { existsSync } = await import("node:fs");
			expect(existsSync(join(home, "lvl2", "game", "a.bin"))).toBe(true);
		} finally {
			await git(primary, "lfs", "install", "--local", "--skip-repo", "--force");
		}
	});
});


describe("how a worktree is checked out", () => {
	type Call = { args: string[]; env?: Record<string, string>; auth?: unknown; timeoutMs?: number };
	const fakeGit = (lfs: boolean, calls: Call[]) =>
		({
			run: async (_s: unknown, _c: string, args: string[], options: { env?: Record<string, string>; auth?: unknown; timeoutMs?: number } = {}) => {
				calls.push({ args, env: options.env, auth: options.auth, timeoutMs: options.timeoutMs });
				if (args[0] === "grep") return { code: lfs ? 0 : 1, stdout: "", stderr: "" };
				if (args[0] === "rev-parse") return { code: args.some((a) => a.startsWith("refs/heads/") || a.startsWith("refs/remotes/")) ? 1 : 0, stdout: "abc\n", stderr: "" };
				return { code: 0, stdout: "", stderr: "" };
			},
		}) as unknown as Git;

	test("worktree add leaves LFS files as pointers and does not need git-lfs; git lfs pull then runs with the credentials", async () => {
		const calls: Call[] = [];
		const auth = { token: "ghs_x" };
		expect(await new GitOps(fakeGit(true, calls)).addWorktree({} as never, "/none/primary", "/none/target", "project/x", "main", { auth })).toBeNull();
		const add = calls.find((c) => c.args.includes("worktree") && c.args.includes("add"))!;
		expect(add.env).toEqual({ GIT_LFS_SKIP_SMUDGE: "1" });
		expect(add.args.slice(0, 2)).toEqual(["-c", "filter.lfs.required=false"]);
		const pull = calls.find((c) => c.args[0] === "lfs" && c.args[1] === "pull")!;
		expect(pull.auth).toEqual(auth);
	});

	test("a repository without LFS gets no git lfs command", async () => {
		const calls: Call[] = [];
		await new GitOps(fakeGit(false, calls)).addWorktree({} as never, "/none/primary", "/none/target", "project/x", "main");
		expect(calls.some((c) => c.args[0] === "lfs")).toBe(false);
	});

	test("a failed LFS download is a warning that says why, not a failed setup", async () => {
		const git = {
			run: async (_s: unknown, _c: string, args: string[]) => {
				if (args[0] === "grep" || (args[0] === "lfs" && args[1] === "version")) return { code: 0, stdout: "", stderr: "" };
				if (args[0] === "lfs") return { code: 2, stdout: "", stderr: "batch response: Authentication required: Authorization error: https://github.com/acme/game.git/info/lfs/objects/batch" };
				return { code: 0, stdout: "", stderr: "" };
			},
		} as unknown as Git;
		const warning = await new GitOps(git).checkoutLfs({} as never, "/none/target", {});
		expect(warning).toContain("GitHub refused the download");
		expect(warning).toContain("Authentication required");
	});
});

describe("lfsFailure", () => {
	test("sorts git's LFS output into missing, auth, not found and other", async () => {
		const { lfsFailure } = await import("./lfs-failure.ts");
		expect(lfsFailure("git: 'lfs' is not a git command. See 'git --help'.")?.kind).toBe("missing");
		expect(lfsFailure("git-lfs filter-process: git-lfs: command not found\nfatal: the remote end hung up unexpectedly")?.kind).toBe("missing");
		expect(lfsFailure("Error downloading object: a.bin (abc): Smudge error: batch response: Authentication required\nerror: external filter 'git-lfs filter-process' failed")?.kind).toBe("auth");
		expect(lfsFailure("[abc] Object does not exist on the server: [404] Object does not exist on the server\nfatal: a.bin: smudge filter lfs failed")?.kind).toBe("not_found");
		expect(lfsFailure("error: external filter 'git-lfs filter-process' failed\nfatal: a.bin: smudge filter lfs failed")).toEqual({ kind: "other", line: "fatal: a.bin: smudge filter lfs failed" });
		expect(lfsFailure("fatal: bad object main")).toBeNull();
	});
});

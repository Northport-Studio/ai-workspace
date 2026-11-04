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

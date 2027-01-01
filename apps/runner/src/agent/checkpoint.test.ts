import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { checkpointRun, discardMove, moveArchive, packArgs, parseCheckpoint, unpackArgs } from "./checkpoint.ts";
import { resumeRun } from "./resume.ts";

/** Runs the box commands on this machine, as the process driver does: box paths are host paths. */
const hostDriver = {
	name: "process",
	boxPath: (_spec: BoxSpec, p: string) => p,
	exec(_spec: BoxSpec, argv: string[], options: { interactive?: boolean } = {}): ExecHandle {
		const proc = Bun.spawn(argv, { stdin: options.interactive ? "pipe" : "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
		return {
			stdout: proc.stdout,
			stderr: proc.stderr,
			write: (data) => void proc.stdin!.write(data),
			drain: async () => void (await proc.stdin!.flush()),
			closeStdin: () => void proc.stdin!.end(),
			exited: proc.exited,
			kill: () => proc.kill(),
		};
	},
} as unknown as BoxDriver;
const spec = { workspaceId: "ws_test" } as BoxSpec;

const dirs: string[] = [];
const temp = () => {
	const dir = tempDir("yard-run-move-");
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
	const res = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
	if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${res.stderr.toString()}`);
	return res.stdout.toString().trim();
};

/** A home with `repos/atlas` and the project `menu`'s worktree of it on `menu/work`, with a commit of its own. */
function homeWithWorktree() {
	const home = temp();
	const primary = join(home, "repos", "atlas");
	mkdirSync(primary, { recursive: true });
	git(primary, "init", "-q", "-b", "main");
	writeFileSync(join(primary, "app.ts"), "one\n");
	writeFileSync(join(primary, ".gitignore"), "*.log\n");
	git(primary, "add", "-A");
	git(primary, "commit", "-q", "-m", "first");
	const dir = join(home, "menu", "atlas");
	git(primary, "worktree", "add", "-q", "-b", "menu/work", dir);
	writeFileSync(join(dir, "app.ts"), "two\n");
	git(dir, "commit", "-q", "-am", "second");
	return { home, primary, dir };
}

/** Plays the API: `run.pack` on one home into `run.unpack` on the other (the bytes, as the stream would carry them). */
function carry(from: string, to: string, moveId: string) {
	const out = Bun.spawnSync(packArgs(hostDriver, spec, from, moveId));
	expect(out.exitCode).toBe(0);
	const into = Bun.spawnSync(unpackArgs(hostDriver, spec, to, moveId), { stdin: out.stdout });
	expect(into.exitCode).toBe(0);
}

const ref = "refs/yard/wip/MENU-1/run_abc";

describe("moving a live run between machines", () => {
	test("a dirty worktree's changes, staged and not, and untracked files survive the move through the WIP ref", async () => {
		const a = homeWithWorktree();
		writeFileSync(join(a.dir, "app.ts"), "three, unsaved\n");
		writeFileSync(join(a.dir, "staged.ts"), "staged\n");
		git(a.dir, "add", "staged.ts");
		writeFileSync(join(a.dir, "new.ts"), "untracked\n");
		writeFileSync(join(a.dir, "debug.log"), "ignored\n");
		const head = git(a.dir, "rev-parse", "HEAD");
		const statusBefore = git(a.dir, "status", "--porcelain");
		const session = join(a.home, ".yard", "runtime", "userhome", ".yard", "agent-sessions", "cht_1");
		mkdirSync(join(session, "claude", "projects"), { recursive: true });
		writeFileSync(join(session, "claude", "projects", "s.jsonl"), "{}\n");

		const cp = await checkpointRun(hostDriver, spec, a.home, { moveId: "rmv_1", ref, checkouts: [{ repo: "atlas", dir: a.dir }], sessionDir: session });
		expect(cp.session).toBe(true);
		expect(cp.bytes).toBeGreaterThan(0);
		expect(cp.checkouts).toEqual([{ repo: "atlas", branch: "menu/work", head, wip: expect.stringMatching(/^[0-9a-f]{40}$/), dirty: true }]);
		// The source is left exactly as it was: the run can carry on there if the move is cancelled.
		expect(git(a.dir, "status", "--porcelain")).toBe(statusBefore);
		expect(git(a.dir, "rev-parse", "HEAD")).toBe(head);
		expect(git(a.dir, "rev-parse", ref)).toBe(cp.checkouts[0]!.wip);
		expect(git(a.dir, "show", `${ref}:new.ts`)).toBe("untracked");
		expect(() => git(a.dir, "show", `${ref}:debug.log`)).toThrow();

		// The target has the repository (an older copy of the project) but not the project's worktree.
		const b = temp();
		mkdirSync(join(b, "repos"), { recursive: true });
		git(join(b, "repos"), "clone", "-q", a.primary, "atlas");
		carry(a.home, b, "rmv_1");
		const bSession = join(b, ".yard", "runtime", "userhome", ".yard", "agent-sessions", "cht_1");
		const bDir = join(b, "menu", "atlas");
		const res = await resumeRun(hostDriver, spec, b, { moveId: "rmv_1", ref, checkouts: cp.checkouts.map((c) => ({ ...c, dir: bDir, primary: join(b, "repos", "atlas") })), sessionDir: bSession });
		expect(res).toEqual({ restored: [{ repo: "atlas", made: true }], session: true });
		expect(git(bDir, "rev-parse", "HEAD")).toBe(head);
		expect(git(bDir, "symbolic-ref", "--short", "HEAD")).toBe("menu/work");
		expect(readFileSync(join(bDir, "app.ts"), "utf8")).toBe("three, unsaved\n");
		expect(readFileSync(join(bDir, "staged.ts"), "utf8")).toBe("staged\n");
		expect(readFileSync(join(bDir, "new.ts"), "utf8")).toBe("untracked\n");
		// Uncommitted again; what was staged is now unstaged (the index is the commit's).
		expect(git(bDir, "status", "--porcelain").split("\n").map((l) => l.trim()).sort()).toEqual(["?? new.ts", "?? staged.ts", "M app.ts"]);
		expect(readFileSync(join(bSession, "claude", "projects", "s.jsonl"), "utf8")).toBe("{}\n");
		expect(existsSync(moveArchive(b, "rmv_1"))).toBe(false);
	});

	test("a target without the repository clones it from the bundle; a clean checkout is not dirty", async () => {
		const a = homeWithWorktree();
		const cp = await checkpointRun(hostDriver, spec, a.home, { moveId: "rmv_2", ref, checkouts: [{ repo: "atlas", dir: a.dir }, { repo: "gone", dir: join(a.home, "menu", "gone") }], sessionDir: join(a.home, "nope") });
		expect(cp.checkouts.map((c) => [c.repo, c.dirty])).toEqual([["atlas", false]]);
		expect(cp.session).toBe(false);
		const b = temp();
		carry(a.home, b, "rmv_2");
		const bDir = join(b, "menu", "atlas");
		const res = await resumeRun(hostDriver, spec, b, { moveId: "rmv_2", ref, checkouts: cp.checkouts.map((c) => ({ ...c, dir: bDir, primary: join(b, "repos", "atlas") })), sessionDir: join(b, "s") });
		expect(res.restored).toEqual([{ repo: "atlas", made: true }]);
		expect(git(bDir, "status", "--porcelain")).toBe("");
		expect(readFileSync(join(bDir, "app.ts"), "utf8")).toBe("two\n");
	});

	test("an existing checkout with its own uncommitted changes is not overwritten", async () => {
		const a = homeWithWorktree();
		writeFileSync(join(a.dir, "app.ts"), "mine\n");
		const cp = await checkpointRun(hostDriver, spec, a.home, { moveId: "rmv_3", ref, checkouts: [{ repo: "atlas", dir: a.dir }], sessionDir: join(a.home, "nope") });
		const b = temp();
		mkdirSync(join(b, "menu"), { recursive: true });
		git(join(b, "menu"), "clone", "-q", a.primary, "atlas");
		const bDir = join(b, "menu", "atlas");
		writeFileSync(join(bDir, "app.ts"), "theirs\n");
		carry(a.home, b, "rmv_3");
		await expect(resumeRun(hostDriver, spec, b, { moveId: "rmv_3", ref, checkouts: cp.checkouts.map((c) => ({ ...c, dir: bDir, primary: join(b, "repos", "atlas") })), sessionDir: join(b, "s") })).rejects.toThrow("uncommitted changes");
		expect(readFileSync(join(bDir, "app.ts"), "utf8")).toBe("theirs\n");
		await discardMove(hostDriver, spec, b, "rmv_3");
		expect(existsSync(moveArchive(b, "rmv_3"))).toBe(false);
	});

	test("resuming before the archive arrived says so", async () => {
		const b = temp();
		await expect(resumeRun(hostDriver, spec, b, { moveId: "rmv_4", ref, checkouts: [], sessionDir: join(b, "s") })).rejects.toThrow("has not arrived");
	});

	test("parses the checkpoint's report", () => {
		const sha = "a".repeat(40);
		expect(parseCheckpoint(`skip\tgone\nrepo\tatlas\t\t${sha}\t${sha}\t0\nsession\nbytes\t42\n`)).toEqual({ checkouts: [{ repo: "atlas", branch: null, head: sha, wip: sha, dirty: false }], session: true, bytes: 42 });
	});
});

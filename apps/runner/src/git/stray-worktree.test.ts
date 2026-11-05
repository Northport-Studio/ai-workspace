import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { GitOps, misMappedPath } from "./ops.ts";
import { Git } from "./run.ts";

/*
 * Runners on Windows handed git.exe `/c/…` for `C:\…`, so `git worktree add` made the checkout at `C:\c\…` and setup
 * failed. A retry moves that checkout to where Yard keeps it. On Linux the mis-mapped place is stood in for by
 * `<base>/c/…`, through the `strayPath` option.
 */
describe("the mis-mapped path of a Windows checkout", () => {
	test("C:\\… read as /c/… by native git is C:\\c\\…", () => {
		expect(misMappedPath("C:\\Users\\hen\\ws\\p\\repo")).toBe("C:\\c\\Users\\hen\\ws\\p\\repo");
		expect(misMappedPath("D:/yard/ws/p/repo/")).toBe("D:\\d\\yard\\ws\\p\\repo");
	});

	test("anything but a drive path has none", () => {
		expect(misMappedPath("/home/u/ws/p/repo")).toBeNull();
		expect(misMappedPath("repo")).toBeNull();
	});
});

const run = async (cwd: string, ...args: string[]) => {
	const proc = Bun.spawn(["git", "-c", "user.name=T", "-c", "user.email=t@x", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const out = await new Response(proc.stdout).text();
	if ((await proc.exited) !== 0) throw new Error(`git ${args.join(" ")}: ${await new Response(proc.stderr).text()}`);
	return out.trim();
};

async function setup() {
	const base = mkdtempSync(join(tmpdir(), "yard-stray-"));
	const home = join(base, "ws");
	const primary = join(home, "repos", "atlas");
	mkdirSync(primary, { recursive: true });
	await run(primary, "init", "-q", "-b", "main");
	writeFileSync(join(primary, "a.txt"), "a\n");
	await run(primary, "add", "-A");
	await run(primary, "commit", "-q", "-m", "first");
	const spec: BoxSpec = { id: "ws-stray", kind: "workspace", workspaceId: "ws_stray", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: {}, limits: {} };
	// `<base>/ws/p/atlas` was put at `<base>/c/ws/p/atlas`, as `C:\Users\…` was put at `C:\c\Users\…`.
	const strayPath = (target: string) => (target.startsWith(`${base}/`) ? join(base, "c", target.slice(base.length + 1)) : null);
	const ops = new GitOps(new Git(new ProcessDriver(true)), { strayPath });
	mkdirSync(join(home, "p"));
	return { base, home, primary, spec, ops, target: join(home, "p", "atlas"), stray: strayPath(join(home, "p", "atlas"))! };
}

describe("a checkout made in the wrong place by an earlier setup", () => {
	test("a worktree retry moves it into place, on its branch, with its work, and removes the empty folders", async () => {
		const { base, primary, spec, ops, target, stray } = await setup();
		await run(primary, "worktree", "add", "-q", "--no-track", "-b", "ctr/x", stray, "main");
		writeFileSync(join(stray, "work.txt"), "kept\n");

		await ops.addWorktree(spec, primary, target, "ctr/x", "main");

		expect(existsSync(join(target, ".git"))).toBe(true);
		expect(await run(target, "rev-parse", "--abbrev-ref", "HEAD")).toBe("ctr/x");
		expect(existsSync(join(target, "work.txt"))).toBe(true);
		expect(existsSync(join(base, "c"))).toBe(false);
		expect(await run(target, "config", "core.hooksPath")).toBe("/dev/null");
		expect((await ops.listWorktrees(spec, primary)).map((w) => w.path)).toEqual([target]);
	});

	test("a read-only retry moves it into place too", async () => {
		const { base, primary, spec, ops, target, stray } = await setup();
		await run(primary, "worktree", "add", "-q", "--detach", stray, "main");

		await ops.addDetachedWorktree(spec, primary, target, "main");

		expect(existsSync(join(target, ".git"))).toBe(true);
		expect(existsSync(join(base, "c"))).toBe(false);
		expect((await ops.listWorktrees(spec, primary)).map((w) => w.path)).toEqual([target]);
	});

	test("with nothing in the wrong place, a worktree is made as before", async () => {
		const { base, primary, spec, ops, target } = await setup();
		await ops.addWorktree(spec, primary, target, "ctr/y", "main");
		expect(await run(target, "rev-parse", "--abbrev-ref", "HEAD")).toBe("ctr/y");
		expect(existsSync(join(base, "c"))).toBe(false);
	});

	test("a folder with something in it at the right place is left alone", async () => {
		const { primary, spec, ops, target, stray } = await setup();
		await run(primary, "worktree", "add", "-q", "--detach", stray, "main");
		mkdirSync(target);
		writeFileSync(join(target, "notes.txt"), "mine\n");
		await expect(ops.addDetachedWorktree(spec, primary, target, "main")).rejects.toThrow();
		expect(existsSync(join(stray, ".git"))).toBe(true);
		expect(existsSync(join(target, "notes.txt"))).toBe(true);
	});
});

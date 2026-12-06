import { existsSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { DIRECT_MARK } from "./ops.ts";

/*
 * A project that works in the repository's own checkout (direct mode) switches to a worktree: the commits it made
 * there move to `ctr/<slug>` in a new worktree at `<slug>/<repo>`, and the clone goes back to the workspace branch.
 */
const WS = "ws_switchworktree000000000000";
const BASE = "origin/main";
let t: TestRunner;
let home: string;
let remote: string;
let seed: string;

const out = async (cwd: string, ...args: string[]) => (await git(cwd, ...args)).trim();
const commit = async (cwd: string, file: string, text: string, message: string) => {
	writeFileSync(join(cwd, file), text);
	await git(cwd, "add", "-A");
	await git(cwd, "-c", "user.name=T", "-c", "user.email=t@x", "commit", "-q", "-m", message);
};

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const base = mkdtempSync(join(tmpdir(), "yard-switch-"));
	seed = join(base, "seed");
	remote = join(base, "atlas.git");
	mkdirSync(seed);
	await git(seed, "init", "-q", "-b", "main");
	await commit(seed, "a.txt", "a\n", "first");
	await git(base, "clone", "-q", "--bare", seed, remote);
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
});
afterAll(() => t.stop());

describe("switching a direct project to a worktree", () => {
	test("on the workspace branch: its commits end up on ctr/<slug> in a worktree, and the clone is back at origin/main", async () => {
		const slug = "export-queue";
		await t.call("container.create", { workspaceId: WS, slug, repos: [{ slug: "atlas", mode: "direct", branch: "main", base: BASE }], blockIds: [], attachments: [] });
		const clone = join(home, "repos", "atlas");
		const link = join(home, slug, "atlas");
		expect(lstatSync(link).isSymbolicLink()).toBe(true);
		const origin = await out(clone, "rev-parse", "origin/main");
		await commit(link, "b.txt", "b\n", "agent one");
		await commit(link, "c.txt", "c\n", "agent two");

		// Uncommitted work in the clone is refused, and nothing moves.
		writeFileSync(join(clone, "wip.txt"), "wip\n");
		await expect(t.call("container.switchToWorktree", { workspaceId: WS, slug, repo: "atlas", branch: `ctr/${slug}`, base: BASE })).rejects.toThrow(/Commit or discard the changes in repos\/atlas/);
		expect(lstatSync(link).isSymbolicLink()).toBe(true);
		expect(await out(clone, "log", "-1", "--format=%s")).toBe("agent two");
		await git(clone, "clean", "-qf");

		const done = await t.call("container.switchToWorktree", { workspaceId: WS, slug, repo: "atlas", branch: `ctr/${slug}`, base: BASE });
		expect(done.branch).toBe(`ctr/${slug}`);
		expect(lstatSync(link).isSymbolicLink()).toBe(false);
		expect(existsSync(join(link, ".git"))).toBe(true);
		expect(await out(link, "rev-parse", "--abbrev-ref", "HEAD")).toBe(`ctr/${slug}`);
		expect((await out(link, "log", "--format=%s", `${BASE}..HEAD`)).split("\n")).toEqual(["agent two", "agent one"]);
		expect(await out(clone, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
		expect(await out(clone, "rev-parse", "HEAD")).toBe(origin);
		expect(existsSync(join(clone, ".git", DIRECT_MARK))).toBe(false);

		// Asked again (a retry), it changes nothing.
		expect((await t.call("container.switchToWorktree", { workspaceId: WS, slug, repo: "atlas", branch: `ctr/${slug}`, base: BASE })).branch).toBe(`ctr/${slug}`);
		await t.call("container.close", { workspaceId: WS, slug, repos: [{ slug: "atlas", branch: `ctr/${slug}`, deleteBranch: false }] });
	});

	test("on its own branch: the worktree takes ctr/<slug> and the clone goes back to main", async () => {
		const slug = "new-branch";
		await t.call("container.create", { workspaceId: WS, slug, repos: [{ slug: "atlas", mode: "direct", branch: `ctr/${slug}`, base: BASE }], blockIds: [], attachments: [] });
		const clone = join(home, "repos", "atlas");
		const link = join(home, slug, "atlas");
		await commit(link, "d.txt", "d\n", "on its branch");
		expect(await out(clone, "rev-parse", "--abbrev-ref", "HEAD")).toBe(`ctr/${slug}`);

		await t.call("container.switchToWorktree", { workspaceId: WS, slug, repo: "atlas", branch: `ctr/${slug}`, base: BASE });
		expect(await out(link, "log", "-1", "--format=%s")).toBe("on its branch");
		expect(await out(clone, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
		expect(await out(clone, "rev-parse", "HEAD")).toBe(await out(clone, "rev-parse", "origin/main"));
	});
});

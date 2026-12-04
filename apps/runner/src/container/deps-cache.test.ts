import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { DEPS_CACHE_DIR } from "./deps-cache.ts";

/**
 * Installed dependencies outlive the worktree: dropped and checked out again, a project has its `node_modules` back,
 * and a second project on the same repository and lockfile starts with them, without an install.
 */
const WS = "ws_dddddddddddddddddddddddddd";
const ORG = "org_eeeeeeeeeeeeeeeeeeeeeeeeee";
let t: TestRunner;
let home: string;

const put = (path: string, text = "x") => {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
};
const repo = (slug: string) => ({ slug: "atlas", mode: "worktree" as const, branch: `ctr/${slug}`, base: "main" });
const installed = (slug: string) => join(home, slug, "atlas", "node_modules", "left-pad", "index.js");
const cache = () => join(home, ".yard", "userhome", DEPS_CACHE_DIR, "atlas");

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: ORG })).home;
	// The workspace's clone of a repository with a lockfile and a workspace package.
	const primary = join(home, "repos", "atlas");
	mkdirSync(primary, { recursive: true });
	await git(primary, "init", "-q", "-b", "main");
	put(join(primary, "package.json"), '{ "name": "atlas", "workspaces": ["packages/*"] }\n');
	put(join(primary, "bun.lock"), "lock v1\n");
	put(join(primary, ".gitignore"), "node_modules\n");
	put(join(primary, "packages", "ui", "package.json"), '{ "name": "ui" }\n');
	await git(primary, "add", "-A");
	await git(primary, "commit", "-q", "-m", "init");
});
afterAll(() => t.stop());

describe("node_modules between sessions", () => {
	test("a second project on the same lockfile starts with the first one's, hard-linked", async () => {
		await t.call("container.create", { workspaceId: WS, slug: "one", repos: [repo("one")], blockIds: [], attachments: [] });
		// What an install leaves: the top-level node_modules and a workspace package's.
		put(installed("one"), "module.exports = 1;\n");
		put(join(home, "one", "atlas", "packages", "ui", "node_modules", "react", "index.js"));
		// Bun makes them 0755 whatever the umask; the copy must be writable to the other members of the workspace.
		chmodSync(join(home, "one", "atlas", "packages", "ui", "node_modules"), 0o755);

		await t.call("container.create", { workspaceId: WS, slug: "two", repos: [repo("two")], blockIds: [], attachments: [] });
		expect(existsSync(installed("two"))).toBe(true);
		expect(existsSync(join(home, "two", "atlas", "packages", "ui", "node_modules", "react", "index.js"))).toBe(true);
		expect(statSync(installed("two")).ino).toBe(statSync(installed("one")).ino);
		expect(statSync(join(home, "two", "atlas", "packages", "ui", "node_modules")).mode & 0o020).toBe(0o020);
	});

	test("a worktree dropped and checked out again has its node_modules back; the cache keeps the newest two", async () => {
		await t.call("container.dropWorktrees", { workspaceId: WS, slug: "one", repos: [{ slug: "atlas", branch: "ctr/one", deleteBranch: false }] });
		expect(existsSync(join(home, "one", "atlas"))).toBe(false);
		const parked = readdirSync(cache());
		expect(parked).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
		expect(existsSync(join(cache(), parked[0]!, "node_modules", "left-pad", "index.js"))).toBe(true);
		expect(existsSync(join(cache(), parked[0]!, "packages", "ui", "node_modules", "react", "index.js"))).toBe(true);

		await t.call("container.restoreWorktrees", { workspaceId: WS, slug: "one", repos: [repo("one")] });
		expect(existsSync(installed("one"))).toBe(true);
		expect(existsSync(join(home, "one", "atlas", "packages", "ui", "node_modules", "react", "index.js"))).toBe(true);
		// Moved back, not copied: nothing is left parked for it.
		expect(readdirSync(cache())).toEqual([]);

		// Three lockfiles parked one after another: the oldest goes.
		for (const [i, slug] of ["three", "four", "five"].entries()) {
			await t.call("container.create", { workspaceId: WS, slug, repos: [repo(slug)], blockIds: [], attachments: [] });
			put(join(home, slug, "atlas", "bun.lock"), `lock v${i + 2}\n`);
			put(installed(slug));
			await t.call("container.dropWorktrees", { workspaceId: WS, slug, repos: [{ slug: "atlas", branch: `ctr/${slug}`, deleteBranch: true }] });
			await Bun.sleep(1100);
		}
		expect(readdirSync(cache())).toHaveLength(2);
	}, 30_000);
});

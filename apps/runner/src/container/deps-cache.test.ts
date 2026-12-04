import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { DEPS_CACHE_DIR, needsSharing, shareDependencyDirs } from "./deps-cache.ts";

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

/**
 * Bun makes every dependency directory `0755`. Moved or hard-linked between checkouts, they belong to the member who
 * installed them, and another member's `bun install` fails with EACCES. The runner opens them to the workspace group.
 */
describe("sharing node_modules with the workspace group", () => {
	const GID = 4242;
	let root: string;
	let wt: string;
	const mode = (path: string) => lstatSync(path).mode & 0o7777;
	const fake = () => {
		const calls: { path: string; uid: number; gid: number }[] = [];
		return { calls, chown: (fd: number, uid: number, gid: number) => void calls.push({ path: readlinkSync(`/proc/self/fd/${fd}`), uid, gid }) };
	};
	/** What a bun install leaves, all 0755, plus a link out of the worktree and one to a file inside a package. */
	const install = () => {
		rmSync(wt, { recursive: true, force: true });
		put(join(wt, "package.json"), '{ "workspaces": ["packages/*"] }\n');
		put(join(wt, "node_modules", ".bun", "left-pad@1.0.0", "node_modules", "left-pad", "index.js"));
		put(join(wt, "node_modules", ".bin", "x"));
		put(join(wt, "packages", "ui", "node_modules", "react", "index.js"));
		put(join(wt, "packages", "ui", "src", "node_modules", "y", "index.js"));
		// Deeper than the `modules()` helper looks (depth 4): not a root.
		put(join(wt, "packages", "ui", "src", "deep", "x", "node_modules", "z", "index.js"));
		symlinkSync(join(root, "outside"), join(wt, "node_modules", "escape"));
		symlinkSync(join(wt, "node_modules", ".bin", "x"), join(wt, "node_modules", "linked-file"));
		for (const dir of walkDirs(wt)) chmodSync(dir, 0o755);
		chmodSync(join(wt, "node_modules", ".bin", "x"), 0o644);
	};
	const walkDirs = (dir: string): string[] => [dir, ...readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkDirs(join(dir, e.name)) : []))];

	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "deps-share-"));
		wt = join(root, "wt");
		mkdirSync(join(root, "outside"), { mode: 0o755 });
		chmodSync(join(root, "outside"), 0o755);
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("0755 directories under every node_modules root become group-writable, setgid, in the group", async () => {
		install();
		expect(needsSharing(wt, GID)).toBe(true);
		const { calls, chown } = fake();
		const changed = await shareDependencyDirs(wt, GID, chown);
		const dirs = [join(wt, "node_modules"), join(wt, "node_modules", ".bun"), join(wt, "node_modules", ".bun", "left-pad@1.0.0", "node_modules", "left-pad"), join(wt, "node_modules", ".bin"), join(wt, "packages", "ui", "node_modules", "react"), join(wt, "packages", "ui", "src", "node_modules", "y")];
		for (const dir of dirs) expect(mode(dir)).toBe(0o2775);
		expect(changed).toBe(walkDirs(join(wt, "node_modules")).length + walkDirs(join(wt, "packages", "ui", "node_modules")).length + walkDirs(join(wt, "packages", "ui", "src", "node_modules")).length);
		// The group changes, the owner stays.
		expect(calls).toHaveLength(changed);
		for (const call of calls) expect(call).toMatchObject({ uid: process.getuid!(), gid: GID });
	});

	test("files, link targets and what lies outside node_modules are left alone", async () => {
		install();
		await shareDependencyDirs(wt, GID, () => {});
		expect(mode(join(wt, "node_modules", ".bin", "x"))).toBe(0o644);
		expect(mode(join(wt, "node_modules", ".bun", "left-pad@1.0.0", "node_modules", "left-pad", "index.js"))).toBe(statSync(join(wt, "package.json")).mode & 0o7777);
		expect(mode(join(root, "outside"))).toBe(0o755);
		expect(lstatSync(join(wt, "node_modules", "escape")).isSymbolicLink()).toBe(true);
		for (const dir of [wt, join(wt, "packages"), join(wt, "packages", "ui"), join(wt, "packages", "ui", "src"), join(wt, "packages", "ui", "src", "deep", "x", "node_modules")]) expect(mode(dir)).toBe(0o755);
	});

	test("a link standing in for node_modules or a package directory is not followed", async () => {
		install();
		rmSync(join(wt, "packages", "ui", "node_modules"), { recursive: true });
		symlinkSync(join(root, "outside"), join(wt, "packages", "ui", "node_modules"));
		const { calls, chown } = fake();
		await shareDependencyDirs(wt, GID, chown);
		expect(mode(join(root, "outside"))).toBe(0o755);
		for (const call of calls) expect(call.path.startsWith(realpathSync(wt))).toBe(true);
	});

	test("a worktree that is a link is not followed", async () => {
		install();
		const link = join(root, "wt-link");
		symlinkSync(wt, link);
		let touched = 0;
		expect(await shareDependencyDirs(link, GID, () => touched++, () => touched++)).toBe(0);
		expect(touched).toBe(0);
		expect(mode(join(wt, "node_modules"))).toBe(0o755);
	});

	test("a tree already shared is not walked", async () => {
		install();
		const { chown } = fake();
		await shareDependencyDirs(wt, process.getgid!(), chown);
		expect(needsSharing(wt, process.getgid!())).toBe(false);
		let touched = 0;
		expect(await shareDependencyDirs(wt, process.getgid!(), () => touched++, () => touched++)).toBe(0);
		expect(touched).toBe(0);
		// A workspace package's node_modules left closed is noticed without a walk of the tree.
		chmodSync(join(wt, "packages", "ui", "node_modules"), 0o755);
		expect(needsSharing(wt, process.getgid!())).toBe(true);
		// Another group is noticed too.
		expect(needsSharing(wt, GID)).toBe(true);
	});
});

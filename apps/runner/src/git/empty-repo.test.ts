import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";

/*
 * A repository with no commit yet (made on GitHub without a README): `origin/main` does not exist, so the project's
 * branch cannot start from it. It starts unborn instead, and its first commit is the repository's first.
 */
const WS = "ws_emptyrepo00000000000000000";
const AUTHOR = { name: "Alex Kim", email: "alex@northport.dev" };
const BASE = "origin/main";
let t: TestRunner;
let home: string;
let remote: string;

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	remote = join(mkdtempSync(join(tmpdir(), "yard-empty-repo-")), "nails.git");
	mkdirSync(remote);
	await git(remote, "init", "--bare", "-q", "-b", "main");
	await t.call("repo.ensure", { workspaceId: WS, slug: "nails", url: `file://${remote}` });
});
afterAll(() => t.stop());

describe("a repository without commits", () => {
	test("a project gets a worktree on its own unborn branch, and its commits count as unpushed", async () => {
		const slug = "move-in";
		await t.call("container.create", { workspaceId: WS, slug, repos: [{ slug: "nails", mode: "worktree", branch: `ctr/${slug}`, base: BASE }], blockIds: [], attachments: [] });
		const tree = join(home, slug, "nails");
		const root = { workspaceId: WS, scope: "worktree" as const, container: slug, repo: "nails" };
		expect(await t.call("git.status", { root, base: BASE })).toMatchObject({ branch: `ctr/${slug}`, head: null, aheadBase: 0 });

		writeFileSync(join(tree, "index.html"), "<h1>Lattys Nails</h1>\n");
		await t.call("git.commit", { root, message: "Add the app", author: AUTHOR });
		// The placeholder commit the checkout was made from is not part of the branch.
		expect((await git(tree, "rev-list", "--count", "HEAD")).trim()).toBe("1");
		expect(await t.call("git.status", { root, base: BASE })).toMatchObject({ aheadBase: 1 });
		const project = await t.call("container.status", { workspaceId: WS, slug, repos: [{ slug: "nails", base: BASE }] });
		expect(project.repos[0]).toMatchObject({ branch: `ctr/${slug}`, commits: 1, unpushed: 1, additions: 1 });

		await t.call("git.push", { root, auth: { token: "unused" }, url: `file://${remote}` });
		expect((await git(remote, "log", "--format=%s", `ctr/${slug}`)).trim()).toBe("Add the app");
	});

	test("a read-only checkout is made, and promoting it puts it on an unborn branch", async () => {
		const slug = "read-only";
		await t.call("container.create", { workspaceId: WS, slug, repos: [{ slug: "nails", mode: "readonly", branch: `ctr/${slug}`, base: BASE }], blockIds: [], attachments: [] });
		const tree = join(home, slug, "nails");
		expect(existsSync(join(tree, ".git"))).toBe(true);
		writeFileSync(join(tree, "notes.txt"), "kept\n");
		const [repo] = (await t.call("container.attachRepos", { workspaceId: WS, slug, repos: [{ slug: "nails", mode: "worktree", branch: `ctr/${slug}`, base: BASE }] })).repos;
		expect(repo).toMatchObject({ branch: `ctr/${slug}` });
		expect(existsSync(join(tree, "notes.txt"))).toBe(true);
		const root = { workspaceId: WS, scope: "worktree" as const, container: slug, repo: "nails" };
		await t.call("git.commit", { root, message: "First", author: AUTHOR });
		expect((await git(tree, "rev-list", "--count", "HEAD")).trim()).toBe("1");
	});
});

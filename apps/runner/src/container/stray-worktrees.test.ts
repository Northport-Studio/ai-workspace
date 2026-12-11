import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { git, tempDir } from "@yard/shared/testing";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";

/*
 * An agent that runs `git worktree add` itself instead of `yard worktree add`: its checkout sits in the project's
 * directory, beside the project's own checkout or deeper, on a real branch. The scan answers it with its path, so the
 * API can list it as unmanaged rather than leave it unseen.
 */
const WS = "ws_strayworktree0000000000000";
const BASE = "origin/main";
let t: TestRunner;
let home: string;

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const seed = tempDir("yard-stray-seed-");
	await git(seed, "init", "-q", "-b", "main");
	writeFileSync(join(seed, "README.md"), "# Atlas\n");
	await git(seed, "add", ".");
	await git(seed, "-c", "user.name=Alex Kim", "-c", "user.email=alex@northport.dev", "commit", "-q", "-m", "First");
	const remote = join(tempDir("yard-stray-remote-"), "atlas.git");
	mkdirSync(remote);
	await git(remote, "init", "--bare", "-q", "-b", "main");
	await git(seed, "push", "-q", remote, "main");
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
});
afterAll(() => t.stop());

describe("checkouts Yard did not make", () => {
	test("one beside the project's own checkout and one deeper are answered with their paths", async () => {
		const slug = "load-fix";
		await t.call("container.create", { workspaceId: WS, slug, repos: [{ slug: "atlas", mode: "worktree", branch: slug, base: BASE }], blockIds: [], attachments: [] });
		const tree = join(home, slug, "atlas");
		await git(tree, "worktree", "add", "-q", "-b", "stray-fix", "../wt-load-fix");
		await git(tree, "worktree", "add", "-q", "-b", "nested-fix", join(home, slug, ".yard", "scratch", "wt-nested"));

		const { worktrees } = await t.call("container.worktrees", { workspaceId: WS, slug });
		const byDir = Object.fromEntries(worktrees.map((w) => [w.dir, w]));
		expect(byDir).toMatchObject({
			atlas: { repo: "atlas", branch: slug },
			"wt-load-fix": { repo: "atlas", branch: "stray-fix" },
			".yard/scratch/wt-nested": { repo: "atlas", branch: "nested-fix" },
		});
		expect(worktrees).toHaveLength(3);
	});

	test("a project without its own checkout of the repository gets the stray one moved into place", async () => {
		const slug = "no-checkout";
		await t.call("container.create", { workspaceId: WS, slug, repos: [], blockIds: [], attachments: [] });
		await git(join(home, "repos", "atlas"), "worktree", "add", "-q", "-b", "moved-fix", join(home, slug, "atlas-wt"));

		const { worktrees } = await t.call("container.worktrees", { workspaceId: WS, slug });
		expect(worktrees).toEqual([{ repo: "atlas", dir: "atlas", branch: "moved-fix" }]);
	});
});

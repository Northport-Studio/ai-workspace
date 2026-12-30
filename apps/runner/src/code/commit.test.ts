import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { git, gitRepo, tempDir } from "@yard/shared/testing";
import { RpcError } from "../rpc.ts";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";

/*
 * One combined commit over a project's two worktrees (plan A18), against a real runner and real git: both are
 * committed together; when the second cannot be, the first is taken back and its changes stay in the working tree.
 */
const WS = "ws_codecommit000000000000000";
const SLUG = "two-repos";
const AUTHOR = { name: "Alex Kim", email: "alex@northport.dev" };
const BASE = "origin/main";
let t: TestRunner;
let home: string;
const tree = (repo: string) => join(home, SLUG, repo);
const head = async (repo: string) => (await git(tree(repo), "rev-parse", "HEAD")).trim();
const commit = (message: string) => t.call("code.commit", { workspaceId: WS, container: SLUG, repos: ["atlas", "beacon"], message, author: AUTHOR });

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const base = tempDir("yard-code-commit-");
	for (const repo of ["atlas", "beacon"]) {
		const remote = await gitRepo({ bare: true, dir: join(base, `${repo}.git`), files: { "README.md": `# ${repo}\n` } });
		await t.call("repo.ensure", { workspaceId: WS, slug: repo, url: `file://${remote}` });
	}
	await t.call("container.create", {
		workspaceId: WS,
		slug: SLUG,
		repos: ["atlas", "beacon"].map((slug) => ({ slug, mode: "worktree" as const, branch: `ctr/${SLUG}`, base: BASE })),
		blockIds: [],
		attachments: [],
	});
});
afterAll(() => t.stop());

describe("code.commit", () => {
	test("lists both worktrees with what is uncommitted", async () => {
		writeFileSync(join(tree("atlas"), "a.txt"), "one\n");
		const { worktrees } = await t.call("code.worktrees", { workspaceId: WS, container: SLUG, repos: [{ repo: "atlas", base: BASE }, { repo: "beacon", base: null }, { repo: "gone", base: null }] });
		expect(worktrees).toEqual([
			{ repo: "atlas", branch: `ctr/${SLUG}`, changed: 1, aheadBase: 0, behindBase: 0 },
			{ repo: "beacon", branch: `ctr/${SLUG}`, changed: 0, aheadBase: null, behindBase: null },
		]);
	});

	test("commits every worktree with changes once, with one message, and skips the clean ones", async () => {
		const only = await commit("Only atlas");
		expect(only.commits.map((c) => c.repo)).toEqual(["atlas"]);
		expect(only.skipped).toEqual(["beacon"]);

		writeFileSync(join(tree("atlas"), "a.txt"), "two\n");
		writeFileSync(join(tree("beacon"), "b.txt"), "two\n");
		const before = { atlas: await head("atlas"), beacon: await head("beacon") };
		const both = await commit("Record both");
		expect(both.commits.map((c) => c.repo)).toEqual(["atlas", "beacon"]);
		expect(both.skipped).toEqual([]);
		for (const repo of ["atlas", "beacon"] as const) {
			expect(await head(repo)).toBe(both.commits.find((c) => c.repo === repo)!.sha);
			expect((await git(tree(repo), "rev-parse", "HEAD~1")).trim()).toBe(before[repo]);
			expect((await git(tree(repo), "log", "-1", "--format=%s|%an")).trim()).toBe("Record both|Alex Kim");
		}
	});

	test("rolls the first commit back when the second fails, keeping its changes", async () => {
		writeFileSync(join(tree("atlas"), "a.txt"), "three\n");
		writeFileSync(join(tree("beacon"), "b.txt"), "three\n");
		const atlasBefore = await head("atlas");
		const beaconBefore = await head("beacon");
		// A merge left half done in beacon: its commit is refused.
		const gitDir = (await git(tree("beacon"), "rev-parse", "--absolute-git-dir")).trim();
		writeFileSync(join(gitDir, "MERGE_HEAD"), `${beaconBefore}\n`);
		let code = "no error";
		let message = "";
		try {
			await commit("Should not land");
		} catch (err) {
			code = err instanceof RpcError ? err.code : String(err);
			message = err instanceof Error ? err.message : "";
		}
		rmSync(join(gitDir, "MERGE_HEAD"));
		expect(code).toBe("commit_failed");
		expect(message).toContain("beacon");
		expect(message).toContain("atlas");
		expect(await head("atlas")).toBe(atlasBefore);
		expect(await head("beacon")).toBe(beaconBefore);
		expect(readFileSync(join(tree("atlas"), "a.txt"), "utf8")).toBe("three\n");
		expect((await git(tree("atlas"), "status", "--porcelain")).trim()).toBe("M  a.txt");

		// Once the merge is gone, the same commit goes through in both.
		const again = await commit("Now both");
		expect(again.commits.map((c) => c.repo)).toEqual(["atlas", "beacon"]);
	});
});

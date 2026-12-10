import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { containerDir, repoDir, worktreeDir } from "./fs/layout.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let henrik: Person;
let orgId: string;
let wsId: string;
let runner: Awaited<ReturnType<TestStack["startRunner"]>>;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url });
	gh.addUser("henrik-contributor", { name: "Henrik S", repos: ["henrik-contributor/atlas"] });
	await gh.addRepo("upstream/atlas", { private: false, files: { "README.md": "# atlas\n" } });
	await gh.addRepo("henrik-contributor/atlas", { private: false, parent: "upstream/atlas" });
	henrik = await stack.signUp("henrik@example.dev", "Henrik S");
	orgId = (await henrik.json<{ id: string }>("/v1/orgs", { json: { name: "Contributions" } })).id;
	await henrik.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_henrik-contributor" } });
	runner = await stack.startRunner(henrik, orgId);
	wsId = (await henrik.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Open source", runnerId: runner.runnerId } })).id;
	await until(async () => (await henrik.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(async () => {
	gh.stop();
	await stack.stop();
});

describe("a connected fork", () => {
	let repoId: string;

	test("is connected with what it was forked from, and contributes to it by default", async () => {
		const connected = await henrik.json<{ id: string; parent: string | null; pullsTo: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "henrik-contributor/atlas" } });
		expect(connected).toMatchObject({ parent: "upstream/atlas", pullsTo: "upstream/atlas" });
		repoId = connected.id;
		// A repository that is no fork cannot be pointed at a parent.
		const plain = await henrik.json<{ id: string; parent: string | null; pullsTo: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "upstream/atlas" } });
		expect(plain).toMatchObject({ parent: null, pullsTo: "upstream/atlas" });
		expect(await henrik.request(`/v1/orgs/${orgId}/repos/${plain.id}/pulls-to`, { method: "PUT", json: { parent: true } }).then((r) => r.status)).toBe(409);
	});

	test("pushes to the fork and opens, finds and reads its pull request on the parent", async () => {
		await henrik.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId } });
		await until(async () => (await henrik.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
		const account = runner.test.runner.account(wsId);
		const spec = await runner.test.runner.boxes.ensure(runner.test.runner.boxes.spec(account, null));
		mkdirSync(containerDir(account, "fix-typo"), { recursive: true });
		await runner.test.runner.gitOps.addWorktree(spec, repoDir(account, "atlas"), worktreeDir(account, "fix-typo", "atlas"), "ctr/fix-typo", "origin/main");

		const q = "scope=worktree&container=fix-typo&repo=atlas";
		const base = `/v1/workspaces/${wsId}`;
		await henrik.json(`${base}/fs/file?${q}&path=README.md`, { method: "PUT", json: { content: "# Atlas\n" } });
		await henrik.json(`${base}/git/commit?${q}`, { json: { message: "Fix the title" } });
		await henrik.json(`${base}/git/push?${q}`, { json: {} });
		expect(await gh.git("henrik-contributor/atlas", "log", "-1", "--format=%s", "ctr/fix-typo")).toBe("Fix the title");

		const pr = await henrik.json<{ number: number; url: string }>(`${base}/git/pr?${q}`, { json: { title: "Fix the title" } });
		expect(gh.pulls.at(-1)).toMatchObject({ repo: "upstream/atlas", head: "ctr/fix-typo", headRepo: "henrik-contributor/atlas", base: "main", author: "henrik-contributor" });
		expect(pr.url).toContain("/upstream/atlas/pull/");
		// Asked again, the one on the parent is returned, and it is found there by the fork owner's branch.
		expect((await henrik.json<{ number: number }>(`${base}/git/pr?${q}`, { json: { title: "Fix the title" } })).number).toBe(pr.number);
		expect(await henrik.json(`${base}/git/pr?${q}`)).toMatchObject({ pushed: true, pr: { number: pr.number, state: "open" }, mergeable: "mergeable" });
	}, 60_000);

	test("keeps its pull requests on the fork itself when switched off", async () => {
		expect(await henrik.json(`/v1/orgs/${orgId}/repos/${repoId}/pulls-to`, { method: "PUT", json: { parent: false } })).toMatchObject({ parent: "upstream/atlas", pullsTo: "henrik-contributor/atlas" });
		const q = "scope=worktree&container=fix-typo&repo=atlas";
		// The pull request on the parent is not this repository's any more: none is found on the fork.
		expect(await henrik.json(`/v1/workspaces/${wsId}/git/pr?${q}`)).toMatchObject({ pr: null, pushed: true });
		await henrik.json(`/v1/workspaces/${wsId}/git/pr?${q}`, { json: { title: "Fix the title" } });
		expect(gh.pulls.at(-1)).toMatchObject({ repo: "henrik-contributor/atlas", head: "ctr/fix-typo", base: "main" });
		expect(gh.pulls.at(-1)?.headRepo).toBeUndefined();
	});
});

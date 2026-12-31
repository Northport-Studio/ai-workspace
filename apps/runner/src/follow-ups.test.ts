/**
 * Deploy order and follow-up worktrees with a real API, a real runner and the stand-in GitHub: the merge queue merges a
 * project's pull requests in its order; a follow-up is based on the first branch, titled [n/m], rebased with a lease when
 * the first changes, and moved onto main when the first merges. Only the follow-up branch is ever rewritten.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, Container } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let atlasId: string;
let betaId: string;
let runner: Awaited<ReturnType<TestStack["startRunner"]>>;

const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const idle = async (chatId: string) => {
	const chat = await alex.json<Chat>(`/v1/chats/${chatId}`);
	return chat.status !== "running" && chat.queue.length === 0 && !chat.live;
};
const repoOf = (c: Container, slug: string) => c.repos.find((r) => r.slug === slug)!;
const worktree = (slug: string, repo: string) => `scope=worktree&container=${slug}&repo=${repo}`;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas", "northport/beta"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	await gh.addRepo("northport/beta", { files: { "README.md": "# beta\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Atlas", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	betaId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/beta" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: betaId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 20_000, "clones");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
}, 120_000);
afterAll(async () => {
	await stack.stop();
	gh.stop?.();
});

describe("deploy order", () => {
	test("the merge queue merges a project's pull requests in its order, not by name", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
			json: { title: "Two repos", instructions: "Two\n@@write atlas/a.md\na\n@@end\n@@write beta/b.md\nb\n@@end\n@@run cd atlas && git add -A && git commit -q -m a\n@@run cd beta && git add -A && git commit -q -m b", flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }, { repoId: betaId, mode: "worktree" }] },
		});
		await until(async () => (await container(made.id)).status === "done", 40_000, "the project to be done");
		// What `yard worktree order beta atlas` does in the box.
		await stack.api.deps.containers.setRepoOrder((await stack.api.deps.containers.byId(made.id))!, ["beta", "atlas"]);
		expect((await container(made.id)).repos.map((r) => [r.slug, r.deployOrder])).toEqual([["beta", 1], ["atlas", 2]]);
		await alex.json(`/v1/workspaces/${wsId}/merge-queue`, { json: { containerIds: [made.id] } });
		await until(async () => (await container(made.id)).repos.every((r) => r.pr?.state === "merged"), 40_000, "both to merge");
		const merged = gh.pulls.filter((p) => p.head.startsWith(made.slug) || p.title === "Two repos");
		const order = gh.merges.map((n) => merged.find((p) => p.number === n)?.repo);
		expect(order.filter(Boolean)).toEqual(["northport/beta", "northport/atlas"]);
	}, 120_000);
});

describe("follow-up worktrees", () => {
	let c: Container;
	let parentBranch: string;
	const followSlug = "atlas--f2";

	test("a follow-up is based on the first branch; pull requests say [1/2] and [2/2]", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
			json: { title: "Stack", instructions: "Stack\n@@write atlas/stack.md\none\n@@end\n@@run cd atlas && git add -A && git commit -q -m one", flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] },
		});
		await until(async () => (await container(made.id)).status === "done", 40_000, "the project to be done");
		c = await container(made.id);
		const parent = repoOf(c, "atlas");
		parentBranch = parent.branch;
		c = await alex.json<Container>(`/v1/containers/${c.id}/follow-ups`, { json: { linkId: parent.linkId } });
		const follow = repoOf(c, followSlug);
		expect(follow).toMatchObject({ base: `origin/${parentBranch}`, part: 2, followsId: parent.linkId, repoSlug: "atlas" });
		expect(repoOf(c, "atlas").part).toBe(1);
		// The first branch was pushed for it, and a second one cannot start from the same place.
		expect((await alex.request(`/v1/containers/${c.id}/follow-ups`, { json: { linkId: parent.linkId } })).status).toBe(409);

		const base = `/v1/workspaces/${wsId}`;
		await alex.json(`${base}/fs/file?${worktree(c.slug, followSlug)}&path=more.md`, { method: "PUT", json: { content: "two\n" } });
		await alex.json(`${base}/git/commit?${worktree(c.slug, followSlug)}`, { json: { message: "two" } });
		await alex.json(`/v1/containers/${c.id}/push`, { method: "POST", json: {} });
		c = await alex.json<Container>(`/v1/containers/${c.id}/prs`, { json: {} });
		const pulls = gh.pulls.filter((p) => p.head === parentBranch || p.head === follow.branch);
		expect(pulls.map((p) => p.title).sort()).toEqual(["[1/2] Stack", "[2/2] Stack"]);
		expect(pulls.find((p) => p.head === follow.branch)!.base).toBe(parentBranch);
	}, 120_000);

	test("when the first branch changes the follow-up is rebased and pushed with a lease; the first is not rewritten", async () => {
		const follow = repoOf(c, followSlug);
		const firstBefore = await gh.git("northport/atlas", "rev-parse", parentBranch);
		const base = `/v1/workspaces/${wsId}`;
		await alex.json(`${base}/fs/file?${worktree(c.slug, "atlas")}&path=extra.md`, { method: "PUT", json: { content: "extra\n" } });
		await alex.json(`${base}/git/commit?${worktree(c.slug, "atlas")}`, { json: { message: "extra" } });
		await alex.json(`${base}/git/push?${worktree(c.slug, "atlas")}`, { json: {} });
		const firstNow = await gh.git("northport/atlas", "rev-parse", parentBranch);
		expect(firstNow).not.toBe(firstBefore);
		await until(async () => {
			await container(c.id);
			return (await gh.git("northport/atlas", "merge-base", "--is-ancestor", firstNow, follow.branch).then(() => true, () => false));
		}, 30_000, "the follow-up to move");
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%s", follow.branch)).toBe("two");
		expect(await gh.git("northport/atlas", "rev-parse", parentBranch)).toBe(firstNow);
		expect((await alex.json<{ commits: unknown[] }>(`${base}/git/commits?${worktree(c.slug, followSlug)}&base=${parentBranch}`)).commits.length).toBe(1);
	}, 60_000);

	test("when the first merges the follow-up moves onto main, and its pull request goes there", async () => {
		const follow = repoOf(await container(c.id), followSlug);
		const parent = repoOf(await container(c.id), "atlas");
		await alex.json(`/v1/workspaces/${wsId}/git/pr/merge?${worktree(c.slug, "atlas")}`, { json: { method: "squash" } });
		await until(async () => repoOf(await container(c.id), followSlug).base === "origin/main", 30_000, "the follow-up's base to be main");
		expect(gh.pulls.find((p) => p.head === follow.branch)!.base).toBe("main");
		expect(parent.pr?.number).toBeTruthy();
		await gh.git("northport/atlas", "merge-base", "--is-ancestor", "main", follow.branch);
		expect(await idle(c.chatId!)).toBe(true);
	}, 60_000);

	test("files at a ref, committed-only changes and reverting a commit", async () => {
		const base = `/v1/workspaces/${wsId}`;
		const q = worktree(c.slug, followSlug);
		const branch = repoOf(await container(c.id), followSlug).branch;
		expect((await alex.json<{ text: string }>(`${base}/git/show?${q}&ref=${branch}&path=more.md`)).text).toBe("two\n");
		expect((await alex.json<{ exists: boolean }>(`${base}/git/show?${q}&ref=${branch}&path=nope.md`)).exists).toBe(false);
		await alex.json(`${base}/fs/file?${q}&path=uncommitted.md`, { method: "PUT", json: { content: "x\n" } });
		const committed = await alex.json<{ files: { path: string }[] }>(`${base}/git/diff-files?${q}&target=committed:origin/main`);
		expect(committed.files.map((f) => f.path)).toContain("more.md");
		expect(committed.files.map((f) => f.path)).not.toContain("uncommitted.md");
		await alex.json(`${base}/git/discard?${q}`, { json: { paths: ["uncommitted.md"] } });
		const log = await alex.json<{ commits: { sha: string; message: string }[] }>(`${base}/git/commits?${q}`);
		const reverted = await alex.json<{ sha: string }>(`${base}/git/revert?${q}`, { json: { sha: log.commits.find((m) => m.message === "two")!.sha } });
		expect(reverted.sha).toBeTruthy();
		expect((await alex.json<{ exists: boolean }>(`${base}/git/show?${q}&ref=${branch}&path=more.md`)).exists).toBe(false);
	}, 60_000);
});

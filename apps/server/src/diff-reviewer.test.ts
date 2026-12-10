/**
 * "Who reviews" with a real API, a real runner (process driver), the stand-in GitHub and the scripted agent: a turn of
 * the project's agent changes a file, the workspace's reviewer reads the diff in the project's box and leaves a comment
 * on the changed line, written as that agent, which the Changes tab lists among the project's diff threads; the
 * project's chat gets one line for it. A later turn that leaves the diff as it was is not reviewed again.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, CommentThread, Container, WorkspaceAgent } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let atlasId: string;
let reviewer: WorkspaceAgent;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Atlas", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 20_000, "clones");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
	reviewer = (await alex.json<{ agents: WorkspaceAgent[] }>(`/v1/workspaces/${wsId}/agents`)).agents.find((a) => a.provider === "fake")!;
	const settings = await alex.json<{ settings: { reviewerAgentId: string | null; askBefore: { kind: string }[] } }>(`/v1/workspaces/${wsId}/crew`, { method: "PATCH", json: { reviewerAgentId: reviewer.id } });
	expect(settings.settings.reviewerAgentId).toBe(reviewer.id);
	expect(settings.settings.askBefore.map((a) => a.kind)).toEqual(["delete-data", "secrets", "merge"]);
}, 120_000);
afterAll(async () => {
	await stack.stop();
	gh.stop?.();
});

describe("who reviews", () => {
	test("a turn that changes a file gets a line comment from the reviewer, in the diff's threads", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
			json: { title: "Greek", instructions: "Greek\n@@write atlas/list.md\nalpha\nbeta\n@@end\n@@run cd atlas && git add -A && git commit -q -m list", flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] },
		});
		let reviewed = made;
		await until(
			async () => {
				reviewed = await alex.json<Container>(`/v1/containers/${made.id}`);
				return !!reviewed.review && reviewed.review.state !== "reviewing";
			},
			60_000,
			"the review",
		);
		expect(reviewed.review).toMatchObject({ state: "done", agent: reviewer.name, agentId: reviewer.id, comments: 1, error: null });

		const { threads } = await alex.json<{ threads: CommentThread[] }>(`/v1/workspaces/${wsId}/comments?container=${reviewed.slug}`);
		expect(threads).toHaveLength(1);
		expect(threads[0]!.anchor).toEqual({ kind: "diff", repo: "atlas", path: "list.md", line: 1, side: "new", quote: "alpha" });
		expect(threads[0]!.comments[0]).toMatchObject({ author: { id: reviewer.id, name: reviewer.name }, body: "Check this line: “alpha”." });

		// One line in the project's chat; the request itself stays in the reviewer's own chat.
		const chat = await alex.json<Chat>(`/v1/chats/${reviewed.chatId}`);
		expect(chat.messages.some((m) => m.role === "system" && m.text.startsWith(`${reviewer.name} reviewed the diff: 1 comment on lines`))).toBe(true);
		expect(chat.messages.some((m) => m.text.includes("yard:diff-review"))).toBe(false);

		// A turn that leaves the diff as it was is not reviewed again.
		await alex.json(`/v1/chats/${reviewed.chatId}/messages`, { json: { text: "@@say Nothing to change." } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${reviewed.chatId}`)).messages.some((m) => m.role === "agent" && m.text === "Nothing to change."), 30_000, "the second turn");
		await Bun.sleep(1500);
		const after = await alex.json<Container>(`/v1/containers/${made.id}`);
		expect(after.review?.at).toBe(reviewed.review!.at);
		expect((await alex.json<{ threads: CommentThread[] }>(`/v1/workspaces/${wsId}/comments?container=${reviewed.slug}`)).threads).toHaveLength(1);
	}, 120_000);
});

/**
 * A project's agent works through the comments on its diff, with a real API, a real runner (process driver), the
 * stand-in GitHub and the scripted agent: a person comments on a line of the Changes tab and sends it, which records
 * the thread as sent to the agent; the agent runs `yard comments list` (the thread, its line, not outdated) and
 * `yard comments resolve <id> --note …`; the thread is then resolved by the agent, with its note as the agent's comment.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { AgentAccount, AgentLoginState, Chat, CommentThread, Container } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let c: Container;

/** The box's `yard`, as the scripted agent runs it from a shell (its `@@yard` splits arguments at spaces). */
const YARD = `bun ${join(import.meta.dir, "../../../docker/box/yard.ts")}`;
const LINES = ["alpha", "beta", "gamma", "delta"];
const threads = async () => (await alex.json<{ threads: CommentThread[] }>(`/v1/workspaces/${wsId}/comments?container=${c.slug}`)).threads;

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
	const atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 20_000, "clones");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
	const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
		json: { title: "Greek", instructions: `Greek\n@@write atlas/list.md\n${LINES.join("\n")}\n@@end\n@@run cd atlas && git add -A && git commit -q -m list`, flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] },
	});
	await until(async () => (await alex.json<Container>(`/v1/containers/${made.id}`)).status === "done", 40_000, "the project to be done");
	c = await alex.json<Container>(`/v1/containers/${made.id}`);
}, 120_000);
afterAll(async () => {
	await stack.stop();
	gh.stop?.();
});

describe("the agent reads and resolves diff comments", () => {
	test("sent from the Changes tab, listed with yard comments list, resolved with yard comments resolve", async () => {
		const started = await alex.json<CommentThread>(`/v1/workspaces/${wsId}/comments`, { json: { container: c.slug, anchor: { kind: "diff", repo: "atlas", path: "list.md", line: 2, side: "new", quote: "beta" }, body: "Capitalise this one." } });
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat?container=${c.id}`);
		const note = "Beta is capitalised now";
		const item = await alex.json<{ id: string }>(`/v1/chats/${chat.id}/messages`, {
			json: { text: `A review comment on the diff.\n@@yard comments list\n@@run cd atlas && sed -i s/^beta$/Beta/ list.md\n@@run ${YARD} comments resolve ${started.id} --note "${note}"`, commentThreads: [started.id] },
		});
		// Recorded as sent at once, with the chat and the message it went into.
		const sent = (await threads()).find((t) => t.id === started.id)!;
		expect(sent.sent).toMatchObject({ chatId: chat.id, messageId: item.id, by: { id: expect.any(String) } });
		expect(sent.resolved).toBe(false);

		await until(async () => (await threads()).find((t) => t.id === started.id)?.resolved === true, 60_000, "the agent to resolve the thread");
		const done = (await threads()).find((t) => t.id === started.id)!;
		expect(done.resolvedBy).toMatchObject({ agent: true, name: "Scripted agent (tests)" });
		expect(done.comments.map((m) => [m.author?.name, m.body])).toEqual([
			["Alex K", "Capitalise this one."],
			["Scripted agent (tests)", note],
		]);

		// What `yard comments list` printed in the chat: the thread, where it is, the line, who said what, not outdated.
		await until(async () => (await alex.json<Chat>(`/v1/chats/${chat.id}`)).status === "idle", 30_000, "the turn to end");
		const said = (await alex.json<Chat>(`/v1/chats/${chat.id}`)).messages.map((m) => m.text).join("\n");
		expect(said).toContain("yard comments list → exit 0");
		expect(said).toContain(`${started.id}  atlas  list.md:2 (line 2)  open`);
		expect(said).toContain("> beta");
		expect(said).toContain("Alex K: Capitalise this one.");
		expect(said).not.toContain("outdated");
	}, 120_000);

	test("a page the agent writes is a version under its name; a comment on it is listed and answered with yard comments", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat?container=${c.id}`);
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: "Write the report.\n@@write pages/report.html\n<!doctype html><title>Greek letters</title><p>Beta is capitalised.</p>\n@@end" } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${chat.id}`)).status === "idle", 30_000, "the turn to end");
		const { versions } = await alex.json<{ versions: { n: number; sha: string; author: string }[] }>(`/v1/containers/${c.id}/pages/versions?path=pages/report.html`);
		expect(versions).toHaveLength(1);
		expect(versions[0]!.author).toBe("Scripted agent (tests)");

		const started = await alex.json<CommentThread>(`/v1/workspaces/${wsId}/comments`, { json: { container: c.slug, anchor: { kind: "page", path: "pages/report.html", sha: versions[0]!.sha, x: 0.25, y: 0.1, quote: "Beta is capitalised." }, body: "@Scripted agent make it bold" } });
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: `A comment on pages/report.html.\n@@yard comments list\n@@run ${YARD} comments resolve ${started.id} --note "Bold now"`, commentThreads: [started.id] } });
		expect((await threads()).find((t) => t.id === started.id)?.sent).not.toBeNull();
		await until(async () => (await threads()).find((t) => t.id === started.id)?.resolved === true, 60_000, "the agent to resolve the page thread");
		await until(async () => (await alex.json<Chat>(`/v1/chats/${chat.id}`)).status === "idle", 30_000, "the turn to end");
		const said = (await alex.json<Chat>(`/v1/chats/${chat.id}`)).messages.map((m) => m.text).join("\n");
		expect(said).toContain(`${started.id}  page pages/report.html (v1) [pin at 25% across, 10% down]  open`);
		expect(said).toContain("> Beta is capitalised.");
		expect((await threads()).find((t) => t.id === started.id)!.comments.at(-1)?.body).toBe("Bold now");
	}, 120_000);
});

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, deleteBlocks, docIds, noteFragmentName, readBlocks, SPEC_FRAGMENT, updateBlock } from "@yard/shared/canvas";
import type { AgentAccount, AgentLimits, AgentLoginState, Chat, ChatMessage, ChatSummary, ChatUsage, Container, ContainerArchive, ContainerReport, Notification } from "@yard/shared/contract";
import { buildConflictPrompt } from "@yard/shared/chat";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { HubSocket, type HubEvent } from "@yard/shared/realtime";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { newId } from "@yard/shared";
import { seal, sealedAad } from "@yard/shared/vault";
import { git, type TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

const { bundleDigest } = (await import(join(import.meta.dir, "..", "..", "api", "src", "lib", "agents.ts"))) as typeof import("../../api/src/lib/agents.ts");

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let hannah: Person;
let mallory: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let atlasId: string;
let noteId: string;
const sockets: HubSocket[] = [];
const events: HubEvent[] = [];
/** Alex's hub connection: the workspace's channel and his own, and a chat's when a test follows one. */
let socket: HubSocket;
const alexEvents: HubEvent[] = [];

const rooms = () => stack.api.deps.rooms;
const workspaceDoc = <T>(read: Parameters<ReturnType<typeof rooms>["read"]>[2]) => rooms().read(docIds.workspace(wsId), runner.runnerId, read) as Promise<T>;
const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const say = (who: Person, chatId: string, text: string, extra: Record<string, unknown> = {}) => who.request(`/v1/chats/${chatId}/messages`, { json: { text, ...extra } });
const lastAgent = (chat: Chat): ChatMessage => chat.messages.filter((m) => m.role === "agent").at(-1)!;
/** Waits for the chat to settle after a turn, and returns it. */
async function settled(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, ms, "the turn to end");
	return chatOf(who, chatId);
}

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });

	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev");
	await mallory.json("/v1/orgs", { json: { name: "Elsewhere" } });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");

	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");

	noteId = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => {
		const note = addBlock(doc, { type: "note", x: 40, y: 60, title: "Bulk select", by: "Alex" });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\nSelect many assets at once.\n", "test");
		return note.id;
	});

	socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: alex.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	let ready = 0;
	socket.subscribe(`ws:${wsId}`, (e) => events.push(e), { onReady: () => ready++ });
	socket.subscribe(`user:${alex.id}`, (e) => alexEvents.push(e), { onReady: () => ready++ });
	await until(() => ready === 2, 5000, "subscribed");
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	gh.stop();
	await stack.stop();
});

describe("agent accounts", () => {
	let accountId: string;

	test("signing in runs on a runner: the URL comes out, the code goes in, the credentials are sealed", async () => {
		const { agents } = await alex.json<{ agents: { provider: string }[] }>("/v1/agent/catalog");
		expect(agents.map((a) => a.provider)).toEqual(["claude", "codex", "cursor", "fake"]);

		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		expect(account).toMatchObject({ provider: "fake", status: "pending", isActive: false });
		accountId = account.id;
		expect((await alex.request(`/v1/agent-accounts/${accountId}/active`, { method: "PUT" })).status).toBe(409);

		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`, { json: {} })).phase).toBe("starting");
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).url).toBe("https://claude.ai/oauth/authorize?code=true&client_id=fake&state=xyz");

		// A real database takes a moment to store the credentials, long enough for the end of the stream to arrive first.
		const secrets0 = stack.api.deps.secrets;
		const put = secrets0.put.bind(secrets0);
		secrets0.put = async (...args: Parameters<typeof put>) => {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return put(...args);
		};
		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein" } })).phase).toBe("verifying");
		await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "authorized");
		secrets0.put = put;
		expect((await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]).toMatchObject({ status: "active", isActive: true });
		// The browser was told as it happened.
		const phases = alexEvents.filter((e) => e.name === "agent.login").map((e) => (e.payload as AgentLoginState).phase);
		expect(phases).toEqual(expect.arrayContaining(["awaiting_code", "verifying", "authorized"]));
		// The runner closes the stream right after handing over the credentials; that must not read as a failure.
		expect(phases).not.toContain("error");
		// Nothing readable is stored: the runner sealed the sign-in for the org vault (decision 22), and the API keeps
		// only that envelope and its digest; the master-key store holds nothing for it.
		const secrets = await stack.api.deps.db.query.secret.findMany();
		expect(JSON.stringify(secrets)).not.toContain("fake-oauth-token");
		expect(secrets.some((s) => s.name === `agent:${accountId}`)).toBe(false);
		const copies = await stack.api.deps.sealed.copies("user", alex.id, `agent:${accountId}`);
		expect(copies).toHaveLength(1);
		expect(copies[0]!.envelope).toMatch(/^yv1\./);
		expect(copies[0]!.digest).toMatch(/^[0-9a-f]{64}$/);
		expect(JSON.stringify(copies)).not.toContain("fake-oauth-token");
	}, 90_000);

	test("an account knows who it is signed in as; signed in again as someone else it is refused and keeps its sign-in; it can be renamed", async () => {
		const account = (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts.find((a) => a.id === accountId)!;
		expect(account.email).toBe("fake@example.com");
		const before = (await stack.api.deps.sealed.copies("user", alex.id, `agent:${accountId}`))[0]!.digest;

		await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`, { json: {} });
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
		await alex.json(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein as sam" } });
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "error", 10_000, "refused");
		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).error).toBe("Signed in as sam@example.com, but this account is fake@example.com. Add it as a new account instead.");
		const after = (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts.find((a) => a.id === accountId)!;
		expect(after).toMatchObject({ status: "active", email: "fake@example.com" });
		expect((await stack.api.deps.sealed.copies("user", alex.id, `agent:${accountId}`))[0]!.digest).toBe(before);

		// Its own name, for settings and the usage popover; not an empty one, and not someone else's account.
		expect((await alex.json<AgentAccount>(`/v1/agent-accounts/${accountId}`, { method: "PATCH", json: { label: "Work" } })).label).toBe("Work");
		expect((await alex.request(`/v1/agent-accounts/${accountId}`, { method: "PATCH", json: { label: "  " } })).status).toBe(400);
		await alex.json(`/v1/agent-accounts/${accountId}`, { method: "PATCH", json: { label: account.label } });
	}, 60_000);

	test("an API key is an account too: ready at once, sealed, and handed to the turn instead of a sign-in", async () => {
		const key = "sk-ant-api03-not-a-real-key-0123456789";
		// The browser seals the key for each vault of the person's orgs; the API never sees it.
		const mine = await alex.json<{ userId: string; vaults: { id: string; publicKey: string }[] }>("/v1/me/vaults");
		expect(mine.vaults).toHaveLength(1);
		const sealedApiKey = await Promise.all(
			mine.vaults.map(async (v) => {
				const id = newId("sec");
				return { vaultId: v.id, id, sealed: await seal({ id: v.id, publicKey: v.publicKey }, key, sealedAad("user", mine.userId, id)) };
			}),
		);
		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "claude", sealedApiKey } });
		expect(account).toMatchObject({ provider: "claude", auth: "api_key", status: "active", isActive: true, label: "Claude API key" });
		expect(JSON.stringify(account)).not.toContain(key);
		expect(JSON.stringify(await stack.api.deps.db.query.secret.findMany())).not.toContain(key);
		const resolved = await stack.api.deps.agents.resolve(alex.id, { provider: "claude" });
		expect(resolved).toMatchObject({ provider: "claude", sealed: { kind: "apiKey" } });
		expect(resolved.apiKey).toBeUndefined();
		expect(resolved.credentials).toBeUndefined();
		// What a turn on the workspace's runner gets: the envelope for the org's vault, which only that runner opens.
		const params = await stack.api.deps.agents.turnSecretsIn(resolved, alex.id, wsId, runner.runnerId);
		expect(params.apiKey).toBeUndefined();
		expect(await runner.test.runner.vault.open(params.sealedApiKey!.sealed, params.sealedApiKey!.aad)).toBe(key);
		// There is nothing to sign in, and a key with a space in it is not a key.
		expect((await alex.request(`/v1/agent-accounts/${account.id}/login`, { json: {} })).status).toBe(409);
		expect((await alex.request("/v1/agent-accounts", { json: { provider: "codex", apiKey: "has a space in it, clearly" } })).status).toBe(400);
		expect((await mallory.request(`/v1/agent-accounts/${account.id}`, { method: "DELETE" })).status).toBe(404);
		expect((await alex.request(`/v1/agent-accounts/${account.id}`, { method: "DELETE" })).status).toBe(200);
		await expect(stack.api.deps.agents.resolve(alex.id, { provider: "claude" })).rejects.toThrow();
	});

	test("accounts are private to their owner; a sign-in can be abandoned", async () => {
		expect((await mallory.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts).toEqual([]);
		expect((await mallory.request(`/v1/agent-accounts/${accountId}/login`)).status).toBe(404);
		expect((await mallory.request(`/v1/agent-accounts/${accountId}`, { method: "DELETE" })).status).toBe(404);
		expect((await mallory.request(`/v1/agent-accounts/${accountId}/login`, { json: {} })).status).toBe(404);
		// Mallory's org has no runner, so there is nowhere to run a sign-in.
		const hers = await mallory.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		const refused = await mallory.request(`/v1/agent-accounts/${hers.id}/login`, { json: {} });
		expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "no_runner_online"]);
		expect((await mallory.request(`/v1/agent-accounts/${hers.id}/login`, { json: { runnerId: runner.runnerId } })).status).toBe(404);

		const second = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake", label: "Work" } });
		await alex.json(`/v1/agent-accounts/${second.id}/login`, { json: {} });
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${second.id}/login`)).phase === "awaiting_code", 10_000);
		await alex.json(`/v1/agent-accounts/${second.id}/login/cancel`, { method: "POST" });
		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${second.id}/login`)).phase).toBe("none");
		expect((await alex.request(`/v1/agent-accounts/${second.id}/login/code`, { json: { code: "letmein" } })).status).toBe(409);
		await alex.json(`/v1/agent-accounts/${second.id}`, { method: "DELETE" });
		expect((await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts).toHaveLength(1);
	});
});

describe("the workspace chat", () => {
	let chatId: string;

	test("a message runs a turn in the workspace box: the reply streams, files it writes become blocks", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		expect(chat).toMatchObject({ status: "idle", messages: [], queue: [], live: null, containerId: null });
		chatId = chat.id;
		events.length = 0;
		// The chat's own events (its text included) are on its channel; the workspace's carries notices only.
		const own: HubEvent[] = [];
		let joined = false;
		socket.subscribe(`chat:${chatId}`, (e) => own.push(e), { onReady: () => (joined = true) });
		await until(() => joined, 5000, "the chat's channel");

		// Sign-ins are sealed for the org vault (decision 22): the envelope changes when refreshed tokens come back.
		const sealedSignIn = async () => (await stack.api.deps.db.query.sealedSecret.findMany()).find((s) => s.name.startsWith("agent:") && s.digest)!.envelope;
		const before = await sealedSignIn();
		const sent = await say(alex, chatId, "@@signedin\n@@say Summarising the note.\n@@write canvas/summary.md\n# Summary\n\nAll good.\n@@end\n@@say Done.", { contextBlockIds: [noteId] });
		expect(sent.status).toBe(200);
		const after = await settled(alex, chatId);

		expect(after.messages.map((m) => m.role)).toEqual(["user", "agent"]);
		expect(after.messages[0]).toMatchObject({ author: { id: alex.id, name: "Alex K" }, context: [{ id: noteId, type: "note", title: "Bulk select" }] });
		const reply = after.messages[1]!;
		expect(reply.text).toBe("Summarising the note.\n\nDone.");
		expect(reply.agent).toEqual({ provider: "fake", model: "scripted" });
		expect(reply.activity).toContainEqual(expect.objectContaining({ kind: "edit", label: "Wrote summary.md", done: true, ok: true }));
		expect(reply.error).toBeNull();

		// What a browser saw: the same text, piece by piece, on the chat's channel; the workspace's heard the status only.
		const names = own.map((e) => e.name);
		expect(names).toEqual(expect.arrayContaining(["chat.queue", "chat.message", "chat.status", "chat.delta"]));
		const streamed = own.filter((e) => e.name === "chat.delta" && (e.payload as { kind: string }).kind === "text").map((e) => (e.payload as { text: string }).text).join("");
		expect(streamed).toBe(reply.text);
		expect(own.filter((e) => e.name === "chat.status").map((e) => (e.payload as { status: string }).status)).toEqual(["running", "idle"]);
		expect(events.filter((e) => e.name === "chat.status").map((e) => (e.payload as { status: string }).status)).toEqual(["running", "idle"]);
		expect(events.some((e) => e.name === "chat.delta" || e.name === "chat.queue")).toBe(false);

		// The note the agent wrote is on the canvas, and the tokens the CLI refreshed were stored for next time.
		await until(async () => (await workspaceDoc<boolean>((doc) => readBlocks(doc).some((b) => b.type === "note" && b.file === "canvas/summary.md"))), 8000, "the new note");
		await until(async () => (await sealedSignIn()) !== before, 8000, "the refreshed sign-in, sealed");
	}, 90_000);

	test("the prompt tells the agent where it is and what was selected", async () => {
		await say(alex, chatId, "@@run printf '%s' \"$YARD_TURN\" > /dev/null\n@@say ok", { contextBlockIds: [noteId] });
		const after = await settled(alex, chatId);
		expect(lastAgent(after).text).toBe("ok");
		// The earlier exchange is carried as quoted history, not re-run as instructions.
		expect(after.messages.filter((m) => m.role === "agent")).toHaveLength(2);
		expect(await workspaceDoc<number>((doc) => readBlocks(doc).filter((b) => b.type === "note" && b.file === "canvas/summary.md").length)).toBe(1);
	});

	test("messages sent while the agent is busy wait in a queue; Stop ends the turn", async () => {
		await say(alex, chatId, "@@say working\n@@sleep 20000\n@@say never");
		await until(async () => !!(await chatOf(alex, chatId)).live?.text.includes("working"), 10_000, "streaming");
		const queuedA = (await (await say(alex, chatId, "@@say first")).json()) as { id: string };
		const queuedB = (await (await say(alex, chatId, "@@say second")).json()) as { id: string };
		const busy = await chatOf(hannah, chatId);
		expect(busy.status).toBe("running");
		expect(busy.queue.map((q) => q.author.name)).toEqual(["Alex K", "Alex K"]);
		// Only the chat's owner writes in it: someone else who may edit is refused, and nothing is queued for her.
		const refused = await say(hannah, chatId, "@@say from hannah");
		expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "not_your_chat"]);
		expect((await chatOf(alex, chatId)).queue.map((q) => q.author.name)).toEqual(["Alex K", "Alex K"]);
		// Yard still queues a message from someone else into it (as `yard project message` does for another project's
		// agent, in the sender's name): it waits in the queue like any other.
		const row = (await stack.api.deps.chats.byId(chatId))!;
		const sender = { id: hannah.id, name: "Hannah Lee", email: "hannah@northport.dev" };
		const theirs = await stack.api.deps.chats.send(row, sender, { text: "@@say from hannah" });
		expect((await chatOf(alex, chatId)).queue.map((q) => q.author.name)).toEqual(["Alex K", "Alex K", "Hannah Lee"]);
		// People take back their own messages, not each other's.
		expect((await hannah.request(`/v1/chats/${chatId}/queue/${queuedB.id}`, { method: "DELETE" })).status).toBe(404);
		expect((await hannah.request(`/v1/chats/${chatId}/queue/${theirs.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await alex.request(`/v1/chats/${chatId}/queue/${queuedA.id}`, { method: "DELETE" })).status).toBe(200);

		const startedAt = Date.now();
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/cancel`, { method: "POST" })).toEqual({ stopped: true });
		const after = await settled(alex, chatId);
		expect(Date.now() - startedAt).toBeLessThan(8000);
		const agentReplies = after.messages.filter((m) => m.role === "agent").slice(-2);
		expect(agentReplies[0]).toMatchObject({ text: "working", cancelled: true, error: null });
		expect(agentReplies[1]!.text).toBe("second");
		expect(after.messages.some((m) => m.text.includes("from hannah") || m.text === "@@say first")).toBe(false);
	}, 90_000);

	test("a waiting message is edited in place: it keeps its place, the turn gets the new words, and once taken it can no longer be edited", async () => {
		const editQueued = (who: Person, item: string, text: string) => who.request(`/v1/chats/${chatId}/queue/${item}`, { method: "PATCH", json: { text } });
		await say(alex, chatId, "@@say busy\n@@sleep 20000\n@@say never");
		await until(async () => !!(await chatOf(alex, chatId)).live?.text.includes("busy"), 10_000, "streaming");
		const first = (await (await say(alex, chatId, "@@say as first written")).json()) as { id: string };
		const second = (await (await say(alex, chatId, "@@say second in line")).json()) as { id: string };
		// Someone else's message is not theirs to edit, nor anyone's outside the organization.
		expect((await editQueued(hannah, first.id, "@@say hannah's words")).status).toBe(404);
		expect((await editQueued(mallory, first.id, "@@say mallory's words")).status).toBe(404);
		const edited = await editQueued(alex, first.id, "@@say as edited");
		expect(edited.status).toBe(200);
		expect(((await edited.json()) as { text: string }).text).toBe("@@say as edited");
		// It kept its place.
		expect((await chatOf(alex, chatId)).queue.map((q) => [q.id, q.text])).toEqual([
			[first.id, "@@say as edited"],
			[second.id, "@@say second in line"],
		]);

		await alex.json(`/v1/chats/${chatId}/cancel`, { method: "POST" });
		await until(async () => (await chatOf(alex, chatId)).queue.length === 0, 30_000, "the queue drained");
		const after = await settled(alex, chatId);
		const replies = after.messages.filter((m) => m.role === "agent").slice(-2).map((m) => m.text);
		expect(replies).toEqual(["as edited", "second in line"]);
		expect(after.messages.some((m) => m.text.includes("as first written"))).toBe(false);
		// Taken by its turn: too late to edit.
		const late = await editQueued(alex, first.id, "@@say too late");
		expect([late.status, ((await late.json()) as { code: string }).code]).toEqual([409, "queue_item_taken"]);
	}, 90_000);

	test("Clear all takes back the waiting messages; a member cannot clear someone else's", async () => {
		await say(alex, chatId, "@@say busy\n@@sleep 20000\n@@say never");
		await until(async () => !!(await chatOf(alex, chatId)).live?.text.includes("busy"), 10_000, "streaming");
		await say(alex, chatId, "@@say cleared one");
		await say(alex, chatId, "@@say cleared two");
		expect(await hannah.json<unknown>(`/v1/chats/${chatId}/queue`, { method: "DELETE" })).toEqual({ removed: 0 });
		expect((await chatOf(alex, chatId)).queue).toHaveLength(2);
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/queue`, { method: "DELETE" })).toEqual({ removed: 2 });
		expect((await chatOf(hannah, chatId)).queue).toEqual([]);

		// The running turn is untouched, and nothing runs after it.
		expect((await chatOf(alex, chatId)).status).toBe("running");
		await alex.json(`/v1/chats/${chatId}/cancel`, { method: "POST" });
		const after = await settled(alex, chatId);
		expect(after.messages.some((m) => m.text.startsWith("cleared") || m.text.startsWith("@@say cleared"))).toBe(false);
	}, 90_000);

	test("subagents: listed while they run, their work kept out of the reply, one stopped while the turn goes on", async () => {
		await say(alex, chatId, "@@say Handing off.\n@@subagent Count files | 200\n@@subagent Slow count | 20000\n@@say Carried on.");
		// The live snapshot (what a reload draws) lists them.
		let live: Chat["live"] = null;
		await until(async () => !!(live = (await chatOf(alex, chatId)).live)?.subagents.some((s) => s.description === "Slow count" && s.canStop), 10_000, "the second subagent");
		const slow = live!.subagents.find((s) => s.description === "Slow count")!;
		expect(live!.subagents.find((s) => s.description === "Count files")).toMatchObject({ status: "completed", agentType: "general-purpose", canStop: false, text: "Working on: Count files.\n\nCount files: finished" });
		expect(live!.text).not.toContain("Working on");

		// Nobody outside the workspace can, and a subagent that is unknown or done is not stopped.
		expect((await mallory.request(`/v1/chats/${chatId}/subagents/${slow.id}/stop`, { method: "POST" })).status).toBe(404);
		const done = live!.subagents.find((s) => s.description === "Count files")!;
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/subagents/${done.id}/stop`, { method: "POST" })).toEqual({ stopped: false });
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/subagents/toolu_unknown/stop`, { method: "POST" })).toEqual({ stopped: false });

		const startedAt = Date.now();
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/subagents/${slow.id}/stop`, { method: "POST" })).toEqual({ stopped: true });
		const after = await settled(alex, chatId);
		expect(Date.now() - startedAt).toBeLessThan(8000);
		const reply = lastAgent(after);
		expect(reply).toMatchObject({ text: "Handing off.\n\nThe subagent says: Count files: finished.\n\nThe subagent says: Slow count was stopped.\n\nCarried on.", cancelled: false, error: null });
		// Kept with the message: each subagent with its own steps.
		expect(reply.subagents.map((s) => [s.description, s.status, s.canStop])).toEqual([["Count files", "completed", false], ["Slow count", "stopped", false]]);
		expect(reply.subagents.every((s) => s.endedAt)).toBe(true);
		expect(reply.activity.filter((a) => a.parent === slow.id)).toEqual([expect.objectContaining({ kind: "run", done: true })]);
		expect(reply.activity.filter((a) => !a.parent).map((a) => a.label)).toEqual(["Delegated: Count files", "Delegated: Slow count"]);
		// Finished: nothing left to stop.
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/subagents/${slow.id}/stop`, { method: "POST" })).toEqual({ stopped: false });
	}, 90_000);

	test("a queued message steered into the running turn: it leaves the queue, the reply splits around it, and the agent answers it", async () => {
		const steer = (who: Person, item: string) => who.request(`/v1/chats/${chatId}/queue/${item}/steer`, { method: "POST" });
		const chats = stack.api.deps.chats as unknown as { live: Map<string, { agent: { provider: string } | null; runnerVersion: string | null; stream: { write(chunk: unknown): void } | null }>; onEvent(turn: unknown, event: unknown): Promise<void> };
		const before = (await chatOf(alex, chatId)).messages.length;
		await say(alex, chatId, "@@say working\n@@sleep 4000\n@@say end");
		await until(async () => !!(await chatOf(alex, chatId)).live?.text.includes("working"), 10_000, "streaming");
		expect((await chatOf(alex, chatId)).live?.canSteer).toBe(true);
		const item = ((await (await say(alex, chatId, "Also check the README.")).json()) as { id: string }).id;

		// As with taking a message back: not someone else's, and nothing from outside the organization.
		expect((await steer(hannah, item)).status).toBe(404);
		expect((await steer(mallory, item)).status).toBe(404);
		// Agents that take no messages while they work, and runners too old to pass one in, are refused.
		const turn = chats.live.get(chatId)!;
		for (const [patch, undo] of [
			[() => (turn.agent!.provider = "codex"), () => (turn.agent!.provider = "fake")],
			[() => (turn.runnerVersion = "0.14.0"), () => (turn.runnerVersion = stack.api.deps.links.version(runner.runnerId))],
		] as const) {
			patch();
			const refused = await steer(alex, item);
			expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "cannot_steer"]);
			expect((await chatOf(alex, chatId)).live?.canSteer).toBe(false);
			undo();
		}
		// The runner could not take it now: it stays queued.
		const stream = turn.stream!;
		const write = stream.write.bind(stream);
		stream.write = (chunk) => {
			const c = chunk as { type: string; id: string };
			if (c.type === "user_message") void chats.onEvent(turn, { type: "steered", id: c.id, ok: false });
			else write(chunk);
		};
		expect(await alex.json<unknown>(`/v1/chats/${chatId}/queue/${item}/steer`, { method: "POST" })).toEqual({ steered: false });
		stream.write = write;
		expect((await chatOf(alex, chatId)).queue.map((q) => q.id)).toEqual([item]);

		expect(await alex.json<unknown>(`/v1/chats/${chatId}/queue/${item}/steer`, { method: "POST" })).toEqual({ steered: true });
		const during = await chatOf(alex, chatId);
		expect(during.status).toBe("running");
		expect(during.queue).toEqual([]);
		expect(during.messages.slice(before).map((m) => [m.role, m.text, !!m.steered, !!m.continued])).toEqual([
			["user", "@@say working\n@@sleep 4000\n@@say end", false, false],
			["agent", "working", false, true],
			["user", "Also check the README.", true, false],
		]);
		expect(during.live?.text).toBe("");
		// Gone from the queue: it cannot be steered twice.
		expect((await steer(alex, item)).status).toBe(404);

		const after = await settled(alex, chatId);
		expect(after.messages.slice(before).map((m) => m.role)).toEqual(["user", "agent", "user", "agent"]);
		expect(lastAgent(after)).toMatchObject({ text: "end\n\nSteered: Also check the README.", error: null, cancelled: false });
	}, 90_000);

	test("a turn waiting in the runner's queue cannot be steered; its messages stay queued", async () => {
		runner.test.runner.load.force({ cpuPercent: 97, memPercent: 40 });
		try {
			await say(alex, chatId, "@@say held");
			await until(async () => (await chatOf(alex, chatId)).live?.queuedPosition === 1, 10_000, "held for load");
			const item = ((await (await say(alex, chatId, "@@say next")).json()) as { id: string }).id;
			expect((await chatOf(alex, chatId)).live?.canSteer).toBe(false);
			const refused = await alex.request(`/v1/chats/${chatId}/queue/${item}/steer`, { method: "POST" });
			expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "cannot_steer"]);
		} finally {
			runner.test.runner.load.force({ cpuPercent: 20, memPercent: 40 });
		}
		await until(async () => lastAgent(await chatOf(alex, chatId)).text === "next", 20_000, "both ran");
		await settled(alex, chatId);
	}, 90_000);

	test("a question from the agent puts the chat in 'awaiting input'", async () => {
		await say(alex, chatId, "@@ask Which table holds assets?|assets|files");
		const after = await settled(alex, chatId);
		expect(after.status).toBe("awaiting_input");
		expect(lastAgent(after).questions).toEqual([{ id: "q1", question: "Which table holds assets?", type: "choice", options: ["assets", "files"] }]);
		await say(alex, chatId, "**Which table holds assets?**\nassets\n@@say Thanks.");
		expect((await settled(alex, chatId)).status).toBe("idle");
	});

	test("viewers read but cannot send or stop; other organizations see nothing", async () => {
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		expect((await chatOf(hannah, chatId)).messages.length).toBeGreaterThan(0);
		expect((await say(hannah, chatId, "hi")).status).toBe(403);
		expect((await hannah.request(`/v1/chats/${chatId}/cancel`, { method: "POST" })).status).toBe(403);
		expect((await hannah.request(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "x" } })).status).toBe(403);

		for (const res of [await mallory.request(`/v1/chats/${chatId}`), await say(mallory, chatId, "hi"), await mallory.request(`/v1/chats/${chatId}/messages?before=5`), await mallory.request(`/v1/workspaces/${wsId}/chat`), await mallory.request(`/v1/workspaces/${wsId}/containers`)]) {
			expect(res.status).toBe(404);
		}
		expect((await say(alex, "cht_doesnotexist0000000000000", "hi")).status).toBe(404);
	});

	test("asking for an agent you have not connected is refused up front", async () => {
		const res = await say(alex, chatId, "hello", { provider: "claude" });
		expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([412, "agent_not_connected"]);
		expect((await chatOf(alex, chatId)).queue).toEqual([]);
	});
});

describe("containers", () => {
	let first: Container;
	let home: string;
	const dir = (slug: string) => join(home, slug);

	test("Create spec makes the container, links the selection, and the agent drafts spec.md", async () => {
		home = (await runner.test.call("workspace.provision", { workspaceId: wsId, orgId })).home;
		events.length = 0;
		const created = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, {
			json: { title: "Bulk select", instructions: "Add bulk select to the asset grid. People pick many assets and act on them at once.", blockIds: [noteId, "blk_missing"], repos: [{ repoId: atlasId, mode: "worktree" }] },
		});
		expect(created).toMatchObject({ slug: "bulk-select", title: "Bulk select", status: "creating", createdBy: { id: alex.id } });
		expect(created.repos).toMatchObject([{ slug: "atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main", pr: null }]);

		// It is not a block on the workspace canvas (the sidebar lists it); what it links is kept on the project.
		const blocks = await workspaceDoc<ReturnType<typeof readBlocks>>((doc) => readBlocks(doc));
		expect(blocks.some((b) => b.type === "container")).toBe(false);
		expect(created).toMatchObject({ blockId: null, links: [noteId] });
		// The conversation is not put on the canvas by itself; exporting it places one chat-log block, once.
		expect(blocks.some((b) => b.type === "chatlog")).toBe(false);
		const exported = await alex.json<Container>(`/v1/containers/${created.id}/chat-log-block`, { method: "POST" });
		expect(exported.chatLogBlockId).toBeTruthy();
		expect((await alex.json<Container>(`/v1/containers/${created.id}/chat-log-block`, { method: "POST" })).chatLogBlockId).toBe(exported.chatLogBlockId);
		expect((await workspaceDoc<ReturnType<typeof readBlocks>>((doc) => readBlocks(doc))).filter((b) => b.type === "chatlog" && b.containerId === created.id).length).toBe(1);

		await until(async () => (await container(created.id)).status === "draft", 30_000, "the spec draft");
		first = await container(created.id);
		expect(first).toMatchObject({ status: "draft", agentState: "idle", error: null, criteria: { done: 0, total: 3 } });
		const spec = await rooms().read(docIds.container(wsId, "bulk-select"), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		expect(spec).toContain("## Acceptance criteria");
		expect(spec).toContain("NOTE “Bulk select”");

		const chat = await chatOf(alex, first.chatId);
		expect(chat.containerId).toBe(first.id);
		expect(chat.messages.map((m) => m.role)).toEqual(["user", "agent"]);
		expect(chat.messages[0]!.text).toStartWith("Add bulk select to the asset grid.");
		expect(events.filter((e) => e.name === "container.status").map((e) => (e.payload as { status: string }).status)).toEqual(expect.arrayContaining(["creating", "draft"]));

		// Nobody had the chat open: the workspace's own events said what the agent was doing, and when it began
		// writing spec.md. Once the turn is over nothing is "being done" any more.
		const lines = events.filter((e) => e.name === "container.status").map((e) => (e.payload as { activity?: { text: string; writingSpec: boolean } | null }).activity).filter((a) => !!a);
		expect(lines.some((a) => a!.writingSpec && /spec\.md/.test(a!.text))).toBe(true);
		expect(first.activity ?? null).toBeNull();

		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.map((c) => c.slug)).toEqual(["bulk-select"]);
		expect((await alex.json<Container>(`/v1/workspaces/${wsId}/containers/by-slug/bulk-select`)).id).toBe(first.id);
		expect((await alex.json<{ containerCount: number }>(`/v1/workspaces/${wsId}`)).containerCount).toBe(1);
		// On the runner: its own directory with a worktree on its own branch.
		expect(await git(join(dir("bulk-select"), "atlas"), "branch", "--show-current")).toBe("ctr/bulk-select");
	}, 90_000);

	test("only the stage changes that exist are allowed, and only for people who can edit", async () => {
		// A draft can be marked done (a project worked on through chat only), but not by someone who can only read.
		expect((await hannah.request(`/v1/containers/${first.id}/done`, { method: "POST" })).status).toBe(403);
		expect(await container(first.id)).toMatchObject({ status: "draft" });
		expect((await hannah.request(`/v1/containers/${first.id}/start`, { json: {} })).status).toBe(403);
		expect((await hannah.request(`/v1/containers/${first.id}`, { method: "DELETE" })).status).toBe(403);
		expect((await hannah.json<Container>(`/v1/containers/${first.id}`)).slug).toBe("bulk-select");
		for (const res of [await mallory.request(`/v1/containers/${first.id}`), await mallory.request(`/v1/containers/${first.id}/start`, { json: {} }), await mallory.request(`/v1/containers/${first.id}`, { method: "DELETE" }), await mallory.request(`/v1/chats/${first.chatId}`)]) {
			expect(res.status).toBe(404);
		}
		// A repository a container works in cannot be pulled out from under it.
		const unmount = await alex.request(`/v1/workspaces/${wsId}/repos/${atlasId}`, { method: "DELETE" });
		expect([unmount.status, ((await unmount.json()) as { code: string }).code]).toEqual([409, "repo_in_use"]);
		// Its last block leaving the workspace's documents does not take it either: while one shows it, and while a project works in it.
		const release = () => alex.json<{ released: boolean; kept: string | null }>(`/v1/workspaces/${wsId}/repos/${atlasId}/release`, { method: "POST" });
		const shown = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => addBlock(doc, { type: "repo", x: 900, y: 900, title: "northport/atlas", repoId: atlasId, slug: "atlas", branch: "main", highlights: [] }).id);
		expect(await release()).toMatchObject({ released: false, kept: "on_canvas" });
		await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => deleteBlocks(doc, [shown]));
		expect(await release()).toMatchObject({ released: false, kept: "in_use" });
		expect((await alex.json<{ repos: { repo: { id: string } }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.map((r) => r.repo.id)).toContain(atlasId);
	});

	test("blocks can be linked later; container edits stay local until synced back", async () => {
		const extra = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => addBlock(doc, { type: "link", x: 0, y: 300, title: "Support thread", url: "https://support.northport.dev/t/4471" }).id);
		expect(await alex.json<unknown>(`/v1/containers/${first.id}/links`, { json: { blockIds: [extra] } })).toEqual({ copied: 1 });
		const ctrDoc = docIds.container(wsId, "bulk-select");
		await until(async () => (await rooms().read(ctrDoc, runner.runnerId, (doc) => readBlocks(doc).some((b) => b.id === extra))), 5000, "the linked card");
		expect((await container(first.id)).links).toEqual([noteId, extra]);

		await rooms().edit(ctrDoc, runner.runnerId, (doc) => {
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(noteId)), "# Bulk select\n\nSelect many assets at once, with Undo.\n", "test");
			updateBlock(doc, noteId, { localEdit: true });
		});
		const workspaceNote = () => workspaceDoc<string>((doc) => fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(noteId))));
		expect(await workspaceNote()).not.toContain("with Undo");
		expect(await alex.json<unknown>(`/v1/containers/${first.id}/sync-back`, { json: { blockIds: [noteId] } })).toEqual({ copied: 1, merged: 0, conflicts: [] });
		await until(async () => (await workspaceNote()).includes("with Undo"), 5000, "the synced note");

		await alex.json(`/v1/containers/${first.id}/links/${extra}`, { method: "DELETE" });
		await until(async () => !(await rooms().read(ctrDoc, runner.runnerId, (doc) => readBlocks(doc).some((b) => b.id === extra))), 5000, "the card to go");
		expect((await container(first.id)).links).toEqual([noteId]);

		// Deleting the linked copy on the project's own canvas unlinks it: the workspace stops counting it.
		await alex.json<unknown>(`/v1/containers/${first.id}/links`, { json: { blockIds: [extra] } });
		await until(async () => (await rooms().read(ctrDoc, runner.runnerId, (doc) => readBlocks(doc).some((b) => b.id === extra))), 5000, "the card again");
		await rooms().edit(ctrDoc, runner.runnerId, (doc) => deleteBlocks(doc, [extra]));
		await until(async () => !(await container(first.id)).links.includes(extra), 8000, "the link to go");
		expect((await container(first.id)).links).toEqual([noteId]);

		// A project made by an older version still has a frame on the canvas holding its links: reading it moves
		// the links onto the project and takes the frame away.
		const frame = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => addBlock(doc, { type: "container", x: 900, y: 900, title: "Bulk select", containerId: first.id, slug: "bulk-select", links: [extra] }).id);
		await (stack.api.deps.containers as unknown as { set(id: string, values: { blockId: string }): Promise<unknown> }).set(first.id, { blockId: frame });
		const listed = (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.find((c) => c.id === first.id)!;
		expect(listed).toMatchObject({ blockId: null, links: [noteId, extra] });
		expect(await workspaceDoc<boolean>((doc) => readBlocks(doc).some((b) => b.type === "container"))).toBe(false);
		await alex.json(`/v1/containers/${first.id}/links/${extra}`, { method: "DELETE" }).catch(() => {});
	});

	test("Work: the agent implements the spec, its plan is shown, and the starter is told when it is done", async () => {
		events.length = 0;
		// A progress file edited by hand (in a terminal) reaches the project and everyone watching, without a turn.
		writeFileSync(join(dir("bulk-select"), ".yard", "progress.md"), "---\nstate: blocked\nlast_action: Which grid?\n---\n- [x] 1. Read the spec\n- [!] 2. Pick the grid\n");
		await until(() => events.some((e) => e.name === "container.progress"), 8000, "the progress event");
		expect((events.find((e) => e.name === "container.progress")!.payload as { progress: { state: string } }).progress.state).toBe("blocked");
		expect((await container(first.id)).progress).toMatchObject({ state: "blocked", lastAction: "Which grid?", phases: [{ title: null, steps: [{ status: "done" }, { status: "blocked" }] }] });

		const started = await alex.json<Container>(`/v1/containers/${first.id}/start`, { json: {} });
		expect(started).toMatchObject({ status: "ready", agentState: "running", plan: [] });
		// Unlike the CLI's to-do list, starting a new turn does not clear it: the agent continues from it.
		expect(started.progress?.state).toBe("blocked");
		expect((await alex.request(`/v1/containers/${first.id}/start`, { json: {} })).status).toBe(409);

		await until(async () => (await container(first.id)).status === "done", 40_000, "the work to finish");
		const done = await container(first.id);
		expect(done).toMatchObject({ status: "done", agentState: "idle", criteria: { done: 3, total: 3 } });
		// It ticked each criterion as it went, through `yard criteria tick`: Yard keeps every tick with the worktree's commit.
		expect(done.criteria.ticks).toHaveLength(3);
		for (const tick of done.criteria.ticks) expect(tick.commits.atlas).toMatch(/^[0-9a-f]{40}$/);
		expect(done.plan.length).toBeGreaterThan(3);
		expect(done.plan.every((t) => t.status === "completed")).toBe(true);
		expect(done.repos[0]).toMatchObject({ commits: 1, dirty: 0, pushed: false, unpushed: 1 });
		expect(done.additions).toBeGreaterThan(0);
		expect(events.some((e) => e.name === "container.plan")).toBe(true);
		// The scripted agent kept a phased progress file and committed once, at the end of the phase that changed code.
		expect(done.progress).toMatchObject({ state: "done", phases: [{ title: "Understand the work" }, { title: "Implement and verify" }] });
		const steps = done.progress!.phases.flatMap((phase) => phase.steps);
		expect(steps.every((step) => step.status === "done")).toBe(true);
		expect(steps.at(-1)!.commit).toMatch(/^[0-9a-f]{7,}$/);

		// It ended with a report, which the API keeps with the project and everyone watching is told about.
		await until(async () => (await container(first.id)).reportAt !== null, 8000, "the report");
		expect(events.some((e) => e.name === "container.report" && (e.payload as { containerId: string; reportAt: string | null }).containerId === first.id && (e.payload as { reportAt: string | null }).reportAt !== null)).toBe(true);
		const report = await alex.json<ContainerReport>(`/v1/containers/${first.id}/report`);
		expect(report.text).toMatch(/^# .+\n\n## Summary/);
		expect(report.text).toContain("## What changed\n\n- `atlas`: `yard-changes.md` lists what was done");
		expect(report.updatedAt).toBe((await container(first.id)).reportAt!);
		// Lost on the API (the runner was away when it was written), it is made up for like the progress file.
		await (stack.api.deps.containers as unknown as { set(id: string, values: { report: null; reportAt: null }, o: { quiet: boolean }): Promise<unknown> }).set(first.id, { report: null, reportAt: null }, { quiet: true });
		expect((await container(first.id)).reportAt).not.toBeNull();

		// A missed `container.progress` event (the runner was away) is made up for when the project is read again.
		await (stack.api.deps.containers as unknown as { set(id: string, values: { progress: null }, o: { quiet: boolean }): Promise<unknown> }).set(first.id, { progress: null }, { quiet: true });
		expect((await container(first.id)).progress).toMatchObject({ state: "done" });

		// Committed as the person who started the work, under their GitHub identity.
		const log = await alex.json<{ commits: { author: string; email: string }[] }>(`/v1/workspaces/${wsId}/git/commits?scope=worktree&container=bulk-select&repo=atlas&base=origin/main`);
		expect(log.commits[0]).toMatchObject({ author: "Alex Kim", email: "alex@users.example" });

		const { notifications, unread } = await alex.json<{ notifications: Notification[]; unread: number }>("/v1/notifications");
		expect(notifications[0]).toMatchObject({ kind: "done", title: "“Bulk select” is done", href: "/northport/w/asset-library/c/bulk-select", readAt: null });
		expect(unread).toBe(1);
		expect(alexEvents.some((e) => e.name === "notification")).toBe(true);
		// Activity stays in the app: no email for a finished (or waiting) project.
		expect(stack.api.deps.mailer.list("alex@northport.dev").some((m) => m.kind === "notify")).toBe(false);
		// Notifications are personal.
		expect((await hannah.json<{ notifications: Notification[] }>("/v1/notifications")).notifications).toEqual([]);
		await mallory.json(`/v1/notifications/${notifications[0]!.id}/read`, { method: "POST" });
		expect((await alex.json<{ unread: number }>("/v1/notifications")).unread).toBe(1);
		await alex.json("/v1/notifications/read-all", { method: "POST" });
		expect((await alex.json<{ unread: number }>("/v1/notifications")).unread).toBe(0);
		// Clearing empties the caller's list, and only theirs.
		expect((await alex.json<{ notifications: Notification[] }>("/v1/notifications")).notifications.length).toBeGreaterThan(0);
		await alex.json("/v1/notifications/clear", { method: "POST" });
		expect((await alex.json<{ notifications: Notification[] }>("/v1/notifications")).notifications).toEqual([]);
	}, 90_000);

	test("Done: push, open pull requests and merge them as yourself, then delete the container", async () => {
		const blocked = await alex.request(`/v1/containers/${first.id}`, { method: "DELETE" });
		expect([blocked.status, ((await blocked.json()) as { code: string }).code]).toEqual([409, "unpushed_changes"]);
		expect((await alex.request(`/v1/containers/${first.id}/prs`, { json: {} })).status).toBe(409);

		const pushed = await alex.json<Container>(`/v1/containers/${first.id}/push`, { method: "POST" });
		expect(pushed.repos[0]).toMatchObject({ pushed: true, unpushed: 0 });
		expect(await gh.git("northport/atlas", "branch", "--list", "ctr/bulk-select")).toContain("ctr/bulk-select");

		const opened = await alex.json<Container>(`/v1/containers/${first.id}/prs`, { json: {} });
		expect(opened.repos[0]!.pr).toMatchObject({ state: "open" });
		expect(gh.pulls[0]).toMatchObject({ title: "Bulk select", head: "ctr/bulk-select", base: "main", author: "alexkim-personal-token" });
		// By default the description is the change alone: nothing about Yard, the chat or the spec.
		expect(gh.pulls[0]!.body).toContain("## Commits");
		expect(gh.pulls[0]!.body).not.toContain("Yard");
		expect(gh.pulls[0]!.body).not.toContain("## Summary");
		expect(gh.pulls[0]!.body).not.toContain("## Acceptance criteria");

		const merged = await alex.json<Container>(`/v1/containers/${first.id}/merge`, { json: {} });
		expect(merged.repos[0]!.pr).toMatchObject({ state: "merged" });
		expect((await alex.request(`/v1/containers/${first.id}/merge`, { json: {} })).status).toBe(409);

		// The project's chat has one line for each of them, naming who did it, however often the state was looked at again.
		await stack.api.deps.containers.sweepPrs();
		const projectChat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat?container=${first.id}`);
		const lines = projectChat.messages.filter((m) => m.role === "system" && m.git);
		expect(lines.map((m) => m.git!.kind)).toEqual(["pushed", "pr_opened", "pr_merged"]);
		expect(lines.map((m) => m.text)).toEqual(["Alex K pushed 1 commit to ctr/bulk-select (atlas)", `Alex K opened PR #${opened.repos[0]!.pr!.number} in atlas`, `Alex K merged PR #${opened.repos[0]!.pr!.number} in atlas`]);
		expect(lines[1]!.git).toMatchObject({ url: opened.repos[0]!.pr!.url, onGitHub: false });

		// "Delete container worktrees when done": the agent finishing did not remove anything (the delete above was still
		// refused for unpushed work); the merge did. The container, its spec and its chat stay.
		expect(merged.repos[0]).toMatchObject({ worktreeRemoved: true });
		expect(existsSync(join(dir("bulk-select"), "atlas"))).toBe(false);
		expect(existsSync(join(dir("bulk-select"), "spec.md"))).toBe(true);
		expect(await git(join(home, "repos", "atlas"), "branch", "--list", "ctr/bulk-select")).toBe("");
		// Working on it again checks the branch out from where it was pushed.
		await stack.api.deps.links.call(runner.runnerId, "container.restoreWorktrees", { workspaceId: wsId, slug: "bulk-select", repos: [{ slug: "atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main" }] });
		expect(await git(join(dir("bulk-select"), "atlas"), "branch", "--show-current")).toBe("ctr/bulk-select");
		expect(await git(join(dir("bulk-select"), "atlas"), "rev-parse", "HEAD")).toBe(await git(join(home, "repos", "atlas"), "rev-parse", "origin/ctr/bulk-select"));

		expect((await alex.request(`/v1/containers/${first.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers).toEqual([]);
		expect((await alex.request(`/v1/containers/${first.id}`)).status).toBe(404);
		expect(existsSync(dir("bulk-select"))).toBe(false);
		expect(await git(join(home, "repos", "atlas"), "branch", "--list", "ctr/bulk-select")).toBe("");

		// The record stays: the chat log block on the canvas, and the conversation behind it.
		const blocks = await workspaceDoc<ReturnType<typeof readBlocks>>((doc) => readBlocks(doc));
		expect(blocks.some((b) => b.type === "container")).toBe(false);
		expect(blocks.some((b) => b.type === "chatlog" && b.containerId === first.id)).toBe(true);
		const { logs } = await alex.json<{ logs: { containerId: string; deleted: boolean; messages: number; last: { role: string }[] }[] }>(`/v1/workspaces/${wsId}/chat-logs`);
		expect(logs).toMatchObject([{ containerId: first.id, deleted: true, title: "Bulk select" }]);
		expect(logs[0]!.messages).toBeGreaterThanOrEqual(4);
		expect((await chatOf(alex, first.chatId)).messages.length).toBe(logs[0]!.messages);
		expect((await say(alex, first.chatId, "hello?")).status).toBe(409);
	}, 90_000);

	test("a question while drafting waits for an answer; Stop returns work to draft; unsaved work is not deleted by accident", async () => {
		const created = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Rework the upload flow.\n@@ask Which bucket?|assets|uploads", repos: [{ repoId: atlasId }] } });
		expect(created).toMatchObject({ slug: "rework-the-upload-flow", title: "Rework the upload flow" });
		await until(async () => (await container(created.id)).agentState === "awaiting_input", 30_000, "the question");
		expect(await container(created.id)).toMatchObject({ status: "creating", agentState: "awaiting_input" });
		expect((await alex.json<{ notifications: Notification[] }>("/v1/notifications")).notifications[0]).toMatchObject({ kind: "needs_input", body: "Which bucket?" });
		expect((await alex.request(`/v1/containers/${created.id}/start`, { json: {} })).status).toBe(409);

		// The answer continues the draft. The spec holds a long step so the work can be stopped mid-way.
		await say(alex, created.chatId, "**Which bucket?**\nassets\n@@write spec.md\n# Upload flow\n\n- [ ] Uploads resume\n\n@@sleep 20000\n@@end\n@@say Spec written.");
		await until(async () => (await container(created.id)).status === "draft", 30_000, "the draft");

		await alex.json(`/v1/containers/${created.id}/start`, { json: {} });
		await until(async () => !!(await chatOf(alex, created.chatId)).live, 10_000, "work to start");
		expect((await alex.json<{ agentWorking: boolean }>(`/v1/workspaces/${wsId}`)).agentWorking).toBe(true);
		await alex.json(`/v1/containers/${created.id}/stop`, { method: "POST" });
		await until(async () => (await container(created.id)).status === "draft", 15_000, "the stop");
		expect(await container(created.id)).toMatchObject({ status: "draft", agentState: "idle" });
		const chat = await chatOf(alex, created.chatId);
		expect(lastAgent(chat).cancelled).toBe(true);
		expect(chat.messages.some((m) => m.role === "system" && m.text === "Alex K started work on the spec.")).toBe(true);

		await alex.json(`/v1/workspaces/${wsId}/fs/file?scope=worktree&container=${created.slug}&repo=atlas&path=notes.txt`, { method: "PUT", json: { content: "unsaved\n" } });
		expect((await alex.request(`/v1/containers/${created.id}`, { method: "DELETE" })).status).toBe(409);

		// What was made in a task can be taken into the workspace (and workspace files brought in) before it is put away.
		await alex.json(`/v1/workspaces/${wsId}/fs/file?scope=container&container=${created.slug}&path=out/result.md`, { method: "PUT", json: { content: "# Result\n" } });
		const copied = await alex.json<{ path: string; files: number }>(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "container", container: created.slug, path: "out/result.md" }, to: { scope: "workspace" } } });
		expect(copied).toEqual({ path: "uploads/result.md", files: 1 });
		expect(readFileSync(join(home, "uploads", "result.md"), "utf8")).toBe("# Result\n");
		expect(existsSync(join(dir(created.slug), "out", "result.md"))).toBe(true);
		// A second copy does not overwrite the first, and a whole directory can go the other way and be moved.
		expect((await alex.json<{ path: string }>(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "container", container: created.slug, path: "out/result.md" }, to: { scope: "workspace" } } })).path).toBe("uploads/result-2.md");
		const moved = await alex.json<{ path: string; files: number }>(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "workspace", path: "uploads/result-2.md" }, to: { scope: "container", container: created.slug }, dir: "inbox", move: true } });
		expect(moved).toEqual({ path: "inbox/result-2.md", files: 1 });
		expect(existsSync(join(home, "uploads", "result-2.md"))).toBe(false);
		expect((await alex.request(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "container", container: created.slug, path: "../../etc/passwd" }, to: { scope: "workspace" } } })).status).toBe(400);
		expect((await hannah.request(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "container", container: created.slug, path: "out/result.md" }, to: { scope: "workspace" } } })).status).toBe(403);

		// Closing: refused while a worktree holds work that is nowhere else; then it is archived, not deleted.
		const refusedClose = await alex.request(`/v1/containers/${created.id}/close`, { method: "POST" });
		expect([refusedClose.status, ((await refusedClose.json()) as { code: string }).code]).toEqual([409, "unpushed_changes"]);
		const openArchive = await alex.request(`/v1/containers/${created.id}/archive`);
		expect([openArchive.status, ((await openArchive.json()) as { code: string }).code]).toEqual([409, "not_closed"]);
		const closed = await alex.json<Container>(`/v1/containers/${created.id}/close?force=true`, { method: "POST" });
		expect(closed.closedAt).toBeTruthy();
		expect(existsSync(dir(created.slug))).toBe(false);
		expect(readFileSync(join(home, ".archived", created.slug, "out", "result.md"), "utf8")).toBe("# Result\n");
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.some((c) => c.id === created.id)).toBe(false);
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers?closed=true`)).containers.map((c) => c.id)).toEqual([created.id]);
		expect((await workspaceDoc<ReturnType<typeof readBlocks>>((doc) => readBlocks(doc))).some((b) => b.type === "container" && b.containerId === created.id)).toBe(false);
		expect((await alex.json<Container>(`/v1/containers/${created.id}`)).closedAt).toBeTruthy();
		// A closed project stays readable: its spec and the blocks of its document come from the archive.
		const archived = await alex.json<ContainerArchive>(`/v1/containers/${created.id}/archive`);
		expect(archived.spec).toContain("- [ ] Uploads resume");
		expect(archived.savedAt).toBeTruthy();
		expect(archived.blocks.every((b) => !!b.id && !!b.type && typeof b.title === "string")).toBe(true);
		expect((await hannah.request(`/v1/containers/${created.id}/archive`)).status).toBe(200);
		for (const res of [await say(alex, created.chatId, "still there?"), await alex.request(`/v1/containers/${created.id}/start`, { json: {} })]) {
			expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([409, "container_closed"]);
		}
		// Closing a project whose agent is still working stops the agent; nobody has to stop it first.
		const busy = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Long one\n@@sleep 20000" } });
		await until(async () => !!(await chatOf(alex, busy.chatId)).live, 15_000, "the agent to be working");
		expect((await alex.json<Container>(`/v1/containers/${busy.id}/close?force=true`, { method: "POST" })).closedAt).toBeTruthy();
		await until(async () => !(await chatOf(alex, busy.chatId)).live, 15_000, "the agent to stop");
		// Every closed project can be cleared out at once, by an owner.
		expect((await hannah.request(`/v1/workspaces/${wsId}/containers/purge-closed`, { method: "POST" })).status).toBe(403);

		// A closed project can also be deleted for good; its archived directory goes to trash with it.
		const scrap = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Scratch pad" } });
		await until(async () => (await container(scrap.id)).status === "draft", 30_000, "the scratch draft");
		await alex.json(`/v1/containers/${scrap.id}/close`, { method: "POST" });
		expect(existsSync(join(home, ".archived", scrap.slug))).toBe(true);
		expect((await alex.request(`/v1/containers/${scrap.id}`, { method: "DELETE" })).status).toBe(200);
		expect(existsSync(join(home, ".archived", scrap.slug))).toBe(false);
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers?closed=true`)).containers.map((c) => c.id)).toEqual([busy.id, created.id]);

		// Reopening brings back the directory, the worktree on its branch, and the frame on the canvas.
		const reopened = await alex.json<Container>(`/v1/containers/${created.id}/reopen`, { method: "POST" });
		expect(reopened).toMatchObject({ closedAt: null, status: "draft" });
		expect(reopened.blockId).toBeNull();
		expect(readFileSync(join(dir(created.slug), "spec.md"), "utf8")).toContain("# Upload flow");
		expect(await git(join(dir(created.slug), "atlas"), "branch", "--show-current")).toBe(`ctr/${created.slug}`);
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers?closed=true`)).containers.map((c) => c.id)).toEqual([busy.id]);

		// Close it again, and clear out everything that is closed.
		await alex.json(`/v1/containers/${created.id}/close?force=true`, { method: "POST" });
		expect(await alex.json<{ deleted: number }>(`/v1/workspaces/${wsId}/containers/purge-closed`, { method: "POST" })).toEqual({ deleted: 2 });
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers?closed=true`)).containers).toEqual([]);
		expect(existsSync(join(home, ".archived", created.slug))).toBe(false);
		expect((await alex.request(`/v1/containers/${created.id}`)).status).toBe(404);
		expect(existsSync(dir(created.slug))).toBe(false);
		expect(existsSync(join(home, "repos", "atlas", ".git"))).toBe(true);
	}, 90_000);

	test("a project starts from the branch the workspace reads the repository at, and its pull request goes back there", async () => {
		await gh.git("northport/atlas", "branch", "release/2", "main");
		const switched = await alex.json<{ branch: string }>(`/v1/workspaces/${wsId}/repos/${atlasId}/branch`, { method: "PUT", json: { branch: "release/2" } });
		expect(switched.branch).toBe("release/2");
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Patch the release", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		expect(made.repos[0]).toMatchObject({ base: "origin/release/2", branch: `ctr/${made.slug}` });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		expect(await git(join(dir(made.slug), "atlas"), "merge-base", "HEAD", "origin/release/2")).toBe(await git(join(home, "repos", "atlas"), "rev-parse", "origin/release/2"));
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		await alex.json(`/v1/workspaces/${wsId}/repos/${atlasId}/branch`, { method: "PUT", json: { branch: "main" } });
	}, 90_000);

	test("a repository is added to a project that exists, and a read-only one is made writable in place", async () => {
		// No repositories at first: the agent asked for one later gets it through Yard, not through git by hand.
		const bare = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Look around first" } });
		await until(async () => (await container(bare.id)).status === "draft", 30_000, "the draft");
		expect((await alex.request(`/v1/containers/${bare.id}/repos`, { json: { repos: [{ repoId: "repo_nope" }] } })).status).toBe(404);
		expect((await mallory.request(`/v1/containers/${bare.id}/repos`, { json: { repos: [{ repoId: atlasId }] } })).status).toBe(404);
		const added = await alex.json<Container>(`/v1/containers/${bare.id}/repos`, { json: { repos: [{ repoId: atlasId }] } });
		expect(added.repos).toEqual([expect.objectContaining({ repoId: atlasId, mode: "worktree", branch: `ctr/${bare.slug}` })]);
		expect(await git(join(dir(bare.slug), "atlas"), "branch", "--show-current")).toBe(`ctr/${bare.slug}`);
		await alex.json(`/v1/containers/${bare.id}?force=true`, { method: "DELETE" });

		const reading = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Read the code", repos: [{ repoId: atlasId, mode: "readonly" }] } });
		await until(async () => (await container(reading.id)).status === "draft", 30_000, "the draft");
		const checkout = join(dir(reading.slug), "atlas");
		expect(await git(checkout, "branch", "--show-current")).toBe("");
		await Bun.write(join(checkout, "NOTES.md"), "kept\n");
		const promoted = await alex.json<Container>(`/v1/containers/${reading.id}/repos`, { json: { repos: [{ repoId: atlasId, mode: "worktree" }] } });
		expect(promoted.repos).toEqual([expect.objectContaining({ mode: "worktree", branch: `ctr/${reading.slug}` })]);
		expect(await git(checkout, "branch", "--show-current")).toBe(`ctr/${reading.slug}`);
		expect(readFileSync(join(checkout, "NOTES.md"), "utf8")).toBe("kept\n");
		await alex.json(`/v1/containers/${reading.id}?force=true`, { method: "DELETE" });
	}, 90_000);

	test("a worktree made by hand in a project is moved to where Yard keeps it and becomes the project's", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Try it by hand" } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		// What an agent did before it had `yard worktree add`: git, by hand, in a folder of its own choosing.
		await git(join(home, "repos", "atlas"), "worktree", "add", "-q", "-b", "agent/try", join(dir(made.slug), "atlas-wt"), "origin/main");
		const seen = await container(made.id);
		expect(seen.repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: "agent/try" })]);
		expect(existsSync(join(dir(made.slug), "atlas-wt"))).toBe(false);
		expect(await git(join(dir(made.slug), "atlas"), "branch", "--show-current")).toBe("agent/try");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 60_000);

	test("a read-only checkout an agent put on a branch by hand is a worktree once the project is opened, or its runner reconnects", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Read, then change", repos: [{ repoId: atlasId, mode: "readonly" }] } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		// What the agent did: `git switch -c` in the read-only checkout, with uncommitted work. No turn ends, nothing is committed.
		await git(join(dir(made.slug), "atlas"), "switch", "-q", "-c", `ctr/${made.slug}`);
		await Bun.write(join(dir(made.slug), "atlas", "WIP.md"), "work\n");
		// The project page opens it by its name.
		const opened = await alex.json<Container>(`/v1/workspaces/${wsId}/containers/by-slug/${made.slug}`);
		expect(opened.repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: `ctr/${made.slug}` })]);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });

		// The same after a restart, with nobody opening anything: the runner connecting is enough.
		const again = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Read, then change again", repos: [{ repoId: atlasId, mode: "readonly" }] } });
		await until(async () => (await container(again.id)).status === "draft", 30_000, "the draft");
		await git(join(dir(again.slug), "atlas"), "switch", "-q", "-c", `ctr/${again.slug}`);
		// The list does not refresh anything: it shows what the rows say.
		const listed = async () => (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.find((c) => c.id === again.id)!.repos[0]?.mode;
		expect(await listed()).toBe("readonly");
		stack.api.deps.links.drop(runner.runnerId, "test: reconnect");
		await until(async () => (await listed()) === "worktree", 20_000, "the checkout adopted after the runner reconnected");
		await alex.json(`/v1/containers/${again.id}?force=true`, { method: "DELETE" });
	}, 90_000);

	test("Work right away: no spec is drafted, the agent works from the instructions and the project ends done", async () => {
		events.length = 0;
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Fix the typo in the header", flow: "direct", blockIds: [noteId], repos: [{ repoId: atlasId, mode: "worktree" }] } });
		expect(made).toMatchObject({ status: "creating", flow: "direct" });
		await until(async () => (await container(made.id)).status === "done", 40_000, "the direct run");
		const done = await container(made.id);
		expect(done).toMatchObject({ status: "done", agentState: "idle", flow: "direct" });
		expect(done.plan.every((t) => t.status === "completed")).toBe(true);
		// It went from setup straight to work: never a draft.
		const stages = events.filter((e) => e.name === "container.status" && (e.payload as { containerId: string }).containerId === made.id).map((e) => (e.payload as { status: string }).status);
		expect(stages).toEqual(expect.arrayContaining(["creating", "ready", "done"]));
		expect(stages).not.toContain("draft");
		const chat = await chatOf(alex, done.chatId);
		expect(chat.messages.map((m) => m.role)).toEqual(["user", "agent"]);
		expect(chat.messages[0]!.text).toBe("Fix the typo in the header");
		expect(await rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)))).toBe("");
		expect(await git(join(dir(made.slug), "atlas"), "log", "-1", "--format=%s")).toStartWith("Implement");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 90_000);

	test("automation: the spec is approved, the branches are pushed and pull requests that link to each other are opened, with nobody pressing anything", async () => {
		await gh.addRepo("northport/compass", { private: false, files: { "README.md": "# compass\n" } });
		const compassId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/compass" } })).id;
		await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: compassId } });
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 15_000, "the second clone");

		// Pull requests need a pushed branch: turning them on turns pushing on, and turning pushing off turns them off.
		expect(await alex.json<Record<string, boolean>>(`/v1/workspaces/${wsId}`)).toMatchObject({ autoApproveSpec: false, autoPush: false, autoOpenPr: false });
		expect(await alex.json<Record<string, boolean>>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoOpenPr: true } })).toMatchObject({ autoPush: true, autoOpenPr: true });
		expect(await alex.json<Record<string, boolean>>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: false } })).toMatchObject({ autoPush: false, autoOpenPr: false });
		expect((await hannah.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: true } })).status).toBe(403);
		// Saying where a pull request comes from is opt-in.
		expect(await alex.json<Record<string, boolean>>(`/v1/workspaces/${wsId}`)).toMatchObject({ prProjectContext: false });
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoApproveSpec: true, autoPush: true, autoOpenPr: true, prProjectContext: true } });

		const before = gh.pulls.length;
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: "Tag filter", instructions: "Filter assets by tag", repos: [{ repoId: atlasId, mode: "worktree" }, { repoId: compassId, mode: "worktree" }] } });
		// Nobody presses Work, Push or Open PRs.
		await until(async () => (await container(made.id)).repos.every((r) => r.pr?.state === "open"), 60_000, "the pull requests");
		const done = await container(made.id);
		expect(done).toMatchObject({ status: "done", agentState: "idle", criteria: { done: 3, total: 3 } });
		expect(done.repos.map((r) => [r.slug, r.pushed, r.unpushed])).toEqual([["atlas", true, 0], ["compass", true, 0]]);
		expect(await gh.git("northport/compass", "branch", "--list", `ctr/${made.slug}`)).toContain(`ctr/${made.slug}`);

		const pulls = gh.pulls.slice(before);
		expect(pulls.map((p) => [p.repo, p.title, p.head, p.author])).toEqual([["northport/atlas", "Tag filter", `ctr/${made.slug}`, "alexkim-personal-token"], ["northport/compass", "Tag filter", `ctr/${made.slug}`, "alexkim-personal-token"]]);
		const [atlas, compass] = pulls as [(typeof pulls)[number], (typeof pulls)[number]];
		// Opted in: where it comes from, what the agent reported, the commits and the spec.
		expect(atlas.body).toContain(`From the project [Tag filter](http`);
		expect(atlas.body).toContain("Pushed and opened automatically when the agent finished, as Alex K.");
		expect(atlas.body).toMatch(/## Summary\n\n[^#]*All steps are finished and committed in the worktrees\./);
		expect(atlas.body).toContain("## Commits\n\n1 commit on");
		expect(atlas.body).toContain("<summary>Spec</summary>");
		expect(atlas.body).toContain("## Acceptance criteria");
		// Each one names the other, once.
		expect(atlas.body).toContain(`## Related pull requests`);
		expect(atlas.body).toContain(`- [northport/compass#${compass.number}](${done.repos[1]!.pr!.url})`);
		expect(compass.body).toContain(`- [northport/atlas#${atlas.number}](${done.repos[0]!.pr!.url})`);
		expect(atlas.body).not.toContain(`northport/atlas#${atlas.number}`);
		expect(compass.body.match(/yard:related -->/g)?.length).toBe(2);

		// The chat says what was done on its own.
		const log = (await chatOf(alex, done.chatId)).messages.filter((m) => m.role === "system").map((m) => m.text);
		expect(log.some((t) => t.includes("approved automatically"))).toBe(true);
		expect(log.some((t) => t.includes("Pushed northport/atlas, northport/compass.") && t.includes("Opened pull requests:"))).toBe(true);

		// A later turn that leaves work uncommitted: it is committed in the person's name and pushed, and no second pull request is opened.
		await say(alex, done.chatId, "@@write atlas/LEFTOVER.md\nnot committed by the agent\n@@end\n@@say Changed a file.");
		await until(async () => (await gh.git("northport/atlas", "log", "-1", "--format=%s|%an", `ctr/${made.slug}`).catch(() => "")).startsWith("Uncommitted changes of “Tag filter”"), 30_000, "the leftover commit on GitHub");
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%an <%ae>", `ctr/${made.slug}`)).toBe("Alex Kim <alex@users.example>");
		await settled(alex, done.chatId);
		expect((await container(made.id)).repos[0]).toMatchObject({ dirty: 0, pushed: true, unpushed: 0 });
		expect(gh.pulls.length).toBe(before + 2);

		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoApproveSpec: false, autoPush: false } });
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		// Off again: a new spec waits as a draft.
		const waits = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Sort by date", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await container(waits.id)).status === "draft", 30_000, "the draft");
		await settled(alex, waits.chatId);
		expect(await container(waits.id)).toMatchObject({ status: "draft", agentState: "idle" });
		await alex.json(`/v1/containers/${waits.id}?force=true`, { method: "DELETE" });
		await alex.json(`/v1/workspaces/${wsId}/repos/${compassId}`, { method: "DELETE" });
	}, 150_000);

	test("auto-push: a chat turn in a draft project that commits is pushed, and the chat says so", async () => {
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: true } });
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Chat about the header", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		await settled(alex, made.chatId);
		// Nobody presses Work: the project is worked on through chat only, and stays a draft.
		await say(alex, made.chatId, "@@write atlas/FROM-CHAT.md\nwritten in a chat\n@@end\n@@run cd atlas && git add -A && git commit -q -m 'From chat'\n@@say Committed.");
		await until(async () => (await gh.git("northport/atlas", "log", "-1", "--format=%s", `ctr/${made.slug}`).catch(() => "")) === "From chat", 30_000, "the chat's commit on GitHub");
		await until(async () => (await chatOf(alex, made.chatId)).messages.some((m) => m.role === "system" && m.text.includes("Pushed northport/atlas.")), 15_000, "the push message");
		expect(await container(made.id)).toMatchObject({ status: "draft" });

		// Another chat of the project is still working: nothing is pushed yet, and the chat says why; that chat's end pushes.
		const said = async (chatId: string, text: string) => (await chatOf(alex, chatId)).messages.some((m) => m.role === "system" && m.text.includes(text));
		const other = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats?container=${made.id}`, { method: "POST" });
		await say(alex, made.chatId, "@@say Thinking.\n@@sleep 8000\n@@say Done.");
		await until(async () => !!(await chatOf(alex, made.chatId)).live, 15_000, "the first chat to be working");
		await say(alex, other.id, "@@write atlas/SECOND.md\nfrom the other chat\n@@end\n@@run cd atlas && git add -A && git commit -q -m 'Second'\n@@say Committed.");
		await until(() => said(other.id, "Nothing was pushed automatically: another chat of this project is still working"), 20_000, "why nothing was pushed");
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%s", `ctr/${made.slug}`)).toBe("From chat");
		await until(async () => (await gh.git("northport/atlas", "log", "-1", "--format=%s", `ctr/${made.slug}`).catch(() => "")) === "Second", 30_000, "the push at the other chat's end");
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: false } });
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("yard spec status done: the agent marks a draft done when its turn ends well, its branch is pushed and no worktree is removed", async () => {
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: true, deleteWorktreesWhenDone: true } });
		const containers = stack.api.deps.containers;
		const said = async (chatId: string, text: string) => (await chatOf(alex, chatId)).messages.some((m) => m.text.includes(text));
		const tickAll = async (id: string) => {
			const row = (await containers.byId(id))!;
			for (const item of (await containers.criteriaList(row)).items) if (!item.ticked) await containers.tickCriterion((await containers.byId(id))!, item.index, { commits: {}, by: "agent" });
		};

		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: "Agent done", instructions: "Finish through chat", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		await settled(alex, made.chatId);
		// With criteria open it is refused, naming them and what to do.
		await say(alex, made.chatId, "@@yard spec status done");
		await settled(alex, made.chatId);
		await until(() => said(made.chatId, "criteria still open:"), 10_000, "the refusal");
		expect(await said(made.chatId, "Tick them with `yard criteria tick`")).toBe(true);
		const total = (await container(made.id)).criteria.total;

		await tickAll(made.id);
		await say(alex, made.chatId, "@@write atlas/AGENT-DONE.md\nfinished\n@@end\n@@run cd atlas && git add -A && git commit -q -m 'Finish'\n@@yard spec status done\n@@yard spec status\n@@sleep 4000\n@@say Finished.");
		// During the turn the stage has not changed: the request waits for the turn to end.
		await until(async () => (await containers.specStatus((await containers.byId(made.id))!)).pending === "done", 20_000, "the pending request");
		expect(await container(made.id)).toMatchObject({ status: "draft" });
		await until(async () => (await container(made.id)).status === "done", 20_000, "done after the turn");
		expect(await said(made.chatId, "yard spec status done → exit 0: The project is marked done when this turn ends.")).toBe(true);
		expect(await said(made.chatId, `yard spec status → exit 0: Draft · ${total}/${total} criteria ticked (done when this turn ends)`)).toBe(true);
		await until(() => said(made.chatId, "Pushed northport/atlas."), 15_000, "the push in the same turn end");
		expect(await said(made.chatId, "The agent marked the project done.")).toBe(true);
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%s", `ctr/${made.slug}`)).toBe("Finish");
		// The agent finishing is not a person's Done: the checkout stays, even with "delete worktrees when done" on.
		expect((await container(made.id)).repos[0]).toMatchObject({ worktreeRemoved: false });
		expect((await containers.specStatus((await containers.byId(made.id))!)).pending).toBeNull();
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoPush: false, deleteWorktreesWhenDone: false } });
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });

		// A turn that asks a question, fails or is stopped does not apply it, and drops it.
		const other = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: "Not done", instructions: "Stay a draft" } });
		await until(async () => (await container(other.id)).status === "draft", 30_000, "the draft");
		await settled(alex, other.chatId);
		await tickAll(other.id);
		const pending = async () => (await containers.specStatus((await containers.byId(other.id))!)).pending;
		for (const ending of ["@@ask Which one? | a | b", "@@fail Something broke."]) {
			await say(alex, other.chatId, `@@yard spec status done\n${ending}`);
			await settled(alex, other.chatId);
			expect(await container(other.id)).toMatchObject({ status: "draft" });
			expect(await pending()).toBeNull();
		}
		await say(alex, other.chatId, "@@yard spec status done\n@@sleep 20000");
		await until(async () => (await pending()) === "done", 20_000, "the pending request");
		await alex.json(`/v1/chats/${other.chatId}/cancel`, { method: "POST" });
		await settled(alex, other.chatId);
		expect(await container(other.id)).toMatchObject({ status: "draft" });
		expect(await pending()).toBeNull();
		await alex.json(`/v1/containers/${other.id}?force=true`, { method: "DELETE" });

		// Refused while the spec is written: in a spec-draft turn the project is not done.
		const drafting = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "@@yard spec status done" } });
		await until(async () => (await container(drafting.id)).status === "draft", 30_000, "the draft");
		await until(() => said(drafting.chatId, "yard spec status done → exit 1: yard: A spec that is being written cannot be marked done."), 10_000, "the spec-draft refusal");
		await alex.json(`/v1/containers/${drafting.id}?force=true`, { method: "DELETE" });
	}, 180_000);

	test("criteria left open: the chat says so, the pull request is a draft that lists them first, and accepting marks it ready", async () => {
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoApproveSpec: true, autoPush: true, autoOpenPr: true } });
		const before = gh.pulls.length;
		// The scripted agent cannot verify a "manual check": it leaves that criterion open, with a reason.
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: "Wording check", instructions: "A manual check of the wording. Tidy the copy.", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await container(made.id)).repos[0]?.pr?.state === "open", 60_000, "the pull request");
		const done = await container(made.id);
		expect(done).toMatchObject({ status: "done", agentState: "idle", criteria: { done: 2, total: 3, acceptedAt: null } });
		expect(done.repos[0]!.pr).toMatchObject({ state: "open", draft: true });
		const pull = gh.pulls.slice(before)[0]!;
		const open = "“A manual check of the wording works as described” (a person has to check this by hand)";
		// A draft whose description starts with the open criteria.
		expect(pull.draft).toBe(true);
		expect(pull.body).toStartWith("<!-- yard:criteria -->\n## Open criteria\n");
		expect(pull.body).toContain("- [ ] A manual check of the wording works as described\n  - Open: a person has to check this by hand\n<!-- /yard:criteria -->");
		// The chat warns when the agent finishes, and the push and pull request messages end naming the open criterion.
		const log = (await chatOf(alex, done.chatId)).messages.filter((m) => m.role === "system").map((m) => m.text);
		expect(log).toContain(`The agent finished with 1 of 3 criteria still open: ${open}. Continue working, or accept as is.`);
		expect(log.some((t) => t.includes("Opened a draft pull request:") && t.endsWith(`1 of 3 criteria still open: ${open}.`))).toBe(true);
		expect(log.some((t) => t.startsWith(`Alex K opened PR #${pull.number} in atlas.`) && t.endsWith(`1 of 3 criteria still open: ${open}`))).toBe(true);
		// Opening pull requests by hand with criteria open needs a confirmation.
		const refused = await alex.request(`/v1/containers/${made.id}/prs`, { json: {} });
		expect(refused.status).toBe(409);
		expect(await refused.json()).toMatchObject({ code: "criteria_open" });

		// The last criterion ticked (as `yard criteria tick` does): the section goes and the draft is marked ready for
		// review, with GitHub's GraphQL mutation.
		const containers = stack.api.deps.containers;
		const row = (await containers.byId(made.id))!;
		const manual = (await containers.criteriaList(row)).items.find((item) => !item.ticked)!;
		expect(manual.text).toBe("A manual check of the wording works as described");
		await containers.tickCriterion(row, manual.index, { commits: {}, by: "agent" });
		await until(() => gh.readied.includes(pull.number), 15_000, "the pull request marked ready");
		expect(pull.draft).toBe(false);
		await until(() => !pull.body.includes("yard:criteria"), 15_000, "the section removed");
		expect(pull.body).toStartWith("From the project [Wording check]");
		await until(async () => (await container(made.id)).repos[0]?.pr?.draft === false, 15_000, "the draft flag cleared");
		await until(async () => (await chatOf(alex, done.chatId)).messages.some((m) => m.role === "system" && m.text.startsWith("Pull requests marked ready for review: all criteria ticked")), 15_000, "the ready message");

		// Open again: the section is back. Accepted as is: it goes again.
		await containers.untickCriterion((await containers.byId(made.id))!, manual.index, "a person has to check this by hand");
		await until(() => pull.body.startsWith("<!-- yard:criteria -->"), 15_000, "the section back");
		await alex.json(`/v1/containers/${made.id}/accept-criteria`, { method: "POST" });
		await until(() => !pull.body.includes("yard:criteria"), 15_000, "the section removed on accept");
		expect(gh.readied.filter((n) => n === pull.number)).toHaveLength(1);

		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoApproveSpec: false, autoPush: false } });
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("a pull request that conflicts is not merged: nothing is merged, the agent resolves it, and after the push it merges", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Rename the header\n@@write atlas/yard-changes.md\n- written in the project\n@@end\n@@run cd atlas && git add -A && git commit -q -m 'Project notes'", flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await container(made.id)).status === "done", 40_000, "the direct run");
		const q = `scope=worktree&container=${made.slug}&repo=atlas`;
		const tree = join(dir(made.slug), "atlas");
		const mine = readFileSync(join(tree, "yard-changes.md"), "utf8");

		// Someone else adds the same file on main, with other content, after the project branched off.
		const remote = await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir");
		const other = mkdtempSync(join(tmpdir(), "yard-conflict-"));
		await git(other, "clone", "-q", remote, "atlas");
		writeFileSync(join(other, "atlas", "yard-changes.md"), "- written on main by someone else\n");
		await git(join(other, "atlas"), "add", "-A");
		await git(join(other, "atlas"), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", "Notes on main");
		await git(join(other, "atlas"), "push", "-q", "origin", "HEAD:main");

		await alex.json<Container>(`/v1/containers/${made.id}/push`, { method: "POST" });
		const opened = await alex.json<Container>(`/v1/containers/${made.id}/prs`, { json: {} });
		const number = opened.repos[0]!.pr!.number;
		await until(async () => (await container(made.id)).repos[0]!.pr?.mergeable === "conflicting", 10_000, "GitHub to say it conflicts");

		// Merge PRs: refused in Yard's words, naming the pull request; GitHub was never asked to merge.
		const merges = gh.merges.length;
		const refused = await alex.request(`/v1/containers/${made.id}/merge`, { json: {} });
		const body = (await refused.json()) as { code: string; error: string };
		expect([refused.status, body.code]).toEqual([409, "pr_conflicts"]);
		expect(body.error).toContain(`atlas #${number}`);
		expect(body.error).toContain("Nothing was merged");
		expect(body.error).not.toContain("Pull Request has merge conflicts");
		const one = await alex.request(`/v1/workspaces/${wsId}/git/pr/merge?${q}`, { json: {} });
		expect([one.status, ((await one.json()) as { code: string }).code]).toEqual([409, "pr_conflicts"]);
		expect(gh.merges.length).toBe(merges);

		// The Git tab: fetch brings the counts against main up to date, the preview names the file, and
		// "Update from main" on a conflict leaves the worktree exactly as it was.
		const before = await git(tree, "rev-parse", "HEAD");
		expect(await alex.json(`/v1/workspaces/${wsId}/git/fetch?${q}`, { json: {} })).toMatchObject({ aheadBase: 1, behindBase: 1, base: "origin/main", operation: null });
		expect(await alex.json<unknown>(`/v1/workspaces/${wsId}/git/conflicts?${q}`)).toEqual({ conflicts: true, files: ["yard-changes.md"], base: "origin/main" });
		expect(await alex.json(`/v1/workspaces/${wsId}/git/update?${q}`, { json: {} })).toMatchObject({ result: "conflict", files: ["yard-changes.md"] });
		expect(await git(tree, "rev-parse", "HEAD")).toBe(before);
		expect(await git(tree, "status", "--porcelain")).toBe("");
		expect(await alex.json(`/v1/workspaces/${wsId}/git/pull?${q}`, { json: {} })).toMatchObject({ updated: false });
		// Nothing is half done, so there is nothing to abort; a viewer of another organization sees none of it.
		expect((await alex.request(`/v1/workspaces/${wsId}/git/abort?${q}`, { json: {} })).status).toBe(409);
		expect((await mallory.request(`/v1/workspaces/${wsId}/git/conflicts?${q}`)).status).toBe(404);

		// "Resolve with the agent": the scripted message in the person's chat. While that turn runs, nothing is merged.
		const chatId = (await container(made.id)).chatId;
		expect((await say(alex, chatId, buildConflictPrompt({ dir: "atlas", branch: made.repos[0]!.branch, base: "origin/main", files: ["yard-changes.md"] }))).status).toBeLessThan(300);
		await settled(alex, chatId, 40_000);
		expect(await git(tree, "rev-parse", "HEAD^2")).toBe(await git(tree, "rev-parse", "origin/main"));
		expect(await git(tree, "status", "--porcelain")).toBe("");
		const merged = readFileSync(join(tree, "yard-changes.md"), "utf8");
		expect(merged).toContain("written on main by someone else");
		expect(merged).toContain(mine.trim());
		expect(merged).not.toMatch(/^(<<<<<<<|=======|>>>>>>>)/m);
		await until(async () => (await container(made.id)).repos[0]!.unpushed > 0, 10_000, "the merge commit to be counted");
		expect((await container(made.id)).repos[0]).toMatchObject({ dirty: 0, operation: null, behindBase: 0 });

		// Push changes: GitHub looks at the pull request again, and now it merges.
		const pushed = await alex.json<Container>(`/v1/containers/${made.id}/push`, { method: "POST" });
		expect(pushed.repos[0]).toMatchObject({ unpushed: 0, pr: { state: "open", mergeable: "mergeable" } });
		const done = await alex.json<Container>(`/v1/containers/${made.id}/merge`, { json: { method: "merge" } });
		expect(done.repos[0]!.pr).toMatchObject({ state: "merged" });
		expect(gh.merges.at(-1)).toBe(number);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("an account the provider rejects is marked expired, and the chat says so", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await say(alex, chat.id, "@@authfail");
		const after = await settled(alex, chat.id);
		expect(after.status).toBe("error");
		expect(lastAgent(after).error).toMatchObject({ auth: true });
		expect((await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]!.status).toBe("expired");

		// A project's run refused the same way says so too, so it offers signing in rather than only Resume.
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Signed out\n@@authfail", flow: "direct" } });
		await until(async () => (await container(made.id)).agentState === "error", 40_000, "the refused run");
		expect(await container(made.id)).toMatchObject({ status: "ready", errorAuth: true });
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 60_000);
});

describe("one chat per person", () => {
	test("each person has their own chat; Start my own from someone else's makes a chat of yours that quotes it", async () => {
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
		const alexChat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		const hannahChat = await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		expect(alexChat.owner).toEqual({ id: alex.id, name: "Alex K" });
		expect(hannahChat).toMatchObject({ owner: { id: hannah.id, name: "Hannah Lee" }, forkedFrom: null, messages: [] });
		expect(hannahChat.id).not.toBe(alexChat.id);
		// Everyone's chats are listed for everyone; an empty one only for its owner.
		const listed = (who: Person) => who.json<{ chats: ChatSummary[] }>(`/v1/workspaces/${wsId}/chats`).then((r) => r.chats);
		expect((await listed(hannah)).map((c) => c.owner?.name)).toEqual(["Alex K", "Hannah Lee"]);
		expect((await listed(alex)).map((c) => c.owner?.name)).toEqual(["Alex K"]);
		expect((await chatOf(hannah, alexChat.id)).messages.length).toBeGreaterThan(0);

		// Writing into Alex's chat: Hannah gets a chat of her own, run on her agent account, with his conversation as quoted text.
		const prompts: string[] = [];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			if (method === "agent.turn") prompts.push((params as { prompt: string }).prompt);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
		events.length = 0;
		try {
			const forked = await hannah.json<{ chat: Chat; item: { chatId: string } }>(`/v1/chats/${alexChat.id}/fork`, { json: { text: "@@say Picked up where Alex left off." } });
			expect(forked.chat).toMatchObject({ owner: { id: hannah.id }, forkedFrom: { chatId: alexChat.id, owner: { id: alex.id, name: "Alex K" } } });
			expect(forked.item.chatId).toBe(forked.chat.id);
			const after = await settled(hannah, forked.chat.id);
			expect(after.messages.map((m) => m.role)).toEqual(["system", "user", "agent"]);
			expect(after.messages[0]!.text).toStartWith("Started from Alex K's chat.");
			expect(lastAgent(after).text).toBe("Picked up where Alex left off.");
			expect(prompts.at(-1)).toContain("Thanks.");
			// Alex's chat is as it was, and the new chat is announced to everyone in the workspace.
			expect((await chatOf(alex, alexChat.id)).messages.length).toBe(alexChat.messages.length);
			expect(events.some((e) => e.name === "chat.created" && (e.payload as ChatSummary).id === forked.chat.id)).toBe(true);
			// Her chat is now hers in the workspace; Alex sees it listed.
			expect((await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id).toBe(forked.chat.id);
			expect((await listed(alex)).map((c) => c.id)).toContain(forked.chat.id);
		} finally {
			links.openStream = open;
		}
	}, 60_000);

	test("only its owner carries a chat on: an editor is refused, and summarizes it into a chat of her own on her own account", async () => {
		const alexChat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		const before = (await chatOf(alex, alexChat.id)).messages.length;
		const turnsOf: string[] = [];
		const agents = stack.api.deps.agents;
		const begin = agents.beginTurn.bind(agents);
		agents.beginTurn = ((turnId, userId, agent) => {
			turnsOf.push(userId);
			return begin(turnId, userId, agent);
		}) as typeof agents.beginTurn;
		try {
			// Her message does not run in Alex's chat (it would run in his agent session), and nothing is queued.
			const refused = await say(hannah, alexChat.id, "@@say mine now");
			expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([409, "not_your_chat"]);
			const his = await chatOf(alex, alexChat.id);
			expect([his.messages.length, his.queue]).toEqual([before, []]);
			// Nor is his agent opened in a terminal for her.
			const terminal = await hannah.request(`/v1/chats/${alexChat.id}/terminal`, { method: "POST", json: {} });
			expect([terminal.status, ((await terminal.json()) as { code: string }).code]).toEqual([409, "not_your_chat"]);
			// Alex continuing his own is refused the other way round.
			const own = await alex.request(`/v1/chats/${alexChat.id}/continue`, { json: {} });
			expect([own.status, ((await own.json()) as { code: string }).code]).toEqual([409, "your_chat"]);

			// Summarize and continue: a chat of her own, linked to his, that starts from the summary her agent wrote.
			const made = (await hannah.json<{ chat: Chat }>(`/v1/chats/${alexChat.id}/continue`, { json: { text: "@@say Carrying on." } })).chat;
			expect(made.id).not.toBe(alexChat.id);
			expect(made.forkedFrom?.chatId).toBe(alexChat.id);
			const after = await settled(hannah, made.id, 30_000);
			const users = after.messages.filter((m) => m.role === "user");
			expect(users[0]!.text).toStartWith("This chat continues an earlier conversation that was compacted. Summary of it:");
			expect(users.at(-1)!.text).toBe("@@say Carrying on.");
			expect(lastAgent(after).text).toBe("Carrying on.");
			// Every turn of it ran on her account; his chat is as it was.
			expect(turnsOf.length).toBeGreaterThan(0);
			expect(turnsOf.every((id) => id === hannah.id)).toBe(true);
			expect((await chatOf(alex, alexChat.id)).messages.length).toBe(before);

			// Closing and clearing stay the owner's.
			const close = await hannah.request(`/v1/chats/${alexChat.id}`, { method: "DELETE" });
			expect([close.status, ((await close.json()) as { code: string }).code]).toEqual([409, "not_your_chat"]);
			const clear = await hannah.request(`/v1/chats/${alexChat.id}/clear`, { method: "POST" });
			expect([clear.status, ((await clear.json()) as { code: string }).code]).toEqual([409, "not_your_chat"]);
		} finally {
			agents.beginTurn = begin;
		}
	}, 90_000);

	test("in a project, the spec is drafted in its creator's chat and Work runs in the chat of whoever presses it", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Tag assets\n@@write spec.md\n# Tag assets\n\n- [ ] Tags show on cards\n@@end\n@@say Drafted." } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		const scoped = (who: Person) => who.json<Chat>(`/v1/workspaces/${wsId}/chat?container=${made.id}`);
		expect((await scoped(alex)).id).toBe(made.chatId);
		const hers = await scoped(hannah);
		expect(hers.id).not.toBe(made.chatId);
		await hannah.json(`/v1/containers/${made.id}/start`, { json: {} });
		await until(async () => (await container(made.id)).status === "done", 30_000, "the work");
		expect((await chatOf(hannah, hers.id)).messages.some((m) => m.role === "system" && m.text === "Hannah Lee started work on the spec.")).toBe(true);
		expect((await chatOf(alex, made.chatId)).messages.some((m) => m.text.includes("started work"))).toBe(false);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 90_000);
	test("several chats of your own: a new one is a tab, clearing starts fresh, closing takes the tab away", async () => {
		const listed = (who: Person) => who.json<{ chats: ChatSummary[] }>(`/v1/workspaces/${wsId}/chats`).then((r) => r.chats);
		// Her chat in the workspace is the latest of hers: the one she continued Alex's in, titled by its first message.
		const first = await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		expect(first.forkedFrom?.owner).toEqual({ id: alex.id, name: "Alex K" });
		expect(lastAgent(first).text).toBe("Carrying on.");
		expect((await listed(hannah)).find((c) => c.id === first.id)?.title).toStartWith("This chat continues an earlier conversation");

		// A new chat sits beside the first; asking again while it is empty gives the same one back.
		const second = await hannah.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" });
		expect(second).toMatchObject({ owner: { id: hannah.id }, forkedFrom: null, messages: [] });
		expect(second.id).not.toBe(first.id);
		expect((await hannah.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" })).id).toBe(second.id);
		const own = async () => (await listed(hannah)).filter((c) => c.owner?.id === hannah.id).map((c) => c.id);
		expect((await own()).slice(-2)).toEqual([first.id, second.id]);

		// Its agent knows nothing of the other conversation.
		const prompts: string[] = [];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			if (method === "agent.turn") prompts.push((params as { prompt: string }).prompt);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
		try {
			expect((await say(hannah, second.id, "@@say A second conversation.")).status).toBe(200);
			await settled(hannah, second.id);
			expect(prompts.at(-1)).not.toContain("Carrying on.");
			expect(prompts.at(-1)).not.toContain("Picked up where Alex left off.");
		} finally {
			links.openStream = open;
		}

		// Only its owner clears or closes a chat.
		expect((await alex.request(`/v1/chats/${second.id}/clear`, { method: "POST" })).status).toBe(409);
		expect((await alex.request(`/v1/chats/${second.id}`, { method: "DELETE" })).status).toBe(409);

		// Clearing closes it and puts an empty one in its place; everyone's tabs are told.
		events.length = 0;
		const fresh = await hannah.json<Chat>(`/v1/chats/${second.id}/clear`, { method: "POST" });
		expect(fresh.id).not.toBe(second.id);
		expect(fresh.messages).toEqual([]);
		expect(events.some((e) => e.name === "chat.closed" && (e.payload as { chatId: string }).chatId === second.id)).toBe(true);
		expect((await listed(alex)).map((c) => c.id)).not.toContain(second.id);
		// What was said stays readable, but nothing more is written there.
		expect((await chatOf(hannah, second.id)).messages.length).toBe(2);
		expect((await say(hannah, second.id, "hi")).status).toBe(409);
		expect((await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id).toBe(fresh.id);

		// Closing takes a tab away; with none left, a new one is made on the next visit.
		await hannah.json(`/v1/chats/${fresh.id}`, { method: "DELETE" });
		expect((await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id).toBe(first.id);
		const closed = await own();
		for (const id of closed) await hannah.json(`/v1/chats/${id}`, { method: "DELETE" });
		expect(await own()).toEqual([]);
		const again = await hannah.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		expect([...closed, second.id, fresh.id]).not.toContain(again.id);
		expect(again.messages).toEqual([]);
	}, 60_000);
});

describe("work goes on with nobody watching", () => {
	test("a turn runs to the end after the browser that started it goes away", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		const seen: HubEvent[] = [];
		const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: alex.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
		socket.start();
		let ready = false;
		socket.subscribe(`chat:${chat.id}`, (e) => seen.push(e), { onReady: () => (ready = true) });
		await until(() => ready, 5000, "subscribed");
		await say(alex, chat.id, "@@say begin\n@@sleep 1500\n@@say end");
		await until(() => seen.some((e) => e.name === "chat.delta"), 10_000, "the reply to start");
		socket.stop();
		const after = await settled(alex, chat.id);
		expect(lastAgent(after)).toMatchObject({ text: "begin\n\nend", error: null, cancelled: false });
	}, 30_000);

	test("what was waiting when the API restarted runs once the runner is back, and a project cut off mid-setup carries on", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await say(alex, chat.id, "@@say long one\n@@sleep 20000");
		await until(async () => !!(await chatOf(alex, chat.id)).live, 10_000, "the turn to start");
		await say(alex, chat.id, "@@say ran after the restart");
		const setup = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Slow setup\n@@sleep 3000\n@@write spec.md\n# Slow setup\n\n- [ ] Done\n@@end\n@@say Drafted." } });
		await until(async () => (await container(setup.id)).agentState === "running", 20_000, "the spec draft to start");
		// A real restart takes the old process with it. This one keeps running in the test, so its turn-end hooks are cut:
		// it must not finish the turns it lost.
		stack.api.deps.chats.turnEnded.length = 0;
		await stack.restartApi();
		await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");

		await until(async () => (await chatOf(alex, chat.id)).messages.some((m) => m.role === "agent" && m.text === "ran after the restart"), 30_000, "the queued message to run");
		await until(async () => (await container(setup.id)).status === "draft", 40_000, "the setup to carry on");
		expect(await container(setup.id)).toMatchObject({ status: "draft", agentState: "idle", error: null });
		await alex.json(`/v1/containers/${setup.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("a turn cut off by an API restart carries on by itself", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await settled(alex, chat.id, 60_000);
		await say(alex, chat.id, "@@say working on it\n@@sleep 20000");
		await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the turn to run");
		// As in the test before: the old process keeps running here, so its turn-end hooks are cut.
		stack.api.deps.chats.turnEnded.length = 0;
		await stack.restartApi();
		await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");
		const after = await settled(alex, chat.id, 40_000);
		expect(after.messages.some((m) => m.role === "system" && m.text.includes("carries on"))).toBe(true);
		expect(lastAgent(after)).toMatchObject({ error: null, cancelled: false });
	}, 120_000);

	/** Runs a long turn and has its runner lose it after Yard already carried it on as often as it does by itself. */
	async function cutOff(chatId: string): Promise<Chat> {
		await settled(alex, chatId, 60_000);
		await say(alex, chatId, "@@say started\n@@sleep 20000");
		await until(async () => (await chatOf(alex, chatId)).status === "running", 10_000, "the turn to run");
		expect(await stack.api.deps.chats.loseTurns(wsId)).toBe(1);
		const after = await settled(alex, chatId);
		expect(after.status).toBe("error");
		expect(lastAgent(after).error).toMatchObject({ message: "The runner went offline while the agent was working.", interrupted: true });
		return after;
	}
	const resumeOf = (who: Person, chatId: string) => who.request(`/v1/chats/${chatId}/resume`, { method: "POST" });
	const errorCode = async (res: Response) => [res.status, ((await res.json()) as { code: string }).code];

	test("a turn the runner lost ends interrupted; Resume carries it on with the resume prompt, not the message again", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await cutOff(chat.id);
		// Only the chat's owner resumes it: it runs on their agent account.
		expect(await errorCode(await resumeOf(hannah, chat.id))).toEqual([409, "not_your_chat"]);
		expect((await resumeOf(mallory, chat.id)).status).toBe(404);
		expect((await resumeOf(alex, chat.id)).status).toBe(200);
		const after = await settled(alex, chat.id);
		expect(after.status).toBe("idle");
		expect(after.messages.some((m) => m.role === "system" && m.text === "The agent was interrupted and carries on where it left off.")).toBe(true);
		// The agent was told to carry on (the scripted one quotes what it was asked), not sent "@@say started" again.
		expect(lastAgent(after).text).toContain("Your previous turn was cut off");
		expect(lastAgent(after).error).toBeNull();
		// Nothing left to resume.
		expect(await errorCode(await resumeOf(alex, chat.id))).toEqual([409, "nothing_to_resume"]);
	}, 60_000);

	test("an interrupted chat carries on by itself when its runner is back, unless the workspace turned that off", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		expect((await alex.json<{ autoResume: boolean }>(`/v1/workspaces/${wsId}`)).autoResume).toBe(true);
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoResume: false } });
		await cutOff(chat.id);
		// The runner comes back: with the setting off, the chat waits for someone to press Resume.
		stack.api.deps.links.drop(runner.runnerId, "test: runner away");
		await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");
		await Bun.sleep(500);
		expect((await chatOf(alex, chat.id)).status).toBe("error");

		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { autoResume: true } });
		stack.api.deps.links.drop(runner.runnerId, "test: runner away again");
		await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");
		await until(async () => lastAgent(await chatOf(alex, chat.id)).text.includes("Your previous turn was cut off"), 20_000, "the turn to carry on by itself");
		expect((await settled(alex, chat.id)).status).toBe("idle");
	}, 60_000);

	/** The next `times` turns of the workspace fail to start as when the runner drops off under them ("The runner disconnected."). */
	function disconnectTurns(times: number): { used: () => number; restore: () => void } {
		const links = stack.api.deps.links;
		const real = links.openStream;
		let left = times;
		links.openStream = (async (runnerId: string, method: string, ...rest: unknown[]) => {
			if (method === "agent.turn" && left > 0) {
				left--;
				throw Object.assign(new Error("The runner disconnected."), { code: "runner_offline" });
			}
			return (real as (...a: unknown[]) => unknown).call(links, runnerId, method, ...rest);
		}) as typeof links.openStream;
		return { used: () => times - left, restore: () => void (links.openStream = real) };
	}

	test("restart → resume → disconnect → Retry sends the person's message again, not the resume line", async () => {
		// A chat of its own: the workspace chat's page of messages is shared with the tests after this one.
		await settled(alex, (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id, 60_000);
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" });
		const ask = "@@say asked once\n@@sleep 8000";
		await say(alex, chat.id, ask);
		await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the turn to run");
		expect(await stack.api.deps.chats.loseTurns(wsId)).toBe(1);
		expect((await settled(alex, chat.id)).status).toBe("error");
		// Resume carries it on, and that continuation loses its runner as it starts.
		const cut = disconnectTurns(1);
		try {
			expect((await resumeOf(alex, chat.id)).status).toBe(200);
			await until(() => cut.used() === 1, 10_000, "the continuation to start");
		} finally {
			cut.restore();
		}
		const failed = await settled(alex, chat.id);
		expect(failed.status).toBe("error");
		expect(failed.messages.some((m) => m.role === "system" && m.resume && m.text === "The agent was interrupted and carries on where it left off.")).toBe(true);
		expect(lastAgent(failed).error).toMatchObject({ message: "The runner disconnected.", interrupted: true });

		const retried = await alex.request(`/v1/chats/${chat.id}/retry`, { method: "POST" });
		expect([retried.status, retried.status === 200 ? "" : await retried.text()]).toEqual([200, ""]);
		const after = await settled(alex, chat.id, 30_000);
		const asked = after.messages.filter((m) => m.role === "user" && m.text === ask);
		expect(asked).toHaveLength(2);
		expect(lastAgent(after)).toMatchObject({ text: "asked once", error: null });
		expect(after.status).toBe("idle");
	}, 90_000);

	test("a runner disconnect mid-turn retries by itself up to 3 times, says which attempt it is on, and shows the error only after the last", async () => {
		// A chat of its own: the workspace chat's page of messages is shared with the tests after this one.
		await settled(alex, (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id, 60_000);
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" });
		const from = Math.max(0, ...(await chatOf(alex, chat.id)).messages.map((m) => m.seq));
		const attempts = (c: Chat) => c.messages.filter((m) => m.seq > from && m.role === "system" && m.text.startsWith("The runner lost its connection"));

		// Lost once: carried on by itself, on the same line, and nothing shows as failed.
		let cut = disconnectTurns(1);
		try {
			await say(alex, chat.id, "@@say carried on");
			await until(async () => attempts(await chatOf(alex, chat.id)).some((m) => m.text.includes("attempt 1 of 3")), 10_000, "the first attempt line");
		} finally {
			cut.restore();
		}
		let after = await settled(alex, chat.id, 30_000);
		expect(after.status).toBe("idle");
		expect(attempts(after)).toHaveLength(1);
		expect(attempts(after)[0]!.text).toBe("The runner lost its connection while the agent was working. Carried on (attempt 1 of 3).");
		expect(after.messages.filter((m) => m.seq > from && m.role === "agent").every((m) => m.error === null)).toBe(true);

		// Lost every time: three attempts on one line, rewritten in place, then the error and Retry.
		cut = disconnectTurns(10);
		const seen = new Set<string>();
		try {
			await say(alex, chat.id, "@@say never gets through");
			await until(async () => {
				const c = await chatOf(alex, chat.id);
				for (const m of attempts(c)) seen.add(m.text.match(/attempt \d of 3/)?.[0] ?? m.text);
				return c.status === "error";
			}, 20_000, "the attempts to run out");
			expect(cut.used()).toBe(4);
		} finally {
			cut.restore();
		}
		after = await settled(alex, chat.id);
		expect(after.status).toBe("error");
		const lines = attempts(after);
		expect(lines).toHaveLength(2);
		expect(lines[1]!.text).toContain("stopped retrying after 3 attempts");
		expect(lastAgent(after).error).toMatchObject({ message: "The runner disconnected.", interrupted: true });
		// Every turn before the last was carried on without an error of its own.
		const replies = after.messages.filter((m) => m.role === "agent");
		expect(replies.slice(-4, -1).every((m) => m.error === null)).toBe(true);
		expect([...seen].some((t) => /^attempt [123] of 3$/.test(t))).toBe(true);
		expect((await alex.request(`/v1/chats/${chat.id}/retry`, { method: "POST" })).status).toBe(200);
		expect(lastAgent(await settled(alex, chat.id, 30_000))).toMatchObject({ text: "never gets through", error: null });
	}, 90_000);

	test("a cut-off turn's attempt line says why when the API knows: the runner restarted after a memory kill", async () => {
		await settled(alex, (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id, 60_000);
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" });
		const from = Math.max(0, ...(await chatOf(alex, chat.id)).messages.map((m) => m.seq));
		const links = stack.api.deps.links;
		const real = links.lossCause;
		// What the registry says after a runner came back with `previousExit.oomKilled` in its hello (see link-registry.test.ts).
		links.lossCause = () => "restarted_oom";
		const cut = disconnectTurns(1);
		try {
			await say(alex, chat.id, "@@say carried on");
			const after = await settled(alex, chat.id, 30_000);
			const lines = after.messages.filter((m) => m.seq > from && m.role === "system" && m.text.startsWith("The runner restarted"));
			expect(lines.map((m) => m.text)).toEqual(["The runner restarted after it was killed for memory while the agent was working. Carried on (attempt 1 of 3)."]);
			expect(after.status).toBe("idle");
		} finally {
			cut.restore();
			links.lossCause = real;
		}
	}, 60_000);

	test("each reply carries what its turn used; the chat sums it; plan limits are shown to the chat's owner only", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await settled(alex, chat.id, 60_000);
		const before = await alex.json<ChatUsage>(`/v1/chats/${chat.id}/usage`);
		const mark = alexEvents.length;
		await say(alex, chat.id, "@@limits 42 18\n@@say measured");
		const after = await settled(alex, chat.id);
		const used = lastAgent(after).turnUsage!;
		expect(used.outputTokens).toBe(64);
		expect(used.inputTokens).toBeGreaterThan(0);
		// The owner was told during the turn, on their own channel.
		await until(() => alexEvents.slice(mark).some((e) => e.name === "agent.limits"), 5000, "the limits event");
		const told = alexEvents.slice(mark).find((e) => e.name === "agent.limits")!.payload as { chatId: string; limits: AgentLimits };
		expect(told.chatId).toBe(chat.id);
		expect(told.limits.windows.map((w) => [w.kind, w.usedPercent])).toEqual([["five_hour", 42], ["weekly", 18]]);

		const mine = await alex.json<ChatUsage>(`/v1/chats/${chat.id}/usage`);
		expect(mine.totals.turns).toBe(before.totals.turns + 1);
		expect(mine.totals.outputTokens).toBe(before.totals.outputTokens + 64);
		expect(mine.limits?.windows.map((w) => w.kind)).toEqual(["five_hour", "weekly"]);
		expect(mine.limits?.windows[0]!.resetsAt).toBeTruthy();
		// Someone else sees how much the conversation used, not the owner's plan.
		const theirs = await hannah.json<ChatUsage>(`/v1/chats/${chat.id}/usage`);
		expect(theirs.totals).toEqual(mine.totals);
		expect(theirs.limits).toBeNull();
		expect((await mallory.request(`/v1/chats/${chat.id}/usage`)).status).toBe(404);
	}, 60_000);
});

describe("agent sign-ins that hold up: dropped links, refreshed tokens, races", () => {
	let accountId: string;
	const accounts = async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts;
	const loginPhase = async (id: string) => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${id}/login`)).phase;
	// Sign-ins are sealed for the org vault (decision 22): what an account holds is read by opening its envelope on
	// the runner, the only place that can.
	const stored = async (id: string) => {
		const [copy] = await stack.api.deps.sealed.copies("user", alex.id, `agent:${id}`);
		if (copy) return runner.test.runner.vault.open(copy.envelope, sealedAad("user", alex.id, copy.id));
		const found = await stack.api.deps.secrets.read("user", alex.id, `agent:${id}`);
		return found.state === "ok" ? found.value : null;
	};
	/** A bundle as a runner hands it back: sealed for the person's vaults, with its digest. */
	const sealedOf = async (bundle: string) => runner.test.runner.vault.sealBundle(await stack.api.deps.vaults.userTargets(alex.id), bundle);
	/** Puts the account back to holding `bundle`. */
	const restore = async (bundle: string) => {
		const b = await sealedOf(bundle);
		await stack.api.deps.sealed.putCopies("user", alex.id, `agent:${accountId}`, b.copies, new Set(b.copies.map((c) => c.vaultId)), b.digest);
	};
	const unpack = (bundle: string) => {
		const tar = Bun.spawnSync(["tar", "-xzOf", "-", "./credentials.json"], { stdin: Buffer.from(bundle, "base64") });
		return JSON.parse(tar.stdout.toString()) as { token: string; refreshedAt?: number };
	};
	const linkBack = () => until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");

	test("signing in again after the account was signed out: the new sign-in is the one in use, and a message runs with it", async () => {
		// From the test before: the account in use was refused by the provider.
		const old = (await accounts()).find((a) => a.provider === "fake" && a.isActive)!;
		expect(old.status).toBe("expired");
		// The chat card signs in a new account beside it (as an older web app did).
		const fresh = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		await alex.json(`/v1/agent-accounts/${fresh.id}/login`, { json: {} });
		await until(async () => (await loginPhase(fresh.id)) === "awaiting_code", 10_000, "the sign-in URL");
		await alex.json(`/v1/agent-accounts/${fresh.id}/login/code`, { json: { code: "letmein" } });
		await until(async () => (await loginPhase(fresh.id)) === "authorized", 10_000, "authorized");
		const now = await accounts();
		expect(now.find((a) => a.id === fresh.id)).toMatchObject({ status: "active", isActive: true });
		expect(now.find((a) => a.id === old.id)).toMatchObject({ status: "expired", isActive: false });
		// "Send it now" right after: the turn runs with the account just connected.
		expect((await stack.api.deps.agents.resolve(alex.id, { provider: "fake" })).accountId).toBe(fresh.id);
		accountId = fresh.id;
	}, 60_000);

	test("a sign-in survives the runner's link dropping before the code is pasted", async () => {
		const mark = alexEvents.length;
		await alex.json(`/v1/agent-accounts/${accountId}/login`, { json: {} });
		await until(async () => (await loginPhase(accountId)) === "awaiting_code", 10_000, "the sign-in URL");
		// The laptop sleeps, or the network blinks: the API loses the runner for a moment.
		stack.api.deps.links.drop(runner.runnerId, "test: link blip");
		// The code is pasted while the runner is still away.
		expect((await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein" } })).phase).toBe("verifying");
		await linkBack();
		await until(async () => (await loginPhase(accountId)) === "authorized", 15_000, "authorized after the reconnect");
		const phases = alexEvents.slice(mark).filter((e) => e.name === "agent.login").map((e) => (e.payload as AgentLoginState).phase);
		expect(phases).not.toContain("error");
		expect((await accounts()).find((a) => a.id === accountId)).toMatchObject({ status: "active", isActive: true });
		expect(runner.test.runner.logins.size).toBe(0);
	}, 60_000);

	test("a turn survives the runner's link dropping, and tokens it refreshes are stored", async () => {
		const before = (await stored(accountId))!;
		expect(unpack(before).refreshedAt).toBeUndefined();
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await say(alex, chat.id, "@@signedin\n@@sleep 6000\n@@say done", { provider: "fake" });
		// The CLI refreshes as it starts; the link drops while it is still working.
		await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the turn to run");
		await Bun.sleep(3500);
		stack.api.deps.links.drop(runner.runnerId, "test: link blip mid-turn");
		await linkBack();
		const after = await settled(alex, chat.id);
		// The agent kept working through the drop, and the chat picked it up again.
		expect(after.status).toBe("idle");
		const reply = after.messages.filter((m) => m.role === "agent").at(-1)!;
		expect(reply.error).toBeNull();
		expect(reply.text).toContain("done");
		await until(async () => unpack((await stored(accountId))!).refreshedAt !== undefined, 10_000, "the refreshed tokens to be stored");
		expect((await accounts()).find((a) => a.id === accountId)!.status).toBe("active");
	}, 60_000);

	test("an older turn cannot overwrite a newer refresh, and its refusal does not sign the account out", async () => {
		const { agents } = stack.api.deps;
		const current = (await stored(accountId))!;
		// Two turns started from the same bundle; the first one's refresh is stored.
		const a = await agents.beginTurn("turn_a", alex.id, await agents.resolve(alex.id, { provider: "fake" }));
		const refreshedByA = `${current}A`;
		expect(await agents.returnCredentials(accountId, bundleDigest(current), await sealedOf(refreshedByA), { userId: alex.id, turnId: "turn_a" })).toBe(true);
		// The second was handed the bundle before A's refresh was stored (it raced A); its stale copy comes back later.
		const b = { ...a, sealed: { kind: "credentials" as const, digest: bundleDigest(current) } };
		expect(await agents.returnCredentials(accountId, bundleDigest(current), await sealedOf(`${current}B`), { userId: alex.id })).toBe(false);
		expect(await stored(accountId)).toBe(refreshedByA);
		// Its CLI was refused with the spent refresh token: that is the race, not a signed-out account.
		await agents.rejected("turn_b", b, alex.id);
		expect((await accounts()).find((x) => x.id === accountId)!.status).toBe("active");
		agents.endTurn("turn_a");
		// Someone else's runner cannot hand credentials back for this account.
		const malloryOrg = (await mallory.json<{ orgs: { id: string }[] }>("/v1/orgs")).orgs[0]!.id;
		const theirs = await mallory.json<{ runner: { id: string } }>(`/v1/orgs/${malloryOrg}/runners`, { json: { name: "elsewhere" } });
		await expect(agents.returnCredentials(accountId, bundleDigest(refreshedByA), "x", { runnerId: theirs.runner.id })).rejects.toThrow();
		await restore(current);
	});

	test("a second turn of the same account waits for the first one's refresh and starts from it", async () => {
		const { agents } = stack.api.deps;
		const current = (await stored(accountId))!;
		const first = await agents.beginTurn("turn_1", alex.id, await agents.resolve(alex.id, { provider: "fake" }));
		expect(first.credentials).toBeUndefined();
		expect(first.sealed).toEqual({ kind: "credentials", digest: bundleDigest(current) });
		const second = agents.beginTurn("turn_2", alex.id, await agents.resolve(alex.id, { provider: "fake" }));
		await Bun.sleep(100);
		expect(await agents.returnCredentials(accountId, bundleDigest(current), await sealedOf(`${current}1`), { userId: alex.id, turnId: "turn_1" })).toBe(true);
		expect((await second).sealed!.digest).toBe(bundleDigest(`${current}1`));
		expect(await stored(accountId)).toBe(`${current}1`);
		agents.endTurn("turn_1");
		agents.endTurn("turn_2");
		await restore(current);
	});

	test("a sign-in from before the vault this server cannot read (its master key changed) is refused but not marked signed out", async () => {
		const secrets = stack.api.deps.secrets;
		const current = (await stored(accountId))!;
		await stack.api.deps.sealed.delete("user", alex.id, `agent:${accountId}`);
		await secrets.put("user", alex.id, `agent:${accountId}`, current);
		const read = secrets.read.bind(secrets);
		secrets.read = async () => ({ state: "unreadable" as const });
		try {
			await expect(stack.api.deps.agents.resolve(alex.id, { provider: "fake" })).rejects.toThrow(/master key/);
		} finally {
			secrets.read = read;
			await restore(current);
			await secrets.delete("user", alex.id, `agent:${accountId}`);
		}
		expect((await accounts()).find((a) => a.id === accountId)!.status).toBe("active");
		expect((await stack.api.deps.agents.resolve(alex.id, { provider: "fake" })).accountId).toBe(accountId);
	});
});

describe("sheets", () => {
	test("a message sent from a sheet takes its context from that sheet: its pins, and mirrors as their sources", async () => {
		const dev = await alex.json<{ id: string; docId: string }>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Dev" } });
		// The first sheet has a pin of its own, which is not Dev's business.
		const firstPin = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => {
			const pin = addBlock(doc, { type: "note", x: 400, y: 60, title: "Workspace house rules", pinned: true });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(pin.id)), "# Workspace house rules\n", "test");
			return pin.id;
		});
		const devPin = await rooms().edit(dev.docId, runner.runnerId, (doc) => {
			const pin = addBlock(doc, { type: "note", x: 0, y: 0, title: "Dev rules", pinned: true });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(pin.id)), "# Dev rules\n\nTests first.\n", "test");
			// The workspace note "Bulk select", shown on Dev and pinned there.
			addBlock(doc, { type: "mirror", x: 300, y: 0, source: { doc: docIds.workspace(wsId), block: noteId }, pinned: true });
			// Turned off on Dev: not part of its context.
			addBlock(doc, { type: "mirror", x: 600, y: 0, source: { doc: docIds.workspace(wsId), block: noteId }, pinned: true, hidden: true });
			return pin.id;
		});
		// Another canvas, "Cutroom", with a pin of its own: a canvas's pins are its own context, so Dev's chat and projects never see it.
		const cutroom = await alex.json<{ id: string; docId: string }>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Cutroom" } });
		const cutroomPin = await rooms().edit(cutroom.docId, runner.runnerId, (doc) => {
			const pin = addBlock(doc, { type: "note", x: 0, y: 0, title: "Cutroom rules", pinned: true });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(pin.id)), "# Cutroom rules\n", "test");
			return pin.id;
		});
		const prompts: string[] = [];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			if (method === "agent.turn") prompts.push((params as { prompt: string }).prompt);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
		const chatId = (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id;
		try {
			await say(alex, chatId, "@@say on cutroom", { sheetId: cutroom.id });
			await settled(alex, chatId);
			await say(alex, chatId, "@@say ok", { sheetId: dev.id });
			await settled(alex, chatId);
		} finally {
			links.openStream = open;
		}
		// The same chat, moved to another canvas: each turn reads that canvas's pins and the workspace's, never another canvas's.
		const onCutroom = prompts.find((prompt) => prompt.includes("<message>\n@@say on cutroom\n</message>"))!;
		expect(onCutroom).toContain(`sheets/${cutroom.id}/canvas/`);
		expect(onCutroom).toContain("Cutroom rules");
		expect(onCutroom).toContain("Workspace house rules");
		expect(onCutroom).not.toContain("Dev rules");
		expect(prompts.at(-1)).not.toContain("Cutroom rules");
		const context = prompts.at(-1)!.match(/<context>\n([\s\S]*?)\n<\/context>/)![1]!;
		expect(context).toStartWith("Nothing was selected, so only the pinned blocks of sheet “Dev” are listed.");
		expect(context).toContain(`- NOTE “Dev rules” [block ${devPin}] — sheets/${dev.id}/canvas/${devPin}.md, sheets/${dev.id}/.yard/canvas/${devPin}.json (pinned: always relevant)`);
		// A mirror is the block it shows, from its own sheet.
		expect(context).toContain(`- NOTE “Bulk select” [block ${noteId}] — canvas/${noteId}.md, .yard/canvas/${noteId}.json (on the tab “Canvas”) (pinned: always relevant)`);
		expect(context.split("\n").filter((l) => l.includes("Bulk select"))).toHaveLength(1);
		// What is pinned in the workspace's own document is context too, whatever canvas the message comes from.
		expect(context).toContain("Workspace house rules");
		// Its text is the note's file, not copied into the prompt.
		expect(prompts.at(-1)).not.toContain("Select many assets at once");

		// Create spec from Dev: the project starts from Dev's blocks, the mirrored note as its source's content.
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Ship Dev rules", sheetId: dev.id } });
		expect([...made.links].sort()).toContain(devPin);
		await until(async () => { const c = await container(made.id); if (c.error) throw new Error(c.error); return existsSync(join(runner.test.runner.account(wsId).home, made.slug, "canvas", `${noteId}.md`)); }, 20_000, "seeded from the sheet");
		const projectDir = join(runner.test.runner.account(wsId).home, made.slug);
		expect(readFileSync(join(projectDir, "canvas", `${devPin}.md`), "utf8")).toContain("Tests first.");
		expect(readFileSync(join(projectDir, "canvas", `${noteId}.md`), "utf8")).toContain("Select many assets at once");
		expect(existsSync(join(projectDir, "canvas"))).toBe(true);
		// A sheet that is not the caller's is refused like one that does not exist.
		expect((await alex.request(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "x", sheetId: "sht_0000000000000000000000000z" } })).status).toBe(404);
		// The workspace's pin comes along: a new project gets what is pinned in the workspace's documents of docs, and nothing of another canvas.
		expect(made.links).toContain(firstPin);
		expect(made.links).not.toContain(cutroomPin);
		await settled(alex, (await container(made.id)).chatId!, 30_000);
	}, 90_000);

	test("with nothing selected the context is what the sender's account says: the whole workspace lists every tab's blocks, and a selection wins", async () => {
		const loose = await rooms().edit(docIds.workspace(wsId), runner.runnerId, (doc) => addBlock(doc, { type: "note", x: 900, y: 60, title: "Loose ends" }).id);
		const prompts: string[] = [];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			if (method === "agent.turn") prompts.push((params as { prompt: string }).prompt);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
		/** The context of the turn that carried this message (other chats' turns go through the same link). */
		const contextOf = (message: string) => prompts.find((prompt) => prompt.includes(`<message>\n${message}\n</message>`))!.match(/<context>\n([\s\S]*?)\n<\/context>/)![1]!;
		const chatId = (await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`)).id;
		try {
			// An account that never chose: only the pinned blocks, as before the setting.
			await say(alex, chatId, "@@say as before");
			await settled(alex, chatId);
			expect(contextOf("@@say as before")).toStartWith("Nothing was selected, so only the pinned blocks are listed.");
			expect(contextOf("@@say as before")).not.toContain(`[block ${loose}]`);

			await alex.json("/v1/auth/me/preferences", { method: "PATCH", json: { context: { workspace: "workspace" } } });
			await say(alex, chatId, "@@say the whole workspace");
			await settled(alex, chatId);
			const whole = contextOf("@@say the whole workspace");
			expect(whole).toStartWith("Nothing was selected, so every block of the workspace's canvases is listed:");
			expect(whole).toContain(`[block ${loose}]`);
			// The other tab's blocks too, each once: its pin is not listed again with the rest of its tab.
			expect(whole.split("\n").filter((l) => l.includes("“Dev rules”"))).toHaveLength(1);
			expect(whole).toContain("(on the tab “Dev”)");

			// A selection wins: the selected block and the pins, as for anyone.
			await say(alex, chatId, "@@say a selection", { contextBlockIds: [noteId] });
			await settled(alex, chatId);
			const picked = contextOf("@@say a selection");
			expect(picked).not.toContain("Nothing was selected");
			expect(picked).toContain(`[block ${noteId}]`);
			expect(picked).not.toContain(`[block ${loose}]`);
		} finally {
			links.openStream = open;
			await alex.json("/v1/auth/me/preferences", { method: "PATCH", json: { context: { workspace: "pinned" } } });
		}
	}, 90_000);
});

describe("moving the workspace to another runner", () => {
	test("its agents pause and carry on over there, the old copy is frozen meanwhile, and chats and projects come along", async () => {
		const second = await stack.startRunner(alex, orgId, "debian-runner-hel-1");
		// The sign-ins are sealed for the org vault: an admin lets the new runner hold it before the workspace moves there.
		await alex.json(`/v1/orgs/${orgId}/vault/grants/${second.runnerId}`, { method: "POST", json: {} });
		await until(() => second.test.runner.vault.vaultIds.length > 0, 8000, "the new runner to hold the vault");
		const projects = await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`);
		expect(projects.containers.length).toBeGreaterThan(0);
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await settled(alex, chat.id);
		await say(alex, chat.id, "@@say working before the move\n@@sleep 20000\n@@say never");
		await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the turn to run");
		const before = (await chatOf(alex, chat.id)).messages.length;

		// The new runner waits before it unpacks, so the old copy can be looked at while it is frozen.
		const registry = second.test.runner.registry as unknown as { streams: Map<string, (p: unknown, stream: unknown) => unknown> };
		const unpack = registry.streams.get("workspace.import")!;
		let reached = false;
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		registry.streams.set("workspace.import", async (p, stream) => {
			reached = true;
			await held;
			return unpack(p, stream);
		});
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: second.runnerId } });
		await until(() => reached, 20_000, "the copy to start");
		// The agent stopped: its turn is paused, not failed.
		expect((await chatOf(alex, chat.id)).status).not.toBe("running");
		const old = runner.test.runner.registry;
		const root = { workspaceId: wsId, scope: "workspace" as const };
		await expect(old.dispatch("fs.write", { root, path: "uploads/late.txt", content: "too late" })).rejects.toMatchObject({ code: "workspace_frozen" });
		await expect(old.dispatch("fs.list", { root, path: "" })).resolves.toBeTruthy();
		release();

		await until(async () => {
			const ws = await alex.json<{ status: string; runner: { id: string } | null; error: string | null }>(`/v1/workspaces/${wsId}`);
			if (ws.error) throw new Error(ws.error);
			return ws.status === "ready" && ws.runner?.id === second.runnerId;
		}, 60_000, "the move");
		const after = await settled(alex, chat.id, 30_000);
		// The whole conversation is there, the pause says why, and the agent carried on on the new runner.
		expect(after.messages.length).toBeGreaterThan(before);
		expect(after.messages.some((m) => m.role === "user" && m.text.includes("working before the move"))).toBe(true);
		expect(after.messages.some((m) => m.error?.message.includes("moves to another runner"))).toBe(true);
		expect(lastAgent(after).error).toBeNull();
		expect(after.status).toBe("idle");
		// Every project is there, with its worktrees, on the new runner.
		const there = second.test.runner.account(wsId).home;
		for (const c of projects.containers) expect(existsSync(join(there, c.slug))).toBe(true);
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers.map((c) => c.id)).toEqual(projects.containers.map((c) => c.id));
		await until(() => runner.test.runner.accounts.lookup(wsId) === null, 10_000, "the old runner to let go");
	}, 120_000);
});

describe("background work", () => {
	const project = (instructions: string) => alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions, flow: "direct", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	const stillRunning = (seconds: string) => Bun.spawnSync(["ps", "-eo", "args="], { stdout: "pipe" }).stdout.toString().split("\n").some((line) => [`sleep ${seconds}`, `sh -c sleep ${seconds}`].includes(line.trim()));
	const doneNotices = async (title: string) => (await alex.json<{ notifications: Notification[] }>("/v1/notifications")).notifications.filter((n) => n.kind === "done" && n.title.includes(title));

	test("a turn that ends with a process running keeps the project working; the agent resumes in the same chat when it exits, and only then is it done", async () => {
		events.length = 0;
		const made = await project("Run the slow suite\n@@todo Start the suite\n@@step 1\n@@bg sleep 3.2\n@@say The suite runs in the background.");
		await until(async () => (await container(made.id)).agentState === "background", 40_000, "the background state");
		const waiting = await container(made.id);
		// Every to-do is completed, yet the project is not done: its work still runs.
		expect(waiting).toMatchObject({ status: "ready", agentState: "background" });
		expect(waiting.plan.every((t) => t.status === "completed")).toBe(true);
		expect(waiting.background).toEqual([expect.objectContaining({ state: "running", command: expect.stringContaining("sleep 3.2"), startedAt: expect.any(String) })]);
		expect(await doneNotices("Run the slow suite")).toEqual([]);
		const chat = await chatOf(alex, waiting.chatId);
		expect(chat.status).toBe("background");
		expect(chat.background).toHaveLength(1);
		// Background work is the chat's own: told on its channel, never on the workspace's.
		expect(events.some((e) => e.name === "chat.background")).toBe(false);
		expect(chat.background[0]).toMatchObject({ state: "running" });
		expect(events.some((e) => e.name === "container.status" && (e.payload as { agentState: string }).agentState === "background")).toBe(true);

		// The sleep exits: nobody writes, yet the agent picks the work up in the same chat, and that turn decides "done".
		await until(async () => (await container(made.id)).status === "done", 40_000, "done after the resume");
		expect(stillRunning("3.2")).toBe(false);
		const after = await settled(alex, waiting.chatId);
		const roles = after.messages.map((m) => m.role);
		expect(roles.filter((r) => r === "agent")).toHaveLength(2);
		expect(after.messages.find((m) => m.role === "system" && m.text.includes("background work ended"))).toBeDefined();
		expect(after.messages.filter((m) => m.role === "user")).toHaveLength(1);
		expect(after.background).toEqual([]);
		expect((await container(made.id)).agentState).toBe("idle");
		expect(await doneNotices("Run the slow suite")).toHaveLength(1);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("Stop on one background process ends it, another organization cannot, and the agent still resumes after", async () => {
		const made = await project("Serve the preview\n@@todo Start the server\n@@step 1\n@@bg sleep 60.7\n@@bg sleep 60.8");
		await until(async () => (await container(made.id)).agentState === "background", 40_000, "the background state");
		const chat = await chatOf(alex, (await container(made.id)).chatId);
		expect(chat.background).toHaveLength(2);
		const first = chat.background.find((p) => p.command.includes("60.7"))!;
		const path = `/v1/chats/${chat.id}/background/${encodeURIComponent(first.id)}/stop`;
		expect((await mallory.request(path, { json: {} })).status).toBe(404);
		expect((await alex.request(`/v1/chats/${chat.id}/background/${encodeURIComponent(`${first.turnId}:1`)}/stop`, { json: {} })).status).toBe(404);
		expect(await hannah.json<{ stopped: boolean }>(path, { json: {} })).toEqual({ stopped: true });
		expect(stillRunning("60.7")).toBe(false);
		expect(stillRunning("60.8")).toBe(true);
		const one = await chatOf(alex, chat.id);
		expect(one.status).toBe("background");
		expect(one.background.find((p) => p.id === first.id)).toMatchObject({ state: "stopped", stoppedBy: "Hannah Lee" });

		const second = one.background.find((p) => p.command.includes("60.8"))!;
		expect(await alex.json<{ stopped: boolean }>(`/v1/chats/${chat.id}/background/${encodeURIComponent(second.id)}/stop`, { json: {} })).toEqual({ stopped: true });
		// Nothing runs any more: the agent picks up what is left, told that both were stopped (so its plan stays open).
		await until(async () => (await chatOf(alex, chat.id)).messages.filter((m) => m.role === "agent").length === 2, 40_000, "the resume turn");
		const after = await settled(alex, chat.id);
		expect(after.messages.filter((m) => m.role === "agent").at(-1)!.text).toContain("stopped before it finished");
		expect(after.background).toEqual([]);
		expect((await container(made.id)).status).toBe("ready");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("after a restart the work is watched again, and the agent resumes when it ends", async () => {
		const made = await project("Build the docs\n@@todo Build\n@@step 1\n@@bg sleep 6.3");
		await until(async () => (await container(made.id)).agentState === "background", 40_000, "the background state");
		// The runner forgets what it watched (as after its own restart), and the API restarts too: the API asks again.
		runner.test.runner.background.stopAll();
		await stack.restartApi();
		await until(async () => (await container(made.id)).status === "done", 60_000, "done after the resume");
		expect(stillRunning("6.3")).toBe(false);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("a new session in the project stops what an earlier one left behind and says which; Stop on the project ends its background work", async () => {
		const made = await project("Try the dev server\n@@todo Start\n@@step 1\n@@bg sleep 70.4");
		await until(async () => (await container(made.id)).agentState === "background", 40_000, "the background state");
		const chatId = (await container(made.id)).chatId;
		// A message meanwhile is a normal turn: it is told what still runs, and the work stays followed.
		const asked = await say(alex, chatId, "@@say Checking on it.");
		expect(asked.status).toBe(200);
		await until(async () => (await chatOf(alex, chatId)).messages.filter((m) => m.role === "agent").length === 2, 30_000, "the chat turn");
		expect(stillRunning("70.4")).toBe(true);
		expect((await chatOf(alex, chatId)).status).toBe("background");

		// A turn that fails leaves its process behind, unfollowed: the next session stops it, says so, and keeps the followed one.
		await say(alex, chatId, "@@bg sleep 80.1\n@@fail The build broke.");
		await until(async () => (await chatOf(alex, chatId)).messages.filter((m) => m.role === "agent").length === 3, 30_000, "the failing turn");
		expect(stillRunning("80.1")).toBe(true);
		await say(alex, chatId, "@@say Again.");
		await until(async () => (await chatOf(alex, chatId)).messages.filter((m) => m.role === "agent").length === 4, 30_000, "the next turn");
		const line = (await chatOf(alex, chatId)).messages.find((m) => m.role === "system" && m.text.startsWith("Stopped 1 process left from the previous session"));
		expect(line?.text).toContain("sleep 80.1");
		expect(stillRunning("80.1")).toBe(false);
		expect(stillRunning("70.4")).toBe(true);

		// Stop on the project ends it, and nothing resumes.
		await alex.json(`/v1/containers/${made.id}/stop`, { json: {} });
		expect(stillRunning("70.4")).toBe(false);
		const stopped = await chatOf(alex, chatId);
		expect(stopped.background).toEqual([]);
		expect(stopped.status).toBe("idle");
		expect((await container(made.id)).agentState).toBe("idle");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);
});

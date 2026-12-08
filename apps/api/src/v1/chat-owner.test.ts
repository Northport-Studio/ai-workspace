/**
 * Only a chat's owner carries it on: its turns run on their agent account. Anyone else is refused (`not_your_chat`) and
 * summarizes it into a chat of their own instead (`continue`), which their own agent writes, on their own account.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { compactedStart } from "@yard/shared/chat";
import type { Chat } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import * as Y from "yjs";
import { runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { plainChatPath } from "../testing/plain-chat.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const SUMMARY = "Goal: ship the thumbnail worker. Done: the queue. Next: retries.";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
/** Prompts of chat turns (with tools) and of one-shot questions (without), in order. */
const turns: string[] = [];
const asked: { prompt: string; provider: string }[] = [];
const ends: (() => void)[] = [];
/** The provider the next resolve gives: `codex` cannot answer a one-shot question. */
let provider = "fake";

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
const chatOf = async (who: TestUser, id: string) => json<Chat>(await who.get(`/v1/chats/${id}`));
/** Ends every turn that runs, until the chat is idle with nothing queued. */
const settle = async (id: string) =>
	until(async () => {
		while (ends.length) ends.shift()!();
		const chat = await chatOf(alex, id);
		return chat.status !== "running" && chat.queue.length === 0;
	}, "the chat to settle");

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" }));
	hannah = await t.signUp("hannah@northport.dev", "Hannah Berg");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();

	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	// A one-shot question (`tools: false`) is answered at once with the summary; a chat turn ends when the test says so.
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string; provider: string; tools?: boolean }) => {
		if (params.tools === false) {
			asked.push({ prompt: params.prompt, provider: params.provider });
			return {
				sid: `q${asked.length}`,
				runnerId: r!.id,
				write() {},
				close() {},
				onData: (listener: (event: unknown) => void) =>
					queueMicrotask(() => {
						listener({ type: "message", text: SUMMARY });
						listener({ type: "done", code: 0 });
					}),
				onEnd() {},
			};
		}
		turns.push(params.prompt);
		return { sid: `s${turns.length}`, runnerId: r!.id, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void ends.push(() => listener({ type: "done", code: 0 })), onEnd() {} };
	}) as never;
	agents.resolve = (async () => ({ provider, model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	// The canvas documents: empty, in memory.
	const docs = new Map<string, Y.Doc>();
	const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	rooms.drop = () => {};
}, 60_000);
afterAll(() => t.close());

describe("only the owner carries a chat on", () => {
	let alexChat: string;

	test("the owner sends in their own chat as before", async () => {
		alexChat = (await json<{ id: string }>(await alex.get(await plainChatPath(alex, wsId)))).id;
		const res = await alex.post(`/v1/chats/${alexChat}/messages`, { text: "Build the thumbnail worker" });
		expect(res.status).toBe(200);
		await settle(alexChat);
		const chat = await chatOf(alex, alexChat);
		expect(chat.messages.some((m) => m.role === "user" && m.text === "Build the thumbnail worker")).toBe(true);
		// No line says the chat changed hands.
		expect(chat.messages.some((m) => m.role === "system" && m.text.includes("continued this chat"))).toBe(false);
	});

	test("someone else's message is refused with not_your_chat, and nothing is queued", async () => {
		const n = turns.length;
		const res = await hannah.post(`/v1/chats/${alexChat}/messages`, { text: "Let me take over" });
		expect(res.status).toBe(409);
		expect((await json<{ code: string }>(res)).code).toBe("not_your_chat");
		const chat = await chatOf(alex, alexChat);
		expect(chat.queue).toEqual([]);
		expect(chat.messages.some((m) => m.text === "Let me take over")).toBe(false);
		expect(turns.length).toBe(n);
	});

	test("the owner calling continue on their own chat gets your_chat", async () => {
		const res = await alex.post(`/v1/chats/${alexChat}/continue`, {});
		expect(res.status).toBe(409);
		expect((await json<{ code: string }>(res)).code).toBe("your_chat");
	});

	test("continue makes a chat of the caller's own that starts from the summary, then their message", async () => {
		const n = asked.length;
		const res = await hannah.post(`/v1/chats/${alexChat}/continue`, { text: "Now add retries" });
		expect(res.status).toBe(200);
		const { chat } = await json<{ chat: Chat }>(res);
		expect(chat.owner?.id).toBe(hannah.id);
		expect(chat.forkedFrom?.chatId).toBe(alexChat);
		// The summary was asked once, of Alex's chat as it stands, with the /compact request.
		expect(asked.length).toBe(n + 1);
		expect(asked.at(-1)!.prompt).toContain("Build the thumbnail worker");
		expect(asked.at(-1)!.prompt).toContain("Summarize this conversation");
		await settle(chat.id);
		const made = await chatOf(hannah, chat.id);
		const said = made.messages.filter((m) => m.role === "user");
		expect(said.map((m) => m.text)).toEqual([compactedStart(SUMMARY), "Now add retries"]);
		expect(said.every((m) => m.author?.id === hannah.id)).toBe(true);
		// Alex's chat is left as it was.
		expect((await chatOf(alex, alexChat)).messages.some((m) => m.text.includes(SUMMARY))).toBe(false);
	});

	test("a caller whose agent cannot answer without tools gets agent_unsupported, and no chat is made", async () => {
		provider = "codex";
		try {
			const before = (await json<{ chats: unknown[] }>(await hannah.get(`/v1/workspaces/${wsId}/chats`))).chats.length;
			const res = await hannah.post(`/v1/chats/${alexChat}/continue`, {});
			expect(res.status).toBe(409);
			expect((await json<{ code: string }>(res)).code).toBe("agent_unsupported");
			expect((await json<{ chats: unknown[] }>(await hannah.get(`/v1/workspaces/${wsId}/chats`))).chats.length).toBe(before);
		} finally {
			provider = "fake";
		}
	});
});

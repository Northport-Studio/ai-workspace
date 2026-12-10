/**
 * Only a chat's owner carries it on: its turns run on their agent account. Anyone else is refused (`not_your_chat`) and
 * summarizes it into a chat of their own instead (`continue`), which their own agent writes, on their own account.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { compactedStart } from "@yard/shared/chat";
import type { Chat } from "@yard/shared/contract";
import { workspaceMember } from "../db/schema/index.ts";
import { fakeRunner, until, type FakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { plainChatPath } from "../testing/plain-chat.ts";

const SUMMARY = "Goal: ship the thumbnail worker. Done: the queue. Next: retries.";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
/** Chat turns (with tools); one-shot questions (without) are in `asked`. */
let fake: FakeRunner;
const asked: { prompt: string; provider: string }[] = [];
/** The provider the next resolve gives: `codex` cannot answer a one-shot question. */
let provider = "fake";

const chatOf = async (who: TestUser, id: string) => json<Chat>(who.get(`/v1/chats/${id}`));
/** Ends every turn that runs, until the chat is idle with nothing queued. */
const settle = async (id: string) =>
	until(async () => {
		while (fake.ends.length) fake.ends.shift()!();
		const chat = await chatOf(alex, id);
		return chat.status !== "running" && chat.queue.length === 0;
	}, "the chat to settle");

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Berg");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "asset-library", name: "Asset library", runnerId });
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();

	fake = fakeRunner(t, runnerId);
	// A one-shot question (`tools: false`) is answered at once with the summary; a chat turn ends when the test says so.
	const turn = links.openStream;
	links.openStream = (async (r: string, method: string, params: { prompt: string; provider: string; tools?: boolean }) => {
		if (params.tools !== false) return turn(r, method as never, params as never);
		asked.push({ prompt: params.prompt, provider: params.provider });
		const answer = (listener: (event: unknown) => void) =>
			queueMicrotask(() => {
				listener({ type: "message", text: SUMMARY });
				listener({ type: "done", code: 0 });
			});
		return { sid: `q${asked.length}`, runnerId, write() {}, close() {}, onData: answer, onEnd() {} };
	}) as never;
	agents.resolve = (async () => ({ provider, model: null, effort: null })) as never;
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
		const n = fake.prompts.length;
		const res = await hannah.post(`/v1/chats/${alexChat}/messages`, { text: "Let me take over" });
		expect(res.status).toBe(409);
		expect((await json<{ code: string }>(res)).code).toBe("not_your_chat");
		const chat = await chatOf(alex, alexChat);
		expect(chat.queue).toEqual([]);
		expect(chat.messages.some((m) => m.text === "Let me take over")).toBe(false);
		expect(fake.prompts.length).toBe(n);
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

/**
 * Chats of a private workspace (private content mode, phase 3): a browser gives its message to the runner over its
 * direct session (`chat.stash`) and the API queues a reference. The runner builds the prompt from references, keeps
 * the message and the reply (`.yard/chats/<chatId>.jsonl`) and streams the reply to the browsers; the API keeps rows
 * with no text and hears only how the turn went.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Chat } from "@yard/shared/contract";
import { bootPrivateOrg, openSession, type PrivateOrg, sessionTicket, storedAnywhere } from "./testing/private.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let vault: PrivateOrg;

const chatOf = (id: string) => alex.json<Chat>(`/v1/chats/${id}`);
async function settled(chatId: string): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live && c.messages.some((m) => m.role === "agent");
	}, 30_000, "the turn to end");
	return chatOf(chatId);
}

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	vault = await bootPrivateOrg(stack, alex);
});
afterAll(() => stack.stop());

describe("private chats", () => {
	test("a message and its reply are kept on the runner; the API stores rows without text", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${vault.wsId}/chat`);
		const session = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);

		// The text itself is refused by the API.
		expect((await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: "PRIVATE-CHAT-5521", provider: "fake" } })).status).toBe(409);

		const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId: chat.id, text: "PRIVATE-CHAT-5521\n@@say PRIVATE-REPLY-8830" });
		const sent = await alex.request(`/v1/chats/${chat.id}/messages`, { json: { ref, provider: "fake" } });
		expect(sent.status).toBe(200);
		const after = await settled(chat.id);

		const [mine, reply] = after.messages;
		expect(after.messages.map((m) => m.role)).toEqual(["user", "agent"]);
		expect(mine).toMatchObject({ text: "", onRunner: true, author: { id: alex.id } });
		expect(reply).toMatchObject({ text: "", onRunner: true, error: null });

		// The browser reads both over its session, and the reply streamed to it there.
		const read = await session.call<{ messages: { id: string; text: string }[] }>("chat.read", { workspaceId: vault.wsId, chatId: chat.id });
		expect(read.messages.find((m) => m.id === mine!.id)?.text).toContain("PRIVATE-CHAT-5521");
		expect(read.messages.find((m) => m.id === reply!.id)?.text).toBe("PRIVATE-REPLY-8830");
		const streamed = session.events.filter((e) => e.name === "chat.delta" && e.payload.kind === "text").map((e) => e.payload.text).join("");
		expect(streamed).toBe("PRIVATE-REPLY-8830");

		// It is a file in the workspace home, synced like the rest; the stash is gone.
		const home = vault.runner.runner.accounts.lookup(vault.wsId)!.home;
		expect(readFileSync(join(home, ".yard", "chats", `${chat.id}.jsonl`), "utf8")).toContain("PRIVATE-REPLY-8830");
		expect(await storedAnywhere(stack, ["PRIVATE-CHAT-5521", "PRIVATE-REPLY-8830"])).toEqual([]);
		session.close();
	}, 90_000);

	test("the next turn is told the earlier messages, read from the runner", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${vault.wsId}/chat`);
		const session = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);
		const turns = vault.runner.runner.turns;
		const run = turns.run.bind(turns);
		const prompts: string[] = [];
		turns.run = ((prepare, params, ...rest) => {
			prompts.push(params.prompt);
			return run(prepare, params, ...rest);
		}) as typeof turns.run;
		try {
			const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId: chat.id, text: "@@say second" });
			await alex.request(`/v1/chats/${chat.id}/messages`, { json: { ref, provider: "fake" } });
			await until(async () => {
				const c = await chatOf(chat.id);
				return c.messages.filter((m) => m.role === "agent").length === 2 && !c.live && c.status !== "running";
			}, 30_000, "the second turn");
		} finally {
			turns.run = run;
		}
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain("PRIVATE-CHAT-5521");
		expect(prompts[0]).toContain("PRIVATE-REPLY-8830");
		expect(prompts[0]).toContain("@@say second");
		const read = await session.call<{ messages: { role: string; text: string }[] }>("chat.read", { workspaceId: vault.wsId, chatId: chat.id });
		expect(read.messages.filter((m) => m.role === "agent").map((m) => m.text)).toEqual(["PRIVATE-REPLY-8830", "second"]);
		session.close();
	}, 90_000);

	test("a link call carrying a prompt is refused by the private runner", async () => {
		await expect(vault.runner.runner.registry.openStream("agent.turn", { workspaceId: vault.wsId, turnId: "evc_x", provider: "fake", prompt: "PRIVATE-PROMPT" }, { write: () => {}, end: () => {} } as never)).rejects.toMatchObject({ code: "private_runner" });
	});
});

// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { forget } from "#lib/state/recall.ts";
import { conversationStream, ItemConversation, messageBody, shownStatus, type ItemAgentChat, type ItemConversationDeps, type StreamInput } from "./conversation.svelte.ts";

const alex = { id: "u1", name: "Alex Kim", image: null };
const mia = { id: "u2", name: "Mia Chen", image: null };

const turn = (id: string, at: string, role: "user" | "agent" | "system", author: { id: string; name: string } | null, text: string, chatId = "c1"): StreamInput["turns"][number] => ({ id, role, author, text, attachments: [], createdAt: at, chatId });
const msg = (id: string, at: string, author = mia, body = "hi", over: Partial<ConversationMessageDto> = {}): ConversationMessageDto =>
	({ id, conversationId: "cv1", seq: 1, author, body, attachments: [], threadRootId: null, alsoInChannel: false, replies: 0, reactions: [], byAgent: false, agent: null, proposal: null, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: at, ...over }) as ConversationMessageDto;
const conv = { id: "cv1", workspaceId: "w1", kind: "item" } as ConversationDto;

describe("what the conversation shows as", () => {
	const chat = (loaded: boolean, failed = false) => ({ loaded, failed });
	test("is loading until both the thread and the box's agent chat are read, so nothing says it is empty before", () => {
		expect(shownStatus("loading", { box: true, looked: true, chat: chat(true) })).toBe("loading");
		expect(shownStatus("ready", { box: true, looked: false, chat: null })).toBe("loading");
		expect(shownStatus("ready", { box: true, looked: true, chat: chat(false) })).toBe("loading");
		expect(shownStatus("ready", { box: true, looked: true, chat: chat(true) })).toBe("ready");
	});

	test("waits for no agent where there is none, and not for one that cannot be read", () => {
		expect(shownStatus("ready", { box: false, looked: false, chat: null })).toBe("ready");
		expect(shownStatus("ready", { box: true, looked: true, chat: null })).toBe("ready");
		expect(shownStatus("ready", { box: true, looked: true, chat: chat(false, true) })).toBe("ready");
		expect(shownStatus("error", { box: true, looked: false, chat: null })).toBe("error");
	});
});

describe("conversationStream", () => {
	test("merges turns and messages by time, with handover lines where the talk changes hands", () => {
		const entries = conversationStream({
			agentName: "Claude",
			turns: [turn("t1", "2026-01-01T10:00:00Z", "user", alex, "Fix the copy"), turn("t2", "2026-01-01T10:01:00Z", "agent", null, "Done"), turn("t3", "2026-01-01T10:05:00Z", "user", mia, "Also the button"), turn("t4", "2026-01-01T10:07:00Z", "user", { id: "u3", name: "Sam Ruiz" }, "And the footer", "c2")],
			messages: [msg("m1", "2026-01-01T10:02:00Z", mia, "Looks good"), msg("m2", "2026-01-01T10:03:00Z", mia, "reply", { threadRootId: "m1" }), msg("m3", "2026-01-01T10:03:30Z", alex, "", { deletedAt: "x" })],
			summaries: [{ chatId: "c1", containerId: "k1", user: alex, summary: "Fixed copy", sharedAt: "2026-01-01T10:06:00Z", mine: true }],
		});
		expect(entries.map((e) => (e.kind === "handover" ? `— ${e.text}` : `${e.kind}:${e.id}`))).toEqual(["turn:t1", "turn:t2", "— Back to the team", "message:m1", "— Mia asked Claude", "turn:t3", "summary:summary:c1", "— Sam's agent took over", "turn:t4"]);
	});

	test("each turn names the agent that wrote it, whoever the next message goes to", () => {
		const by = (provider: string) => ({ agent: { provider, model: null } });
		const entries = conversationStream({
			agentName: "Codex",
			turns: [turn("t1", "2026-01-01T10:00:00Z", "user", alex, "Draft it"), { ...turn("t2", "2026-01-01T10:01:00Z", "agent", null, "Drafted"), ...by("claude") }, turn("t3", "2026-01-01T10:05:00Z", "user", mia, "And test it")],
			messages: [msg("m1", "2026-01-01T09:00:00Z")],
		});
		expect(entries.map((e) => (e.kind === "turn" ? e.provider : e.kind === "handover" ? e.text : e.kind))).toEqual(["message", "Alex asked Claude", "claude", "claude", null]);
	});

	test("keeps the chat's own system lines as lines", () => {
		const entries = conversationStream({ turns: [turn("s1", "2026-01-01T10:00:00Z", "system", null, "Mia took over from Alex.")], messages: [] });
		expect(entries).toEqual([{ kind: "handover", id: "sys:s1", at: "2026-01-01T10:00:00Z", text: "Mia took over from Alex." }]);
	});
});

test("messageBody puts linked objects after the text", () => {
	expect(messageBody({ text: "See this", files: [], links: [{ type: "issue", ref: "item:NORTH-1", title: "Login", href: null }, { type: "link", ref: "https://x.dev/a", title: "x.dev › a", href: "https://x.dev/a" }] })).toBe("See this\n\n[[item:NORTH-1]](Login)\n[x.dev › a](https://x.dev/a)");
});

function deps(over: Partial<ItemConversationDeps> = {}) {
	const posted: { id: string; body: { body: string; attachments: string[] } }[] = [];
	const d: ItemConversationDeps = {
		open: async () => conv,
		messages: async () => [msg("m1", "2026-01-01T10:00:00Z")],
		post: async (id, body) => {
			posted.push({ id, body });
			return msg("m9", "2026-01-01T11:00:00Z", alex, body.body);
		},
		summaries: async () => [],
		...over,
	};
	return { d, posted };
}

describe("ItemConversation", () => {
	test("goes to the team without an agent, and to the agent once there is one (until the toggle says otherwise)", async () => {
		let agent: ItemAgentChat | null = null;
		const sent: { text: string; files: string[] }[] = [];
		const { d, posted } = deps();
		const c = new ItemConversation(d, () => agent);
		await c.load({ itemId: "i1", containerId: null });
		expect(c.status).toBe("ready");
		expect(c.audience).toBe("team");

		expect(await c.send({ text: "Hello team", files: ["uploads/messages/cv1/a.png", "docs/brief.md"], links: [] })).toBe(true);
		expect(posted[0]).toEqual({ id: "cv1", body: { body: "Hello team\n[[file:docs/brief.md]](brief.md)", attachments: ["uploads/messages/cv1/a.png"] } });
		expect(c.messages.map((m) => m.id)).toEqual(["m1", "m9"]);

		agent = { chatId: "c1", messages: [], live: null, send: async (text, files) => (sent.push({ text, files }), true) };
		expect(c.audience).toBe("agent");
		expect(await c.send({ text: "Fix it", files: ["x.txt"], links: [] })).toBe(true);
		expect(sent).toEqual([{ text: "Fix it", files: ["x.txt"] }]);

		c.setAudience("team");
		expect(c.audience).toBe("team");
	});

	test("while the box's agent chat is being read, a message is not turned to the team", () => {
		let agent: ItemAgentChat | null = null;
		let reading = true;
		const c = new ItemConversation({} as ItemConversationDeps, () => agent, () => "Claude", () => null, () => reading);
		expect(c.audience).toBe("agent");
		reading = false;
		expect(c.audience).toBe("team");
		agent = { chatId: "c1", messages: [], live: null, send: async () => true };
		expect(c.audience).toBe("agent");
	});

	test("an item nobody works on: words to the agent start it; to the team they are only a message", async () => {
		const begun: string[] = [];
		let begin: ((text: string) => Promise<boolean>) | null = async (text) => (begun.push(text), true);
		const { d, posted } = deps();
		const c = new ItemConversation(d, () => null, () => "Claude", () => begin);
		await c.load({ itemId: "i1", containerId: null });
		expect([c.hasAgent, c.starts, c.audience]).toEqual([false, true, "agent"]);
		expect(await c.send({ text: "Fix the copy", files: ["a/b.png"], links: [] })).toBe(true);
		expect(begun).toEqual(["Fix the copy\n\n[[file:a/b.png]](b.png)"]);
		c.setAudience("team");
		await c.send({ text: "Who knows this page?", files: [], links: [] });
		expect([begun.length, posted.length]).toEqual([1, 1]);
		// No account to start with: back to the team, whatever was picked.
		c.setAudience("agent");
		begin = null;
		expect(c.audience).toBe("team");
	});

	test("a live message is added once; one of another conversation is not", async () => {
		const { d } = deps();
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		c.receive(msg("m2", "2026-01-01T10:01:00Z"));
		c.receive(msg("m2", "2026-01-01T10:01:00Z", mia, "edited"));
		c.receive(msg("m3", "2026-01-01T10:02:00Z", mia, "x", { conversationId: "other" }));
		expect(c.messages.map((m) => [m.id, m.body])).toEqual([["m1", "hi"], ["m2", "edited"]]);
	});

	test("the same item read again keeps what shows: never back to loading, and a failed read leaves it", async () => {
		forget("item-conversation:");
		const seen: string[] = [];
		let answer = [msg("m1", "2026-01-01T10:00:00Z")];
		let fail = false;
		let c: ItemConversation | null = null;
		const { d } = deps({
			open: async () => (fail ? Promise.reject(new Error("gone")) : conv),
			messages: async () => (seen.push(`${c!.status}:${c!.messages.length}`), answer),
		});
		c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		// The box was made: another target of the same item.
		answer = [...answer, msg("m2", "2026-01-01T10:01:00Z")];
		await c.load({ itemId: "i1", containerId: "k1" });
		expect(seen).toEqual(["loading:0", "ready:1"]);
		expect(c.messages.length).toBe(2);
		fail = true;
		await c.load({ itemId: "i1", containerId: "k1" });
		expect([c.status, c.messages.length]).toEqual(["ready", 2]);

		// Another item starts empty; this one, opened again by a new page, starts from what it showed.
		fail = false;
		const other = c.load({ itemId: "i2", containerId: null });
		expect([c.status, c.messages.length]).toEqual(["loading", 0]);
		await other;
		const again = new ItemConversation(d);
		const back = again.load({ itemId: "i1", containerId: "k1" });
		expect([again.status, again.messages.length]).toEqual(["ready", 2]);
		await back;
	});

	test("a failed send keeps the error; a failed open says so", async () => {
		forget("item-conversation:");
		const { d } = deps({ post: async () => Promise.reject(new Error("No access")) });
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		expect(await c.send({ text: "hi", files: [], links: [] })).toBe(false);
		expect(c.error).toBe("No access");

		const broken = new ItemConversation(deps({ open: async () => Promise.reject(new Error("gone")) }).d);
		await broken.load({ itemId: "i9", containerId: null });
		expect([broken.status, broken.error]).toEqual(["error", "gone"]);
	});
});

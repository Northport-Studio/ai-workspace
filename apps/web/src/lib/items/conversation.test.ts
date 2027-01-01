// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { conversationStream, ItemConversation, messageBody, type ItemAgentChat, type ItemConversationDeps, type StreamInput } from "./conversation.svelte.ts";

const alex = { id: "u1", name: "Alex Kim", image: null };
const mia = { id: "u2", name: "Mia Chen", image: null };

const turn = (id: string, at: string, role: "user" | "agent" | "system", author: { id: string; name: string } | null, text: string, chatId = "c1", seq = Number(id.slice(1))): StreamInput["turns"][number] => ({ id, seq, role, author, text, attachments: [], createdAt: at, chatId });
const msg = (id: string, at: string, author = mia, body = "hi", over: Partial<ConversationMessageDto> = {}): ConversationMessageDto =>
	({ id, conversationId: "cv1", seq: 1, author, body, attachments: [], threadRootId: null, alsoInChannel: false, replies: 0, reactions: [], byAgent: false, agent: null, proposal: null, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: at, ...over }) as ConversationMessageDto;
const conv = { id: "cv1", workspaceId: "w1", kind: "item" } as ConversationDto;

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

	const at = (minute: number) => `2026-01-01T10:${String(minute).padStart(2, "0")}:00Z`;

	test("a chat's turns follow their number, also with equal or earlier times; messages go between by time", () => {
		const entries = conversationStream({
			turns: [turn("z1", at(5), "user", alex, "Go"), turn("a2", at(5), "agent", null, "Done"), turn("m3", at(3), "user", alex, "Again"), turn("b4", at(9), "agent", null, "Done again")],
			messages: [msg("x1", at(4)), msg("x2", at(7))],
		});
		expect(entries.filter((e) => e.kind !== "handover").map((e) => e.id)).toEqual(["x1", "z1", "a2", "m3", "x2", "b4"]);
	});

	test("the same data in any order gives the same entries and handover lines", () => {
		const turns = [turn("t1", at(1), "user", alex, "Go"), turn("t2", at(1), "agent", null, "Done"), turn("u1", at(1), "user", mia, "Mine", "c2"), turn("t3", at(4), "user", alex, "More")];
		const messages = [msg("m1", at(1)), msg("m2", at(1), alex), msg("m3", at(3))];
		const summaries = ["c1", "c2"].map((chatId) => ({ chatId, containerId: "k1", user: alex, summary: chatId, sharedAt: at(2), mine: true }));
		const once = conversationStream({ turns, messages, summaries });
		const again = conversationStream({ turns: structuredClone(turns).reverse(), messages: structuredClone(messages).reverse(), summaries: [...summaries].reverse() });
		expect(again).toEqual(once);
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

/** A promise settled from outside. */
function later<T>() {
	let done!: (value: T) => void;
	let fail!: (err: Error) => void;
	const promise = new Promise<T>((resolve, reject) => ([done, fail] = [resolve, reject]));
	return { promise, done, fail };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("loading the conversation", () => {
	test("is drawn once the messages and the agent's chat are both in", async () => {
		const agent = later<void>();
		const c = new ItemConversation(deps().d);
		const load = c.load({ itemId: "i1", containerId: "k1" }, agent.promise);
		await settle();
		expect([c.status, c.messages.length]).toEqual(["loading", 0]);
		agent.done();
		await load;
		expect([c.status, c.messages.length]).toEqual(["ready", 1]);
	});

	test("the box Start work gave the item keeps the messages on screen and adds the new conversation's", async () => {
		const box = later<ConversationDto>();
		const { d } = deps({
			open: ({ containerId }) => (containerId ? box.promise : Promise.resolve(conv)),
			messages: async (id) => (id === "cv1" ? [msg("m1", "2026-01-01T10:00:00Z")] : [msg("m2", "2026-01-01T10:05:00Z", mia, "new", { conversationId: "cv2" })]),
		});
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		const load = c.load({ itemId: "i1", containerId: "k1" }, new Promise(() => {}));
		await settle();
		expect([c.status, c.messages.map((m) => m.id)]).toEqual(["ready", ["m1"]]);
		box.done({ ...conv, id: "cv2" });
		await load;
		expect(c.messages.map((m) => m.id).sort()).toEqual(["m1", "m2"]);
	});

	test("reading the same item again keeps what is on screen when it fails, and catches up after", async () => {
		let fails = false;
		const c = new ItemConversation(deps({ messages: async () => (fails ? Promise.reject(new Error("offline")) : [msg("m1", "2026-01-01T10:00:00Z")]) }).d);
		await c.load({ itemId: "i1", containerId: null });
		fails = true;
		await c.load({ itemId: "i1", containerId: null });
		expect([c.status, c.error, c.messages.length]).toEqual(["ready", null, 1]);
		fails = false;
		c.messages = [];
		await c.catchUp();
		expect(c.messages.length).toBe(1);
	});

	test("another item clears the first at once, and the first's late answer is dropped", async () => {
		const slow = later<ConversationMessageDto[]>();
		const off: string[] = [];
		const { d } = deps({
			open: async ({ itemId }) => ({ ...conv, id: `cv-${itemId}` }),
			messages: async (id) => (id === "cv-i2" ? slow.promise : [msg(`m-${id}`, "2026-01-01T10:00:00Z")]),
			follow: (followed) => () => void off.push(followed.id),
		});
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		const second = c.load({ itemId: "i2", containerId: null });
		expect([c.status, c.messages, off]).toEqual(["loading", [], ["cv-i1"]]);
		await settle();
		await c.load({ itemId: "i3", containerId: null });
		slow.done([msg("late", "2026-01-01T10:00:00Z")]);
		await second;
		expect(c.messages.map((m) => m.id)).toEqual(["m-cv-i3"]);
		expect(off).toEqual(["cv-i1", "cv-i2"]);
	});

	test("a message that comes during the read shows once, as it came", async () => {
		const read = later<ConversationMessageDto[]>();
		let say: (m: ConversationMessageDto) => void = () => {};
		const c = new ItemConversation(deps({ messages: () => read.promise, follow: (_c, onmessage) => ((say = onmessage), () => {}) }).d);
		const load = c.load({ itemId: "i1", containerId: null });
		await settle();
		say(msg("m1", "2026-01-01T10:00:00Z", mia, "edited"));
		say(msg("m2", "2026-01-01T10:01:00Z"));
		read.done([msg("m1", "2026-01-01T10:00:00Z")]);
		await load;
		expect(c.stream.map((e) => [e.id, "text" in e && e.text])).toEqual([["m1", "edited"], ["m2", "hi"]]);
	});

	test("a connection that comes back reads what was missed, without clearing", async () => {
		let ready: () => void = () => {};
		const list = [msg("m1", "2026-01-01T10:00:00Z")];
		const c = new ItemConversation(deps({ messages: async () => [...list], follow: (_c, _on, onready) => ((ready = onready), onready(), () => {}) }).d);
		await c.load({ itemId: "i1", containerId: null });
		list.push(msg("m2", "2026-01-01T10:01:00Z"));
		ready();
		expect([c.status, c.messages.length]).toEqual(["ready", 1]);
		await settle();
		expect(c.messages.length).toBe(2);
	});
});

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

	test("a live message is added once; one of another conversation is not", async () => {
		const { d } = deps();
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		c.receive(msg("m2", "2026-01-01T10:01:00Z"));
		c.receive(msg("m2", "2026-01-01T10:01:00Z", mia, "edited"));
		c.receive(msg("m3", "2026-01-01T10:02:00Z", mia, "x", { conversationId: "other" }));
		expect(c.messages.map((m) => [m.id, m.body])).toEqual([["m1", "hi"], ["m2", "edited"]]);
	});

	test("catching up reads only the shared summaries again, and a failed read once more", async () => {
		const reads: string[] = [];
		let fails = true;
		const { d } = deps({
			open: async () => (reads.push("open"), fails ? Promise.reject(new Error("offline")) : conv),
			summaries: async () => (reads.push("summaries"), [{ chatId: "c1", containerId: "k1", user: alex, summary: `Read ${reads.length}`, sharedAt: "2026-01-01T10:06:00Z", mine: true }]),
		});
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: "k1" });
		expect(c.status).toBe("error");
		fails = false;
		await c.catchUp();
		expect([c.status, c.messages.length]).toEqual(["ready", 1]);
		reads.length = 0;
		const again = c.catchUp();
		expect(c.status).toBe("ready");
		await again;
		expect(reads).toEqual(["summaries"]);
		expect(c.summaries[0]?.summary).toBe("Read 1");
	});

	test("a failed send keeps the error; a failed open says so", async () => {
		const { d } = deps({ post: async () => Promise.reject(new Error("No access")) });
		const c = new ItemConversation(d);
		await c.load({ itemId: "i1", containerId: null });
		expect(await c.send({ text: "hi", files: [], links: [] })).toBe(false);
		expect(c.error).toBe("No access");

		const broken = new ItemConversation(deps({ open: async () => Promise.reject(new Error("gone")) }).d);
		await broken.load({ itemId: "i1", containerId: null });
		expect([broken.status, broken.error]).toEqual(["error", "gone"]);
	});
});

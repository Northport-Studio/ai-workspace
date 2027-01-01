// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import type { ChatRegistry } from "#lib/chat/chat.svelte.ts";
import { ItemConversation } from "./conversation.svelte.ts";
import { ItemAgentSide } from "./conversation-api.svelte.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A registry whose tabs and chats load when the test says so. Box `k1` has the chat `chat-k1`. */
function setup() {
	const loads: string[] = [];
	const waiting = new Map<string, (ok: boolean) => void>();
	const wait = (what: string) => (loads.push(what), new Promise<boolean>((resolve) => waiting.set(what, resolve)));
	const tabs = new Map<string, { containerId: string; loaded: boolean; mineId: string | null; roomSelected: null; load: () => Promise<boolean> }>();
	const chats = new Map<string, { id: string; loaded: boolean; error: string | null; messages: unknown[]; status: string; live: null; load: () => Promise<boolean> }>();
	const registry = {
		tabs(box: string) {
			if (!tabs.has(box)) {
				const t = { containerId: box, loaded: false, mineId: null as string | null, roomSelected: null, load: () => wait(`tabs ${box}`).then((ok) => ((t.loaded = true), ok && (t.mineId = `chat-${box}`), ok)) };
				tabs.set(box, t);
			}
			return tabs.get(box);
		},
		controller(id: string) {
			if (!chats.has(id)) {
				const c = { id, loaded: false, error: null as string | null, messages: [], status: "idle", live: null, load: () => wait(id).then((ok) => ((c.loaded = true), (c.error = ok ? null : "offline"), ok)) };
				chats.set(id, c);
			}
			return chats.get(id);
		},
		dispose() {},
	};
	const side = new ItemAgentSide(() => null, () => registry as unknown as ChatRegistry);
	const answer = async (what: string, ok = true) => {
		waiting.get(what)!(ok);
		await settle();
	};
	return { side, loads, answer, tabs };
}

describe("ItemAgentSide", () => {
	test("opening the open box again reads nothing; the chat shows once it is read", async () => {
		const { side, loads, answer } = setup();
		const open = side.open("p1", "k1");
		await answer("tabs k1");
		expect([side.status, side.chat()]).toEqual(["loading", null]);
		await answer("chat-k1");
		await open;
		expect([side.status, side.chat()?.chatId]).toEqual(["ready", "chat-k1"]);
		await side.open("p1", "k1");
		expect(loads).toEqual(["tabs k1", "chat-k1"]);
	});

	test("another box drops the chat at once, and the first one's late answer does not bring it back", async () => {
		const { side, answer } = setup();
		void side.open("p1", "k1");
		await answer("tabs k1");
		void side.open("p1", "k2");
		await answer("chat-k1");
		expect(side.controller).toBeNull();
		await answer("tabs k2");
		await answer("chat-k2");
		expect(side.chat()?.chatId).toBe("chat-k2");
		void side.open("p1", "k3");
		expect([side.controller, side.status]).toEqual([null, "loading"]);
	});

	test("another chat I start in the box is shown once it is read", async () => {
		const { side, answer, tabs } = setup();
		void side.open("p1", "k1");
		await answer("tabs k1");
		await answer("chat-k1");
		tabs.get("k1")!.mineId = "chat-new";
		const show = side.show();
		expect(side.chat()?.chatId).toBe("chat-k1");
		await answer("chat-new");
		await show;
		expect(side.chat()?.chatId).toBe("chat-new");
	});

	test("a chat that cannot be read leaves the people's messages, and is tried again", async () => {
		const { side, answer } = setup();
		const message = { id: "m1", conversationId: "cv1", seq: 1, author: { id: "u1", name: "Mia" }, body: "hi", attachments: [], createdAt: "2026-01-01T10:00:00Z" } as unknown as ConversationMessageDto;
		const conv = new ItemConversation(
			{ open: async () => ({ id: "cv1" }) as ConversationDto, messages: async () => [message], post: async () => message, summaries: async () => [] },
			() => side.chat(),
		);
		const load = conv.load({ itemId: "i1", containerId: "k1" }, side.open("p1", "k1"));
		await settle();
		expect(conv.status).toBe("loading");
		await answer("tabs k1", false);
		await load;
		expect([side.status, conv.status, conv.stream.map((e) => e.id)]).toEqual(["failed", "ready", ["m1"]]);
		void side.open("p1", "k1");
		await answer("tabs k1");
		await answer("chat-k1");
		expect(side.status).toBe("ready");
	});
});

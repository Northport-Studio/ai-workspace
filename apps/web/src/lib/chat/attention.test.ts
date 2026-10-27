import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ChatAttention as ChatAttentionType } from "./attention.svelte.ts";

/*
 * The sidebar marks a prototype's row from `ChatAttention` on every page. A prototype's agent works in the block's own
 * chat, which the workspace's chat list leaves out: its state must come from the block chats, read and then followed.
 */

type Event = { name: string; payload: unknown };

const server = {
	chats: [] as unknown[],
	blockChats: [] as unknown[],
	reads: [] as string[],
};

const ok = <T>(data: T) => ({ data, response: new Response(null, { status: 200 }) });

const fakeApi = {
	GET: (path: string) => {
		server.reads.push(path);
		if (path === "/v1/workspaces/{ws}/chats") return Promise.resolve(ok({ chats: server.chats }));
		if (path === "/v1/workspaces/{ws}/block-chats") return Promise.resolve(ok({ chats: server.blockChats }));
		throw new Error(`unexpected GET ${path}`);
	},
};

let listener: ((event: Event) => void) | null = null;
const fakeHub = {
	subscribe: (_channel: string, onEvent: (event: Event) => void) => {
		listener = onEvent;
		return () => (listener = null);
	},
};

mock.module("#lib/api.ts", () => ({ api: fakeApi, ApiRequestError, settle, unwrap }));
mock.module("#lib/realtime/hub.ts", () => ({ hub: fakeHub }));

let ChatAttention: typeof ChatAttentionType;
beforeAll(async () => {
	({ ChatAttention } = await import("./attention.svelte.ts"));
});

let attention: ChatAttentionType;
beforeEach(() => {
	Object.assign(server, { chats: [], blockChats: [], reads: [] });
	attention = new ChatAttention(() => "ws1");
});
afterEach(() => attention.dispose());

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const blockChat = (blockId: string, status: string, working: boolean) => ({ blockId, sheetId: null, chatId: `chat-${blockId}`, title: null, status, working, caption: null, questions: [] });
const emit = (name: string, payload: unknown) => listener?.({ name, payload });

describe("a prototype's own chat", () => {
	test("is read with the workspace's chats: a working one shows on every page", async () => {
		server.blockChats = [blockChat("blk_a", "running", true), blockChat("blk_b", "awaiting_input", false)];
		attention.start();
		await settled();
		expect(attention.working("prototype", "blk_a")).toBe(true);
		expect(attention.needsInput("prototype", "blk_a")).toBe(false);
		expect(attention.working("prototype", "blk_b")).toBe(false);
		expect(attention.needsInput("prototype", "blk_b")).toBe(true);
		expect(attention.count).toBe(1);
	});

	test("follows block-chat.changed after that", async () => {
		attention.start();
		await settled();
		expect(attention.working("prototype", "blk_a")).toBe(false);
		emit("block-chat.changed", { workspaceId: "ws1", ...blockChat("blk_a", "running", true), closed: false });
		expect(attention.working("prototype", "blk_a")).toBe(true);
		emit("block-chat.changed", { workspaceId: "ws1", ...blockChat("blk_a", "idle", false), closed: false });
		expect(attention.working("prototype", "blk_a")).toBe(false);
		emit("block-chat.changed", { workspaceId: "ws1", ...blockChat("blk_a", "awaiting_input", false), closed: false });
		expect(attention.needsInput("prototype", "blk_a")).toBe(true);
		emit("block-chat.changed", { workspaceId: "ws1", ...blockChat("blk_a", "awaiting_input", false), closed: true });
		expect(attention.needsInput("prototype", "blk_a")).toBe(false);
	});

	test("a block chat's chat.status does not read the chat list again", async () => {
		attention.start();
		await settled();
		const before = server.reads.length;
		emit("chat.status", { chatId: "chat-blk_a", containerId: null, blockId: "blk_a", status: "running" });
		await settled();
		expect(server.reads.length).toBe(before);
	});
});

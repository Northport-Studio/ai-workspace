import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
// The runes are compiled for the client (`runes.ts`): its scheduler is the one to flush, not the server build `svelte` resolves to here.
// @ts-expect-error Svelte ships no types for its internal client entry.
import { flush as flushSync } from "svelte/internal/client";
import "#lib/testing/runes.ts";
import type { DocChatsState as DocChatsStateType } from "./doc-chats.svelte.ts";
import type { FakeChatTabs as FakeChatTabsType, FakeLibrary as FakeLibraryType } from "./doc-chats.fake.svelte.ts";

/*
 * A doc's chat column follows the doc open: moving to another doc shows that doc's chat (or a new one), whatever kind
 * of tab was shown; a tab left on another doc, or on none, is flagged; and a question asked on the doc never goes into
 * such a tab. The session and the library are faked: only what `DocChatsState` reads of them.
 */

const created: (string | null)[] = [];
mock.module("$app/navigation", () => ({ goto: async () => {} }));
// Nothing here reaches the API: what the agent picker and dictation ask on their own is left unanswered.
const silent = () => new Promise(() => {});
mock.module("#lib/api.ts", () => ({ api: { GET: silent, POST: silent, PUT: silent, PATCH: silent, DELETE: silent }, ApiRequestError, settle, unwrap }));

let DocChatsState: typeof DocChatsStateType;
let FakeChatTabs: typeof FakeChatTabsType;
let FakeLibrary: typeof FakeLibraryType;
beforeAll(async () => {
	({ DocChatsState } = await import("./doc-chats.svelte.ts"));
	({ FakeChatTabs, FakeLibrary } = await import("./doc-chats.fake.svelte.ts"));
});

function chat(id: string, docId: string | null, extra: Record<string, unknown> = {}) {
	return { id, docId, scope: "workspace", sheetId: null, blockId: null, title: id, messages: 2, status: "idle", lastActivityAt: `2026-11-0${id.length % 9}T00:00:00Z`, createdAt: "2026-11-01T00:00:00Z", ...extra } as never;
}

function setup(chats: unknown[], { loaded = true, docId = "doc_a" }: { loaded?: boolean; docId?: string | null } = {}) {
	try {
		localStorage.clear();
	} catch {
		// No storage in bun: nothing was saved.
	}
	created.length = 0;
	const tabs = new FakeChatTabs();
	tabs.chats = chats as never;
	tabs.loaded = loaded;
	const library = new FakeLibrary();
	library.docs = [
		{ id: "doc_a", title: "Alpha", position: 0 },
		{ id: "doc_b", title: "Beta", position: 1 },
	];
	library.docId = docId;
	const session = {
		workspace: { id: "ws_1", orgId: "org_1" },
		user: { id: "usr_1" },
		sheetId: null,
		sheets: null,
		containers: [],
		chatTabs: tabs,
		chats: { controller: (id: string) => ({ id }), peek: () => undefined, tabs: () => ({ load: async () => {}, selectedId: null }) },
		toast: () => {},
	};
	const state = new DocChatsState(session as never, library as never);
	// A new chat is made on the open doc, as the API would: no request leaves the test.
	state.create = async () => {
		created.push(library.docId);
		const made = chat(`chat_new${created.length}`, library.docId, { messages: 0 });
		tabs.add(made);
		state.show({ kind: "chat", id: (made as { id: string }).id });
		return (made as { id: string }).id;
	};
	flushSync();
	return { state, library, tabs };
}

function open(library: FakeLibraryType, docId: string | null) {
	library.docId = docId;
	flushSync();
}

describe("moving to another doc", () => {
	test("shows the new doc's newest chat, or a new chat when it has none, and back again", () => {
		const { state, library } = setup([chat("chat_a", "doc_a"), chat("chat_b", "doc_b")]);
		expect(state.active).toBe("chat:chat_a");
		open(library, "doc_b");
		expect(state.active).toBe("chat:chat_b");
		open(library, "doc_a");
		expect(state.active).toBe("chat:chat_a");
		// The tabs opened on either doc stay in the strip.
		expect(state.tabs.map((t) => t.id).sort()).toEqual(["chat_a", "chat_b"]);
		library.docs = [...library.docs, { id: "doc_c", title: "Gamma", position: 2 }];
		open(library, "doc_c");
		expect(state.active).toBe("new");
	});

	test("a project or prototype tab opened on one doc gives way on another, and stays in the strip", () => {
		const { state, library } = setup([chat("chat_b", "doc_b")]);
		state.show({ kind: "project", id: "ctr_1" });
		expect(state.tabs.find((t) => t.id === "ctr_1")).toMatchObject({ docId: "doc_a" });
		open(library, "doc_b");
		expect(state.active).toBe("chat:chat_b");
		expect(state.tabs.some((t) => t.id === "ctr_1")).toBe(true);
		// Opened again on the other doc: it is flagged as the first doc's.
		state.show({ kind: "project", id: "ctr_1" });
		expect(state.detached).toEqual({ title: "Alpha" });
		open(library, "doc_a");
		expect(state.active).toBe("project:ctr_1");
		expect(state.detached).toBeNull();
	});

	test("a tab saved before tabs kept their doc gives way, and is flagged as on no doc", () => {
		const { state, library } = setup([chat("chat_b", "doc_b")]);
		state.tabs = [{ kind: "block", id: "blk_1", chatId: null }];
		state.active = "block:blk_1";
		expect(state.detached).toEqual({ title: null });
		open(library, "doc_b");
		expect(state.active).toBe("chat:chat_b");
	});

	test("with no doc open (a prototype's page), the work shown stays", () => {
		const { state, library } = setup([], { docId: null });
		state.show({ kind: "block", id: "blk_1", chatId: null });
		open(library, null);
		expect(state.active).toBe("block:blk_1");
		expect(state.detached).toBeNull();
	});

	test("before the chat list has loaded, the doc left's chat is not kept; the new doc's comes once it loads", () => {
		const { state, library, tabs } = setup([chat("chat_a", "doc_a"), chat("chat_b", "doc_b")]);
		expect(state.active).toBe("chat:chat_a");
		tabs.loaded = false;
		flushSync();
		open(library, "doc_b");
		expect(state.active).toBe("new");
		tabs.loaded = true;
		flushSync();
		expect(state.active).toBe("chat:chat_b");
	});
});

describe("a tab not on the open doc", () => {
	test("a chat of another doc is flagged with that doc, and its tab carries it", () => {
		const { state } = setup([chat("chat_a", "doc_a"), chat("chat_b", "doc_b")]);
		state.show({ kind: "chat", id: "chat_b" });
		expect(state.detached).toEqual({ title: "Beta" });
		expect(state.label({ kind: "chat", id: "chat_b" }).badge).toBe("Beta");
		state.showDocChats();
		expect(state.active).toBe("chat:chat_a");
		expect(state.detached).toBeNull();
	});

	test("a chat on no doc, or on a doc not in this library, is flagged as on no doc", () => {
		const { state } = setup([chat("chat_none", null), chat("chat_far", "doc_elsewhere")]);
		state.show({ kind: "chat", id: "chat_none" });
		expect(state.detached).toEqual({ title: null });
		expect(state.label({ kind: "chat", id: "chat_none" }).badge).toBe("No doc");
		state.show({ kind: "chat", id: "chat_far" });
		expect(state.detached).toEqual({ title: null });
	});
});

describe("asking on the open doc", () => {
	test("reuses the chat shown only when it is on the open doc", async () => {
		const { state } = setup([chat("chat_a", "doc_a"), chat("chat_b", "doc_b"), chat("chat_none", null)]);
		expect(await state.chatForAsk()).toBe("chat_a");
		state.show({ kind: "chat", id: "chat_b" });
		expect(await state.chatForAsk()).toBe("chat_new1");
		state.show({ kind: "chat", id: "chat_none" });
		expect(await state.chatForAsk()).toBe("chat_new2");
		expect(created).toEqual(["doc_a", "doc_a"]);
	});
});

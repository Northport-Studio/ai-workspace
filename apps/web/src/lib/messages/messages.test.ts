// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Container, ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { setItemCopy } from "@yard/shared/ui/dnd/clipboard.ts";
import { readDrop } from "@yard/shared/ui/dnd/item.ts";
import { messageOfDrop } from "./message-drop.ts";
import { MessageFileUse, countReply, messageLinkItem, messageReference, messageUrl, placeMessage, sortConversations, taskFromMessage, useInProjects } from "./messages.svelte.ts";

// The class fields are runes, which only the Svelte compiler turns into signals; here plain values do.
const plain = <T>(value: T) => value;
Object.assign(globalThis, { $state: Object.assign(plain, { raw: plain }) });

const conv = (id: string, lastMessageAt: string | null, createdAt = "2026-12-01T00:00:00Z") => ({ id, kind: "dm", name: id, lastMessageAt, createdAt }) as ConversationDto;
const msg = (id: string, seq: number, body = id) => ({ id, seq, body }) as ConversationMessageDto;

/** The part of DataTransfer a copy and a paste use. */
function clipboard(): DataTransfer {
	const store = new Map<string, string>();
	return {
		get types() {
			return [...store.keys()];
		},
		files: [],
		effectAllowed: "all",
		setData: (type: string, value: string) => void store.set(type, value),
		getData: (type: string) => store.get(type) ?? "",
	} as unknown as DataTransfer;
}

describe("messages", () => {
	test("conversations: the newest message first; one never written in by when it was made", () => {
		const list = sortConversations([conv("a", "2026-12-02T00:00:00Z"), conv("b", null, "2026-12-03T00:00:00Z"), conv("c", "2026-12-04T00:00:00Z")]);
		expect(list.map((c) => c.id)).toEqual(["c", "b", "a"]);
	});

	test("a new reply counts once on its thread's first message", () => {
		const counted = new Set<string>();
		const list = [{ ...msg("root", 1), replies: 0 }, { ...msg("other", 2), replies: 0 }];
		const reply = { ...msg("r1", 3), threadRootId: "root", deletedAt: null } as ConversationMessageDto;
		const once = countReply(list, reply, counted);
		expect(once.map((m) => m.replies)).toEqual([1, 0]);
		expect(countReply(once, { ...reply, body: "edited" }, counted)).toBe(once);
		expect(countReply(once, msg("plain", 4), counted)).toBe(once);
	});

	test("a message's link names who wrote it and where, and reads as a reference", () => {
		const ref = messageReference({ id: "cvm_1", author: { id: "u", name: "Mia", image: null } }, "#launch");
		expect(ref).toBe("[[conversation-message:cvm_1]](Mia in #launch)");
		expect(referencesOfMarkdown(ref).map(entityKey)).toEqual(["conversation-message:cvm_1"]);
	});

	test("a message's link is its address outside the app and its reference inside it", () => {
		const message = { id: "cvm_1", conversationId: "cnv_9", threadRootId: null, author: { id: "u", name: "Mia", image: null } };
		expect(messageUrl(message, "https://useyard.app", "/acme/w/site")).toBe("https://useyard.app/acme/w/site/inbox?c=cnv_9&m=cvm_1");
		expect(messageUrl({ ...message, threadRootId: "cvm_0" }, "https://useyard.app", "/acme/w/site")).toBe("https://useyard.app/acme/w/site/inbox?c=cnv_9&t=cvm_0");
		const item = messageLinkItem(message, "#launch (old)", "https://useyard.app", "/acme/w/site");
		const data = clipboard();
		expect(setItemCopy(data, [item])).toBe(true);
		expect(data.getData("text/plain")).toBe("https://useyard.app/acme/w/site/inbox?c=cnv_9&m=cvm_1");
		const pasted = messageOfDrop(readDrop(data));
		expect(pasted.text).toBe("[[conversation-message:cvm_1]](Mia in #launch old)");
		expect(referencesOfMarkdown(pasted.text).map(entityKey)).toEqual(["conversation-message:cvm_1"]);
	});

	test("a task made from a message: its first line as title, the message as body, a link back and its files", () => {
		const message = { id: "cvm_2", body: "\nShip the [[doc:d1]](price list) by Friday\nand tell Sam", author: { id: "u", name: "Mia", image: null }, attachments: ["uploads/messages/cnv/abcd1234-prices.png"] };
		const task = taskFromMessage(message, "#launch");
		expect(task.title).toBe("Ship the price list by Friday");
		expect(referencesOfMarkdown(task.body).map(entityKey)).toEqual(["file:uploads/messages/cnv/abcd1234-prices.png", "conversation-message:cvm_2"]);
		expect(taskFromMessage({ ...message, body: "x".repeat(200), attachments: [] }, "#launch").title).toHaveLength(120);
		expect(taskFromMessage({ ...message, body: "", attachments: [] }, "#launch").title).toBe("Message from Mia");
	});

	test("a message arriving goes in seq order, and an edit replaces it in place", () => {
		let list = [msg("a", 1), msg("c", 3)];
		list = placeMessage(list, msg("b", 2));
		expect(list.map((m) => m.id)).toEqual(["a", "b", "c"]);
		list = placeMessage(list, msg("b", 2, "edited"));
		expect(list.map((m) => m.body)).toEqual(["a", "edited", "c"]);
		expect(placeMessage(list, msg("d", 4)).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
	});
});

describe("Use in… on a message's file", () => {
	const project = (id: string, extra: Partial<Container> = {}) => ({ id, title: id.toUpperCase(), status: "ready", closedAt: null, createdBy: { id: "me", name: "Me" }, ...extra }) as Container;

	test("offers only my own projects that are open, newest first", () => {
		const list = useInProjects(
			[project("old"), project("theirs", { createdBy: { id: "mia", name: "Mia" } }), project("closed", { closedAt: "2026-12-01T00:00:00Z" }), project("making", { status: "creating" }), project("gone", { createdBy: null }), project("done", { status: "done" }), project("new")],
			"me",
		);
		expect(list).toEqual([
			{ id: "new", title: "NEW" },
			{ id: "done", title: "DONE" },
			{ id: "old", title: "OLD" },
		]);
	});

	test("attaches the message file by its workspace path and name, then says so; a failure says it was not added", async () => {
		const calls: unknown[][] = [];
		const toasts: [string, string | undefined][] = [];
		const refreshed: string[] = [];
		let ok = true;
		const use = new MessageFileUse(
			(text, tone) => toasts.push([text, tone]),
			(id) => refreshed.push(id),
			async (...args) => (calls.push(args), ok),
		);
		const path = "uploads/messages/conv_1/a1b2c3d4-mock.png";
		const pending = use.use(path, { id: "ctr_1", title: "Checkout" });
		expect(use.busy).toBe(path);
		expect(await pending).toBe(true);
		expect(use.busy).toBeNull();
		expect(calls).toEqual([["ctr_1", path, "mock.png"]]);
		expect(refreshed).toEqual(["ctr_1"]);
		ok = false;
		expect(await use.use(path, { id: "ctr_1", title: "Checkout" })).toBe(false);
		expect(toasts).toEqual([
			["Added mock.png to Checkout", "default"],
			["mock.png could not be added to Checkout", "error"],
		]);
		expect(refreshed).toEqual(["ctr_1"]);
	});
});

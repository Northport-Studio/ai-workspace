import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chat, chatMessage, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";

/**
 * A project created from a chat's spec card is recorded on that message (`specsCreated`), so the card says so after a
 * reload and in every open chat. A source outside the workspace, or that is not a spec action, changes nothing.
 */
let t: TestApp;
let wsId: string;
let otherWs: string;
let chatId: string;
let otherChat: string;
let messageId: string;
const published: { channel: string; name: string; payload: unknown }[] = [];

const spec = (title: string) => ({ kind: "spec" as const, title, instructions: title, blocks: [], repos: [], files: [], unresolved: [] });

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	const owner = await t.signUp("owner@northport.dev", "Owner");
	const org = (await (await owner.post("/v1/orgs", { name: "Northport" })).json()) as { id: string };
	const [ws, other] = await db
		.insert(workspace)
		.values([
			{ orgId: org.id, slug: "studio", name: "Studio", status: "ready", createdBy: owner.id },
			{ orgId: org.id, slug: "elsewhere", name: "Elsewhere", status: "ready", createdBy: owner.id },
		])
		.returning();
	wsId = ws!.id;
	otherWs = other!.id;
	chatId = (await db.insert(chat).values({ workspaceId: wsId, userId: owner.id }).returning())[0]!.id;
	otherChat = (await db.insert(chat).values({ workspaceId: otherWs, userId: owner.id }).returning())[0]!.id;
	messageId = (
		await db
			.insert(chatMessage)
			.values({ chatId, seq: 1, role: "agent", text: "Two projects", meta: { actions: [spec("Fix chat cards"), spec("Pinned only"), { kind: "feedback", title: "Videos", summary: "" }] } })
			.returning()
	)[0]!.id;
	const publish = t.deps.broker.publish.bind(t.deps.broker);
	t.deps.broker.publish = (channel, name, payload, except) => {
		published.push({ channel, name, payload });
		publish(channel, name, payload, except);
	};
}, 60_000);
afterAll(() => t.close());

const created = async () => ((await t.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.id, messageId)))[0]!.meta.specsCreated ?? []);

describe("specCreated", () => {
	test("each create from a spec action is appended, by its index, and every open chat is told", async () => {
		await t.deps.chats.specCreated(wsId, { chatId, messageId, index: 0 }, "ctr_a");
		await t.deps.chats.specCreated(wsId, { chatId, messageId, index: 0 }, "ctr_b");
		await t.deps.chats.specCreated(wsId, { chatId, messageId, index: 1 }, "ctr_c");
		expect(await created()).toEqual([
			{ index: 0, containerId: "ctr_a" },
			{ index: 0, containerId: "ctr_b" },
			{ index: 1, containerId: "ctr_c" },
		]);
		// The message itself is on the chat's own channel; the workspace hears only that it changed.
		const last = published.filter((p) => p.name === "chat.message" && p.channel === `chat:${chatId}`).pop()?.payload as { id: string; specsCreated: unknown[] };
		expect(last.id).toBe(messageId);
		expect(last.specsCreated).toHaveLength(3);
	});

	test("a source in another workspace, in another chat, or that is not a spec action changes nothing", async () => {
		const before = await created();
		const told = published.length;
		await t.deps.chats.specCreated(otherWs, { chatId, messageId, index: 0 }, "ctr_x");
		await t.deps.chats.specCreated(wsId, { chatId: otherChat, messageId, index: 0 }, "ctr_x");
		await t.deps.chats.specCreated(wsId, { chatId, messageId, index: 2 }, "ctr_x");
		await t.deps.chats.specCreated(wsId, { chatId, messageId, index: 9 }, "ctr_x");
		await t.deps.chats.specCreated(wsId, { chatId: "cht_missing", messageId: "msg_missing", index: 0 }, "ctr_x");
		expect(await created()).toEqual(before);
		expect(published.length).toBe(told);
	});
});

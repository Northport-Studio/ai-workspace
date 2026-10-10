/**
 * Monitors the agent proposes as chat cards: nothing exists until a person confirms a card, each card creates its
 * monitor once, and only editors of the chat's own workspace may do it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ChatMessage } from "@yard/shared/contract";
import { chat, chatMessage, cronMonitor, flow, monitorEnvironment, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let chatId: string;
let messageId: string;

const path = (index: number) => `/v1/chats/${chatId}/messages/${messageId}/monitors/${index}`;
const message = async () => ((await (await alex.get(`/v1/chats/${chatId}`)).json()) as { messages: ChatMessage[] }).messages.find((m) => m.id === messageId)!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" })).json()) as { url: string };
	vic = await t.signUp("vic@northport.dev", "Vic");
	await vic.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	eve = await t.signUp("eve@elsewhere.dev", "Eve");
	await eve.post("/v1/orgs", { name: "Elsewhere" });
	const d = t.deps.db;
	const [ws] = await d.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", createdBy: alex.id }).returning();
	await d.insert(workspaceMember).values({ workspaceId: ws!.id, userId: vic.id, role: "viewer" });
	const [ch] = await d.insert(chat).values({ workspaceId: ws!.id, containerId: null, userId: alex.id }).returning();
	chatId = ch!.id;
	const actions = [
		{ kind: "monitor", monitor: "environment", name: "production", variables: [{ name: "HOST", value: "https://shop.example" }], secrets: ["TOKEN"] },
		{ kind: "monitor", monitor: "flow", name: "Checkout", schedule: "5m", environment: "production", steps: [{ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/health" }] },
		{ kind: "monitor", monitor: "cron", name: "Nightly backup", schedule: "0 3 * * *" },
		{ kind: "monitor", monitor: "flow", name: "Unused", steps: [{ id: "s1", name: "x", method: "GET", url: "https://x.example" }] },
	];
	const text = `Four monitors.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``;
	const { parseChatActions } = await import("@yard/shared/chat");
	const parsed = parseChatActions(text);
	expect(parsed).toHaveLength(4);
	const [msg] = await d.insert(chatMessage).values({ chatId, seq: 1, role: "agent", text, meta: { actions: parsed } }).returning();
	messageId = msg!.id;
});
afterAll(() => t.close());

describe("monitor proposals", () => {
	test("nothing exists before a person confirms; viewers and outsiders are refused", async () => {
		expect(await t.deps.db.select().from(flow)).toHaveLength(0);
		expect((await vic.post(path(1), {})).status).toBe(403);
		expect((await eve.post(path(1), {})).status).toBe(404);
	});

	test("confirming creates the environment, then the flow using it, then the cron monitor — each once", async () => {
		const env = await alex.post(path(0), {});
		expect(env.status).toBe(200);
		const [stored] = await t.deps.db.select().from(monitorEnvironment);
		expect(stored!.name).toBe("production");
		const created = await alex.post(path(1), { schedule: "10m" });
		expect(created.status).toBe(200);
		const [row] = await t.deps.db.select().from(flow);
		expect(row).toMatchObject({ name: "Checkout", schedule: "10m", active: true, environmentId: stored!.id });
		expect((await alex.post(path(1), {})).status).toBe(409);
		expect((await alex.post(path(2), {})).status).toBe(200);
		expect(await t.deps.db.select().from(cronMonitor)).toHaveLength(1);
		expect((await message()).monitorsCreated.map((m) => [m.index, m.monitor])).toEqual([[0, "environment"], [1, "flow"], [2, "cron"]]);
	});

	test("skipping records it and creates nothing", async () => {
		expect((await alex.post(`${path(3)}/skip`)).status).toBe(200);
		expect((await message()).monitorsSkipped).toEqual([3]);
		expect(await t.deps.db.select().from(flow)).toHaveLength(1);
	});
});

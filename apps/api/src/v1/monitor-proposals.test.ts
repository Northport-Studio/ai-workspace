/**
 * Monitors the agent proposes as chat cards: nothing exists until a person confirms a card, each card makes its
 * monitor once, and only editors of the chat's own workspace may do it. What a card makes is a draft with its block
 * on the tab the chat is on: it does not run, has no URL, and its secrets are named without a value.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, isMonitorBlock, monitorIdOf, readBlocks } from "@yard/shared/canvas";
import type { ChatMessage, CronMonitor, Flow, MonitorEnvironment } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import * as Y from "yjs";
import { chat, chatMessage, cronMonitor, flow, monitorEnvironment, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let chatId: string;
let messageId: string;
let wsId: string;
const docs = new Map<string, Y.Doc>();
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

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
	const [r] = await d.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.23.0", capabilities: caps }).returning();
	const [ws] = await d.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	// The canvas documents live on the runner: here, in memory.
	t.deps.links.isOnline = () => true;
	t.deps.rooms.edit = async (docId, _runnerId, change) => {
		const doc = docs.get(docId) ?? new Y.Doc();
		docs.set(docId, doc);
		let result!: ReturnType<typeof change>;
		doc.transact(() => {
			result = change(doc);
		});
		return result;
	};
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

	test("confirming puts a draft on the chat's tab: the environment, then the flow using it, then the cron monitor, each once", async () => {
		const env = await alex.post(path(0), {});
		expect(env.status).toBe(200);
		const [stored] = await t.deps.db.select().from(monitorEnvironment);
		// A draft is never the workspace's default, and its secret is named but has no value.
		expect(stored).toMatchObject({ name: "production", liveAt: null, isDefault: false, docId: docIds.workspace(wsId) });
		const dto = (await (await alex.get(`/v1/monitors/environments/${stored!.id}`)).json()) as MonitorEnvironment;
		expect(dto.vars.map((v) => [v.name, v.secret, v.set])).toEqual([["HOST", false, true], ["TOKEN", true, false]]);
		expect(dto).toMatchObject({ liveAt: null, missing: ["TOKEN"], ready: false });

		const created = await alex.post(path(1), { schedule: "10m", active: true });
		expect(created.status).toBe(200);
		const [row] = await t.deps.db.select().from(flow);
		// Asking for `active` does not start it: a draft is turned on from its block.
		expect(row).toMatchObject({ name: "Checkout", schedule: "10m", active: false, liveAt: null, nextRunAt: null, environmentId: stored!.id, docId: docIds.workspace(wsId) });
		const flowDto = (await (await alex.get(`/v1/monitors/flows/${row!.id}`)).json()) as Flow;
		expect(flowDto).toMatchObject({ webhookToken: null, missing: [], ready: true });
		expect((await alex.post(path(1), {})).status).toBe(409);

		expect((await alex.post(path(2), {})).status).toBe(200);
		const [cron] = await t.deps.db.select().from(cronMonitor);
		expect(cron).toMatchObject({ liveAt: null, active: false, nextExpectedAt: null });
		const cronDto = (await (await alex.get(`/v1/monitors/cron/${cron!.id}`)).json()) as CronMonitor;
		expect(cronDto).toMatchObject({ pingToken: null, pingUrl: null, ready: true });
		expect((await message()).monitorsCreated.map((m) => [m.index, m.monitor])).toEqual([[0, "environment"], [1, "flow"], [2, "cron"]]);

		// Each has its block on the tab.
		const blocks = readBlocks(docs.get(docIds.workspace(wsId))!).filter(isMonitorBlock);
		expect(blocks.map((b) => [b.type, monitorIdOf(b)]).sort()).toEqual([["cron", cron!.id], ["environment", stored!.id], ["flow", row!.id]].sort());
	});

	test("skipping records it and creates nothing", async () => {
		expect((await alex.post(`${path(3)}/skip`)).status).toBe(200);
		expect((await message()).monitorsSkipped).toEqual([3]);
		expect(await t.deps.db.select().from(flow)).toHaveLength(1);
	});
});

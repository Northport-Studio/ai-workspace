/**
 * Stats: a query written from a question never runs before a person approves it, on any path (run, run all, the
 * refresh worker); approving runs it; a new question keeps the approved query and its result until the new query is
 * approved. And block chats: one per block, not among the workspace's chat tabs, closed to other organizations.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, getBlock } from "@yard/shared/canvas";
import type { Chat, InsightCard, InsightResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasSheet, chat, chatQueue, insightBoard, insightCard, insightSnapshot, insightSource } from "../db/schema/index.ts";
import { type FakeRunner, fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { plainChatPath } from "../testing/plain-chat.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let wsId: string;
let orgId: string;
let sourceId: string;
/** Every query that reached "the database", in order. */
const ran: string[] = [];
let fail: string | null = null;
let docOf: FakeRunner["docOf"];
const RESULT: InsightResult = { columns: ["value"], rows: [{ value: 42 }], truncated: false, durationMs: 3 };

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	vic = await t.addMember(alex, orgId, "vic@northport.dev", "Vic");
	const d = t.deps.db;
	const runnerId = await t.addRunner(orgId, { name: "northport-01" });
	wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
	const [src] = await d.insert(insightSource).values({ orgId, workspaceId: wsId, name: "Shop", display: "db.northport.dev:5432/shop", sslMode: "require", tableStructure: [{ schema: "public", name: "orders", visible: true, columns: [{ name: "total", type: "integer", nullable: false, visible: true }] }] }).returning();
	sourceId = src!.id;
	// The runner is "there": documents are kept here, queries are counted, and turns stay queued (no agent runs).
	({ docOf } = fakeRunner(t, runnerId));
	t.deps.monitors.insights.query = async (_source, text) => {
		ran.push(text);
		if (fail) throw new Error(fail);
		return RESULT;
	};
	(t.deps.chats as unknown as { drain: () => Promise<void> }).drain = async () => {};
});
afterAll(() => t.close());

describe("block chats", () => {
	test("a block has one chat, whoever opens it, and it is not among the workspace's chat tabs", async () => {
		const first = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", title: "Checkout prototype" }));
		expect(first.blockId).toBe("blk_proto");
		expect(first.sheetId).toBeNull();
		expect(first.blockTitle).toBe("Checkout prototype");
		const again = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", title: "Checkout prototype" }));
		expect(again.id).toBe(first.id);
		// A second window opening it at the same moment gets the same one.
		const both = await Promise.all([alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_other" }), alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_other" })]);
		const ids = await Promise.all(both.map(async (res) => (await json<Chat>(res)).id));
		expect(ids[0]).toBe(ids[1]!);
		expect(await t.deps.db.select().from(chat).where(eq(chat.blockId, "blk_other"))).toHaveLength(1);

		// The workspace's own chat and its list of tabs do not show it.
		const own = await json<Chat>(await alex.get(await plainChatPath(alex, wsId)));
		expect(own.id).not.toBe(first.id);
		expect(own.blockId).toBeNull();
		const tabs = await json<{ chats: { id: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/chats`));
		expect(tabs.chats.map((c) => c.id)).not.toContain(first.id);

		// Its state is listed for the blocks, and a message makes it "working" before any turn started.
		const before = await json<{ chats: { blockId: string; chatId: string; working: boolean; title: string | null }[] }>(await alex.get(`/v1/workspaces/${wsId}/block-chats?sheet=first`));
		expect(before.chats.find((c) => c.blockId === "blk_proto")).toMatchObject({ chatId: first.id, working: false, title: "Checkout prototype" });
		expect((await alex.post(`/v1/chats/${first.id}/messages`, { text: "Make the button green" })).status).toBe(200);
		const after = await json<{ chats: { blockId: string; working: boolean }[] }>(await alex.get(`/v1/workspaces/${wsId}/block-chats`));
		expect(after.chats.find((c) => c.blockId === "blk_proto")!.working).toBe(true);
	});

	// Who may open, list or make them is in authz.test.ts.
	test("a tab's chats stay with the people who may open the tab", async () => {
		const [mine] = await t.deps.db.select().from(chat).where(eq(chat.blockId, "blk_proto"));
		// A tab of another workspace, or one that does not exist, is not a place for a chat.
		expect((await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_x", sheetId: "sht_00000000000000000000000000" })).status).toBe(404);
		// The same block id on another tab is another block.
		const [tab] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Private", kind: "tab", createdBy: alex.id }).returning();
		const there = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", sheetId: tab!.id, title: "Secret plan" }));
		expect(there.id).not.toBe(mine!.id);
		expect(there.sheetId).toBe(tab!.id);
		// Every member of the workspace opens the same block's chat.
		expect((await json<Chat>(await vic.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", sheetId: tab!.id }))).id).toBe(there.id);
		const seen = await json<{ chats: { sheetId: string | null }[] }>(await vic.get(`/v1/workspaces/${wsId}/block-chats`));
		expect(seen.chats.some((c) => c.sheetId === tab!.id)).toBe(true);
		expect(seen.chats.length).toBeGreaterThan(0);
	});
});

describe("stats", () => {
	let card: InsightCard;
	let chatId: string;
	const statDoc = () => docOf(docIds.workspace(wsId));
	const current = async () => json<InsightCard>(await alex.get(`/v1/insights/cards/${card.id}`));
	/** What the stat's agent does with `yard insight ask --sql …` in the block's chat. */
	const agentWrites = (sqlText: string, title: string) => t.deps.monitors.insights.propose({ workspaceId: wsId, sheetId: null, blockId: "blk_stat" }, { sql: sqlText, title, viz: "stat", mapping: { value: "value" } });

	test("adding a stat starts a turn in the block's own chat and runs nothing", async () => {
		addBlock(statDoc(), { id: "blk_stat", type: "stat", x: 0, y: 0, title: "", question: "How many orders today?" });
		const res = await alex.post(`/v1/workspaces/${wsId}/stats`, { blockId: "blk_stat", sourceId, question: "How many orders today?", viz: "stat" });
		expect(res.status).toBe(200);
		const made = await json<{ card: InsightCard; chatId: string; blockId: string }>(res);
		card = made.card;
		chatId = made.chatId;
		expect(card).toMatchObject({ status: "proposed", sql: "", proposal: null, askedQuestion: "How many orders today?", blockId: "blk_stat", sheetId: null, sourceId, latest: null });
		// The turn waits in the block's chat, which is the block's own.
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, chatId));
		expect(row).toMatchObject({ blockId: "blk_stat", sheetId: null });
		const queued = await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId));
		expect(queued).toHaveLength(1);
		expect(queued[0]!.text).toContain("How many orders today?");
		expect(queued[0]!.text).toContain("Show as: a number");
		// The block knows its card; its holder is hidden: a board marked as one, for the first tab.
		expect(getBlock(statDoc(), "blk_stat")).toMatchObject({ cardId: card.id, sourceId });
		const [holder] = await t.deps.db.select().from(insightBoard).where(eq(insightBoard.id, card.boardId));
		expect(holder).toMatchObject({ holder: true, sheetId: null, refreshMinutes: null });
		expect(ran).toEqual([]);
	});

	test("the agent's query is a proposal: no path runs it before a person approves", async () => {
		// Not one SELECT: refused when it is handed in, never kept.
		await expect(agentWrites("delete from orders", "Orders")).rejects.toMatchObject({ status: 422 });
		const proposed = await agentWrites("select count(*) as value from orders", "Orders today");
		expect(proposed).toMatchObject({ status: "proposed", sql: "", title: "Orders today", askedQuestion: null, latest: null });
		expect(proposed.proposal).toMatchObject({ sql: "select count(*) as value from orders", question: "How many orders today?", viz: "stat" });
		expect(getBlock(statDoc(), "blk_stat")).toMatchObject({ title: "Orders today" });

		const run = await alex.post(`/v1/insights/cards/${card.id}/run`);
		expect(run.status).toBe(409);
		expect((await json<{ code: string }>(run)).code).toBe("stat_not_approved");
		expect((await alex.post(`/v1/workspaces/${wsId}/stats/run`, {})).status).toBe(200);
		const [holder] = await t.deps.db.select().from(insightBoard).where(eq(insightBoard.id, card.boardId));
		await t.deps.monitors.insights.refresh(holder!);
		expect((await alex.post(`/v1/insights/boards/${holder!.id}/refresh`)).status).toBe(200);
		// The refresh worker, with the stat due every hour.
		await t.deps.db.update(insightCard).set({ refreshMinutes: 60 }).where(eq(insightCard.id, card.id));
		await t.deps.monitors.insights.tick(new Date(Date.now() + 3 * 3600_000));
		// Changing how it is drawn runs nothing either.
		expect((await alex.patch(`/v1/insights/cards/${card.id}`, { viz: "table" })).status).toBe(200);
		expect(ran).toEqual([]);
		expect(await t.deps.db.select().from(insightSnapshot).where(eq(insightSnapshot.cardId, card.id))).toHaveLength(0);
	});

	test("approving runs it, read-only, and the stat shows the result", async () => {
		expect((await vic.post(`/v1/insights/cards/${card.id}/approve`, {})).status).toBe(200);
		const approved = await current();
		expect(approved).toMatchObject({ status: "approved", sql: "select count(*) as value from orders", proposal: null, error: null, title: "Orders today", viz: "stat" });
		expect(approved.latest?.result).toEqual(RESULT);
		expect(ran).toEqual(["select count(*) as value from orders"]);
		expect((await alex.post(`/v1/insights/cards/${card.id}/run`)).status).toBe(200);
		expect(ran).toHaveLength(2);
		// Now the worker runs it when it is due.
		expect(await t.deps.monitors.insights.tick(new Date(Date.now() + 3 * 3600_000))).toBe(1);
		expect(ran).toHaveLength(3);
		expect(await t.deps.monitors.insights.tick(new Date())).toBe(0);
	});

	test("a new question keeps the approved query and its result until the new query is approved", async () => {
		const asked = await alex.post(`/v1/insights/cards/${card.id}/ask`, { question: "How much revenue today?" });
		expect(asked.status).toBe(200);
		expect((await json<{ chatId: string }>(asked)).chatId).toBe(chatId);
		expect(await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId))).toHaveLength(2);
		let now = await current();
		expect(now).toMatchObject({ status: "approved", question: "How many orders today?", sql: "select count(*) as value from orders", askedQuestion: "How much revenue today?", proposal: null });
		expect(now.latest?.result).toEqual(RESULT);

		await agentWrites("select sum(total) as value from orders", "Revenue today");
		now = await current();
		expect(now).toMatchObject({ status: "approved", question: "How many orders today?", title: "Orders today", sql: "select count(*) as value from orders", askedQuestion: null });
		expect(now.proposal).toMatchObject({ question: "How much revenue today?", sql: "select sum(total) as value from orders", title: "Revenue today" });
		expect(now.latest?.result).toEqual(RESULT);
		// "Run again" still runs the approved one, not the proposal.
		const before = ran.length;
		expect((await alex.post(`/v1/insights/cards/${card.id}/run`)).status).toBe(200);
		expect(ran.slice(before)).toEqual(["select count(*) as value from orders"]);

		// Approved with the person's own edit of it.
		const res = await alex.post(`/v1/insights/cards/${card.id}/approve`, { sql: "select sum(total) as value from orders where total > 0" });
		expect(res.status).toBe(200);
		expect(await json<InsightCard>(res)).toMatchObject({ status: "approved", question: "How much revenue today?", title: "Revenue today", sql: "select sum(total) as value from orders where total > 0", proposal: null });
		expect(ran.at(-1)).toBe("select sum(total) as value from orders where total > 0");
		expect(getBlock(statDoc(), "blk_stat")).toMatchObject({ title: "Revenue today" });
	});

	test("a query a person saves is approved by saving it; one that is not a single SELECT is refused", async () => {
		expect((await alex.patch(`/v1/insights/cards/${card.id}`, { sql: "drop table orders" })).status).toBe(422);
		expect((await alex.post(`/v1/insights/cards/${card.id}/approve`, { sql: "select 1; delete from orders" })).status).toBe(422);
		const before = ran.length;
		const saved = await json<InsightCard>(await alex.patch(`/v1/insights/cards/${card.id}`, { sql: "select max(total) as value from orders", refreshMinutes: 1440 }));
		expect(saved).toMatchObject({ status: "approved", sql: "select max(total) as value from orders", question: "How much revenue today?", refreshMinutes: 1440 });
		expect(ran.slice(before)).toEqual(["select max(total) as value from orders"]);
		expect((await alex.patch(`/v1/insights/cards/${card.id}`, { refreshMinutes: 30 })).status).toBe(400);
	});

	test("a failing run keeps its error on the stat, and the agent can be asked to fix it", async () => {
		expect((await alex.post(`/v1/insights/cards/${card.id}/fix`, {})).status).toBe(409);
		fail = 'column "totl" does not exist';
		const res = await alex.post(`/v1/insights/cards/${card.id}/run`);
		fail = null;
		expect(res.status).toBe(200);
		const failed = await json<InsightCard>(res);
		expect(failed).toMatchObject({ status: "approved", error: 'column "totl" does not exist' });
		expect(failed.latest).toMatchObject({ result: null, error: 'column "totl" does not exist' });
		const queuedBefore = (await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId))).length;
		expect((await alex.post(`/v1/insights/cards/${card.id}/fix`, {})).status).toBe(200);
		const queued = await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId));
		expect(queued).toHaveLength(queuedBefore + 1);
		expect(queued.some((q) => q.text.includes('column "totl" does not exist'))).toBe(true);
		// "Run all stats again" on the tab clears it once the query works.
		const all = await json<{ stats: InsightCard[] }>(await alex.post(`/v1/workspaces/${wsId}/stats/run`, { sheetId: null }));
		expect(all.stats.find((s) => s.id === card.id)).toMatchObject({ error: null });
	});

	// Another organization's calls are in authz.test.ts.
	test("a database of another workspace is not a source here", async () => {
		expect((await alex.post(`/v1/workspaces/${wsId}/stats`, { sourceId: "isrc_00000000000000000000000000", question: "Anything at all?" })).status).toBe(400);
	});

	test("insight boards from before stats stay where they are: reading the tabs makes no canvas of them", async () => {
		const d = t.deps.db;
		const [board] = await d.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId, name: "Sales", refreshMinutes: 60 }).returning();
		const [old] = await d.insert(insightCard).values({ boardId: board!.id, question: "Orders?", title: "Orders", sql: "select count(*) as value from orders", viz: "stat" }).returning();
		await d.insert(insightSnapshot).values({ cardId: old!.id, result: RESULT });
		const before = ran.length;
		const listed = await json<{ sheets: { name: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
		expect(listed.sheets.filter((s) => s.name === "Sales")).toHaveLength(0);
		expect((await d.select().from(canvasSheet).where(eq(canvasSheet.workspaceId, wsId))).filter((s) => s.name === "Sales")).toHaveLength(0);
		expect(ran.length).toBe(before);
	});
});

/**
 * Stats: a query written from a question never runs before a person approves it, on any path (run, run all, the
 * refresh worker); approving runs it; a new question keeps the approved query and its result until the new query is
 * approved. And block chats: one per block, not among the workspace's chat tabs, closed to other organizations.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, getBlock, readBlocks } from "@yard/shared/canvas";
import type { Chat, InsightCard, InsightResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasBoard, canvasBoardMember, canvasSheet, chat, chatQueue, insightBoard, insightCard, insightSnapshot, insightSource, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let wsId: string;
let orgId: string;
let sourceId: string;
/** Every query that reached "the database", in order. */
const ran: string[] = [];
let fail: string | null = null;
const docs = new Map<string, Y.Doc>();
const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
const RESULT: InsightResult = { columns: ["value"], rows: [{ value: 42 }], truncated: false, durationMs: 3 };
const json = async <T>(res: Response) => (await res.json()) as T;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" }));
	vic = await t.signUp("vic@northport.dev", "Vic");
	await vic.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	eve = await t.signUp("eve@elsewhere.dev", "Eve");
	await eve.post("/v1/orgs", { name: "Elsewhere" });
	const d = t.deps.db;
	const [host] = await d.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash-of-a-token", version: "0.23.0" }).returning();
	const [ws] = await d.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [src] = await d.insert(insightSource).values({ orgId, workspaceId: wsId, name: "Shop", display: "db.northport.dev:5432/shop", sslMode: "require", tableStructure: [{ schema: "public", name: "orders", visible: true, columns: [{ name: "total", type: "integer", nullable: false, visible: true }] }] }).returning();
	sourceId = src!.id;
	// The runner is "there": documents are kept here, queries are counted, and turns stay queued (no agent runs).
	t.deps.links.isOnline = () => true;
	t.deps.links.version = () => "0.23.0";
	t.deps.rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => change(docOf(docId))) as never;
	t.deps.rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	t.deps.monitors.insights.query = async (_source, text) => {
		ran.push(text);
		if (fail) throw new Error(fail);
		return RESULT;
	};
	t.deps.agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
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
		const own = await json<Chat>(await alex.get(`/v1/workspaces/${wsId}/chat`));
		expect(own.id).not.toBe(first.id);
		expect(own.blockId).toBeNull();
		const tabs = await json<{ chats: { id: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/chats`));
		expect(tabs.chats.map((c) => c.id)).toEqual([own.id]);
		const made = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/chats`));
		expect(made.blockId).toBeNull();

		// Its state is listed for the blocks, and a message makes it "working" before any turn started.
		const before = await json<{ chats: { blockId: string; chatId: string; working: boolean; title: string | null }[] }>(await alex.get(`/v1/workspaces/${wsId}/block-chats?sheet=first`));
		expect(before.chats.find((c) => c.blockId === "blk_proto")).toMatchObject({ chatId: first.id, working: false, title: "Checkout prototype" });
		expect((await alex.post(`/v1/chats/${first.id}/messages`, { text: "Make the button green" })).status).toBe(200);
		const after = await json<{ chats: { blockId: string; working: boolean }[] }>(await alex.get(`/v1/workspaces/${wsId}/block-chats`));
		expect(after.chats.find((c) => c.blockId === "blk_proto")!.working).toBe(true);
	});

	test("another organization cannot open or list them, a viewer cannot make one, and a tab's chats stay with the people who may open the tab", async () => {
		expect((await eve.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto" })).status).toBe(404);
		expect((await eve.get(`/v1/workspaces/${wsId}/block-chats`)).status).toBe(404);
		const [mine] = await t.deps.db.select().from(chat).where(eq(chat.blockId, "blk_proto"));
		expect((await eve.get(`/v1/chats/${mine!.id}`)).status).toBe(404);
		await t.deps.db.insert(workspaceMember).values({ workspaceId: wsId, userId: vic.id, role: "viewer" });
		expect((await vic.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto" })).status).toBe(403);
		await t.deps.db.delete(workspaceMember).where(eq(workspaceMember.userId, vic.id));

		// A tab of another workspace, or one that does not exist, is not a place for a chat.
		expect((await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_x", sheetId: "sht_00000000000000000000000000" })).status).toBe(404);
		// The same block id on another tab is another block.
		const [board] = await t.deps.db.insert(canvasBoard).values({ workspaceId: wsId, name: "Private", position: 9, access: "restricted", createdBy: alex.id }).returning();
		const [tab] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, boardId: board!.id, name: "Private", createdBy: alex.id }).returning();
		await t.deps.db.insert(canvasBoardMember).values({ boardId: board!.id, userId: alex.id, role: "editor" });
		const there = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", sheetId: tab!.id, title: "Secret plan" }));
		expect(there.id).not.toBe(mine!.id);
		expect(there.sheetId).toBe(tab!.id);
		// Vic is a member of the workspace but not of the restricted tab.
		expect((await vic.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_proto", sheetId: tab!.id })).status).toBe(404);
		const seen = await json<{ chats: { sheetId: string | null }[] }>(await vic.get(`/v1/workspaces/${wsId}/block-chats`));
		expect(seen.chats.some((c) => c.sheetId === tab!.id)).toBe(false);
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

	test("another organization sees no stat and can change none", async () => {
		expect((await eve.get(`/v1/insights/cards/${card.id}`)).status).toBe(404);
		expect((await eve.post(`/v1/insights/cards/${card.id}/approve`, {})).status).toBe(404);
		expect((await eve.post(`/v1/insights/cards/${card.id}/run`)).status).toBe(404);
		expect((await eve.post(`/v1/insights/cards/${card.id}/ask`, { question: "Anything at all?" })).status).toBe(404);
		expect((await eve.get(`/v1/workspaces/${wsId}/stats`)).status).toBe(404);
		expect((await eve.post(`/v1/workspaces/${wsId}/stats`, { sourceId, question: "Anything at all?" })).status).toBe(404);
		// A database of another workspace is not a source here.
		expect((await alex.post(`/v1/workspaces/${wsId}/stats`, { sourceId: "isrc_00000000000000000000000000", question: "Anything at all?" })).status).toBe(400);
	});

	test("insight boards from before stats become tabs of a board called Stats, each card an approved stat with its result", async () => {
		const d = t.deps.db;
		const [board] = await d.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId, name: "Sales", refreshMinutes: 60 }).returning();
		const [old] = await d.insert(insightCard).values({ boardId: board!.id, question: "Orders?", title: "Orders", sql: "select count(*) as value from orders", viz: "stat" }).returning();
		await d.insert(insightSnapshot).values({ cardId: old!.id, result: RESULT });
		// The board is also shown by an old `insight` block on the workspace's first tab.
		const shown = addBlock(docOf(docIds.workspace(wsId)), { type: "insight", x: 900, y: 900, w: 300, h: 220, title: "Sales", monitorId: board!.id }, "test").id;
		const before = ran.length;
		const listed = await json<{ sheets: { id: string | null; name: string; boardId: string }[]; boards: { id: string; name: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
		const stats = listed.boards.find((b) => b.name === "Stats")!;
		const tab = listed.sheets.find((s) => s.name === "Sales")!;
		expect(tab.boardId).toBe(stats.id);
		// `monitors/insights/<id>` finds the tab through the board.
		const moved = await json<{ holder: boolean; sheetId: string | null; refreshMinutes: number | null; cards: InsightCard[] }>(await alex.get(`/v1/insights/boards/${board!.id}`));
		expect(moved).toMatchObject({ holder: true, sheetId: tab.id, refreshMinutes: null });
		expect(moved.cards[0]).toMatchObject({ id: old!.id, status: "approved", refreshMinutes: 60, sheetId: tab.id });
		expect(moved.cards[0]!.latest?.result).toEqual(RESULT);
		const blocks = readBlocks(docOf(docIds.sheet(wsId, tab.id!)));
		expect(blocks).toHaveLength(1);
		expect(blocks[0]).toMatchObject({ type: "stat", cardId: old!.id, title: "Orders", id: moved.cards[0]!.blockId });
		// The old block on the other tab is left as it is (a card lives on one tab): what it reads says the board moved and
		// where to, which is what it shows ("This board moved to Stats", with "Open tab").
		expect(getBlock(docOf(docIds.workspace(wsId)), shown)).toMatchObject({ type: "insight", monitorId: board!.id });
		expect(readBlocks(docOf(docIds.workspace(wsId))).filter((b) => b.type === "stat" && b.cardId === old!.id)).toHaveLength(0);
		// Moved once: reading again makes no second tab, and moving ran nothing.
		const again = await json<{ sheets: { name: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/sheets`));
		expect(again.sheets.filter((s) => s.name === "Sales")).toHaveLength(1);
		expect(ran.length).toBe(before);
	});
});

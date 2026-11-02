/**
 * Insights end to end: "ask" is a one-shot turn on the asker's own agent account (the scripted agent here), its SQL
 * is validated as one SELECT and runs read-only in the workspace's box. The query part needs a Postgres the box can
 * reach: set `MONITORS_PG_URL` (`yard pg start` prints one); without it only the refusals are checked.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState } from "@yard/shared/contract";
import { join } from "node:path";
import { bootStack, type Person, type TestStack, until, plainChat, plainChats, testCanvas } from "./testing/stack.ts";

const PG = process.env.MONITORS_PG_URL;
let stack: TestStack;
let alex: Person;
let wsId: string;
let sourceId: string;
let boardId: string;

type Schema = typeof import("../../api/src/db/schema/index.ts");
const { eq } = (await import(Bun.resolveSync("drizzle-orm", join(import.meta.dir, "../../api/src")))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts");

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Data", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	// The asker's own (scripted) agent account, signed in on the runner.
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");

	if (PG) {
		const { SQL } = await import("bun");
		const db = new SQL(PG);
		await db.unsafe("create table if not exists insight_orders (id int primary key, total int, secret_note text)");
		await db.unsafe("delete from insight_orders");
		await db.unsafe("insert into insight_orders values (1, 40, 'x'), (2, 60, 'y')");
		await db.close();
	}
	const source = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/insights/sources`, { json: { name: "Shop", url: PG ?? "postgres://reader:pw@db.example.com:5432/shop", sslMode: "disable" } });
	sourceId = source.id;
	if (PG) await alex.json(`/v1/insights/sources/${sourceId}/introspect`, { json: {} });
	else {
		// No database to introspect: give the source a table so "ask" has something to offer the model.
		const schema = (await import("../../api/src/db/schema/index.ts")) as Schema;
		await stack.api.deps.db
			.update(schema.insightSource)
			.set({ tableStructure: [{ schema: "public", name: "insight_orders", visible: true, columns: [{ name: "total", type: "integer", nullable: true, visible: true }] }] })
			.where(eq(schema.insightSource.id, sourceId));
	}
	boardId = (await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/insights/boards`, { json: { name: "Sales", sourceId, refreshMinutes: null } })).id;
});
afterAll(() => stack.stop());

const ask = (question: string) => alex.request(`/v1/insights/boards/${boardId}/ask`, { json: { question } });

describe("insights", () => {
	test("a DELETE written by the model is refused, and no card is saved", async () => {
		const res = await ask(`delete everything @@answer {"sql": "DELETE FROM insight_orders", "title": "Oops", "viz": "table", "mapping": {}}`);
		expect(res.status).toBe(422);
		expect(((await res.json()) as { code: string }).code).toBe("insight_sql_refused");
		const smuggled = await ask(`@@answer {"sql": "select 1; drop table insight_orders", "title": "Oops", "viz": "table", "mapping": {}}`);
		expect(smuggled.status).toBe(422);
		expect((await alex.json<{ cards: unknown[] }>(`/v1/insights/boards/${boardId}`)).cards).toHaveLength(0);
	});

	test("the model's own refusal and an unparseable answer are 422s", async () => {
		expect((await ask(`@@answer {"error": "No table holds refunds."}`)).status).toBe(422);
		expect((await ask("@@answer not json at all")).status).toBe(422);
	});

	test.skipIf(!PG)("introspection reads the tables from inside the box; hidden columns are not offered to the model", async () => {
		const source = await alex.json<{ tables: { name: string; columns: { name: string }[] }[] }>(`/v1/insights/sources/${sourceId}/introspect`, { json: {} });
		const orders = source.tables.find((t) => t.name === "insight_orders")!;
		expect(orders.columns.map((c) => c.name)).toEqual(["id", "total", "secret_note"]);
		const hidden = await alex.json<{ tables: { name: string; columns: { name: string; visible: boolean }[] }[] }>(`/v1/insights/sources/${sourceId}`, {
			method: "PATCH",
			json: { tables: source.tables.map((t) => ({ ...t, columns: t.columns.map((c) => ({ ...c, visible: c.name !== "secret_note" })) })) },
		});
		expect(hidden.tables.find((t) => t.name === "insight_orders")!.columns.find((c) => c.name === "secret_note")!.visible).toBe(false);
	});

	test.skipIf(!PG)("asking keeps the agent's SELECT as a proposal that has not run; approving runs it read-only on the runner", async () => {
		const res = await ask(`What is the total of all orders? @@answer {"sql": "select sum(total)::int as value from insight_orders", "title": "Order total", "viz": "stat", "mapping": {"value": "value"}}`);
		expect(res.status).toBe(200);
		const proposed = (await res.json()) as { id: string; title: string; viz: string; status: string; sql: string; latest: unknown; proposal: { sql: string } | null };
		expect(proposed).toMatchObject({ title: "Order total", viz: "stat", status: "proposed", sql: "", latest: null });
		expect(proposed.proposal?.sql).toBe("select sum(total)::int as value from insight_orders");
		// Not approved: "Run again" is refused, and refreshing the board runs nothing.
		expect((await alex.request(`/v1/insights/cards/${proposed.id}/run`, { json: {} })).status).toBe(409);
		const before = await alex.json<{ cards: { latest: unknown }[] }>(`/v1/insights/boards/${boardId}/refresh`, { json: {} });
		expect(before.cards[0]!.latest).toBeNull();
		const card = await alex.json<{ status: string; latest: { result: { rows: { value: number }[] } } }>(`/v1/insights/cards/${proposed.id}/approve`, { json: {} });
		expect(card.status).toBe("approved");
		expect(card.latest.result.rows[0]!.value).toBe(100);
		const board = await alex.json<{ cards: { title: string; trend: number[] }[] }>(`/v1/insights/boards/${boardId}/refresh`, { json: {} });
		expect(board.cards[0]!.trend).toEqual([100, 100]);
	});
});

/** The box's `yard`, as the scripted agent runs it from a shell (its `@@yard` splits arguments at spaces). */
const YARD = `bun ${join(import.meta.dir, "../../../docker/box/yard.ts")}`;
type Stat = { id: string; status: string; sql: string; title: string; blockId: string | null; sheetId: string | null; askedQuestion: string | null; latest: { result: { rows: { value: number }[] } | null } | null; proposal: { sql: string; question: string; viz: string; mapping: { value?: string } } | null };

describe("stats", () => {
	let stat: Stat;
	let chatId: string;

	test("a stat's own agent hands in its query with yard insight ask --sql: a proposal on the block, which has not run", async () => {
		const question = `How many orders are there?\n@@run ${YARD} insight ask --sql "select count(*)::int as value from insight_orders" --title "Orders" --viz stat --value value`;
		const made = await alex.json<{ card: Stat; chatId: string; blockId: string }>(`/v1/workspaces/${wsId}/stats`, { json: { sourceId, question } });
		chatId = made.chatId;
		expect(made.card).toMatchObject({ status: "proposed", sql: "", proposal: null, blockId: made.blockId, sheetId: null });
		// The block's chat is its own: it is not one of the workspace's chat tabs, and the block reads how it is doing.
		const tabs = await plainChats<{ chats: { id: string }[] }>(alex, wsId);
		expect(tabs.chats.some((c) => c.id === chatId)).toBe(false);
		const blockChats = await alex.json<{ chats: { blockId: string; chatId: string }[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`);
		expect(blockChats.chats).toContainEqual(expect.objectContaining({ blockId: made.blockId, chatId }));
		await until(async () => !!(await alex.json<Stat>(`/v1/insights/cards/${made.card.id}`)).proposal, 30_000, "the agent's query");
		stat = await alex.json<Stat>(`/v1/insights/cards/${made.card.id}`);
		expect(stat).toMatchObject({ status: "proposed", sql: "", title: "Orders", askedQuestion: null, latest: null });
		expect(stat.proposal).toMatchObject({ sql: "select count(*)::int as value from insight_orders", viz: "stat", mapping: { value: "value" } });
		// The stat block is on the first tab, and carries its card and the query's title.
		await until(async () => (await alex.json<{ status: string }>(`/v1/chats/${chatId}`)).status === "idle", 30_000, "the turn to end");
		const blocks = await stack.api.deps.rooms.read(`ws:${wsId}`, (await alex.json<{ runner: { id: string } }>(`/v1/workspaces/${wsId}`)).runner.id, (doc) => [...doc.getMap<{ id: string; type: string; cardId?: string; title?: string }>("blocks").values()]);
		expect(blocks.find((b) => b.id === made.blockId)).toMatchObject({ type: "stat", cardId: stat.id, title: "Orders" });
		expect((await alex.request(`/v1/insights/cards/${stat.id}/run`, { json: {} })).status).toBe(409);
	}, 90_000);

	test("the same command outside a stat's chat is refused, and yard insight add puts a stat in the workspace from its chat", async () => {
		const own = await plainChat<{ id: string }>(alex, wsId);
		await alex.json(`/v1/chats/${own.id}/messages`, { json: { text: `@@run ${YARD} insight ask --sql "select 1 as value" --title "One" || true\n@@yard insight add Count-the-orders --viz stat` } });
		const canvas = await testCanvas(alex, wsId);
		await until(async () => (await alex.json<{ stats: Stat[] }>(`/v1/workspaces/${wsId}/stats?sheet=${canvas}`)).stats.length === 1, 30_000, "the added stat");
		const { stats } = await alex.json<{ stats: Stat[] }>(`/v1/workspaces/${wsId}/stats?sheet=${canvas}`);
		const added = stats.find((s) => s.id !== stat.id)!;
		expect(added).toMatchObject({ status: "proposed", sql: "", latest: null });
		expect(added.blockId).toBeTruthy();
		// The refused command wrote nothing to the first stat.
		expect((await alex.json<Stat>(`/v1/insights/cards/${stat.id}`)).proposal?.sql).toBe("select count(*)::int as value from insight_orders");
		await until(async () => (await alex.json<{ status: string }>(`/v1/chats/${own.id}`)).status === "idle", 30_000, "the turn to end");
		const log = await alex.json<{ messages: { text: string }[] }>(`/v1/chats/${own.id}`);
		expect(log.messages.some((m) => m.text.includes("Added the stat"))).toBe(true);
	}, 90_000);

	test.skipIf(!PG)("approving runs the query read-only on the runner, and the stat shows the result", async () => {
		const approved = await alex.json<Stat>(`/v1/insights/cards/${stat.id}/approve`, { json: {} });
		expect(approved).toMatchObject({ status: "approved", sql: "select count(*)::int as value from insight_orders", proposal: null });
		expect(approved.latest?.result?.rows[0]!.value).toBe(2);
	});
});

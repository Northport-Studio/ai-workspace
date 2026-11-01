/**
 * Field access: no value of a column set to "Only people" reaches a model. A source with personal columns, an
 * approved stat whose result holds recognisable values in them, and then every way a stat's result leaves for an
 * agent: the `insights.list` box operation, the prompt of a stat's own chat, the chat context of a message that brings
 * stats. The browser's routes keep the whole result. Also: detection at introspection, the per-stat override, the
 * source's choice, and the line the API puts under an answer that read stats.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds } from "@yard/shared/canvas";
import type { InsightCard, InsightResult, InsightSource } from "@yard/shared/contract";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { canvasSheet, canvasSheetMember, chatMessage, insightBoard, insightCard, insightSnapshot, insightSource, runner, workspace } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { describeStats, statsReadLine } from "../lib/monitors/context.ts";
import { errorForAgent, forAgent, normalizeTables, resultColumns } from "../lib/monitors/insights.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { plainChatPath } from "../testing/plain-chat.ts";

/** Values no prompt and no box answer may ever hold. */
const NAME = "Zebediah-Sentinel-Quux";
const EMAIL = "zebediah.sentinel@only-people.example";
const KEY = "derived-sentinel-9f31";
const HIDDEN = "hidden-table-sentinel-77";
/** A value of a column the AI can read: it must arrive, or the test proves nothing. */
const PLAN = "Team-plan-marker";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const QUERY = "SELECT u.name AS name, u.email AS email, u.plan AS plan, lower(u.email) AS lookup, u.created_at AS created_at FROM users u ORDER BY u.created_at DESC LIMIT 2";
const RESULT: InsightResult = { columns: ["name", "email", "plan", "lookup", "created_at"], rows: [{ name: NAME, email: EMAIL, plan: PLAN, lookup: KEY, created_at: "2026-10-10T09:00:00Z" }, { name: `${NAME}-2`, email: `2-${EMAIL}`, plan: "Free", lookup: `${KEY}-2`, created_at: "2026-10-09T09:00:00Z" }], truncated: false, durationMs: 4 };

/** Files the API wrote through the runner, by path. */
const written = new Map<string, string>();
let t: TestApp;
let alex: TestUser;
let wsId: string;
let orgId: string;
let runnerId: string;
let sourceId: string;
let cardId: string;
let hiddenCardId: string;
let cli: BoxCli;
const docs = new Map<string, Y.Doc>();
const docOf = (id: string) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!;
const json = async <T>(res: Response) => (await res.json()) as T;
const prompts: string[] = [];
const streams: { data: ((event: unknown) => void)[]; end: ((info: { code?: number }) => void)[] }[] = [];

/** `yard insight …` from the workspace's box, in an agent turn. */
async function box(request: Record<string, unknown>): Promise<string> {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const out = await (cli as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(request) });
	return JSON.stringify(out);
}

/** Sends a message, waits for its turn to reach the runner, lets the agent answer `reply`, and returns the prompt it was sent. */
async function turn(chatId: string, body: Record<string, unknown>, reply = "Here is what I found."): Promise<string> {
	const n = prompts.length;
	expect((await alex.post(`/v1/chats/${chatId}/messages`, body)).status).toBe(200);
	for (let i = 0; i < 300 && prompts.length === n; i++) await Bun.sleep(10);
	expect(prompts.length).toBe(n + 1);
	const stream = streams.at(-1)!;
	for (const listener of stream.data) listener({ type: "started" });
	for (const listener of stream.data) listener({ type: "message", text: reply });
	for (const listener of stream.end) listener({ code: 0 });
	for (let i = 0; i < 300 && (await json<{ status: string }>(await alex.get(`/v1/chats/${chatId}`))).status === "running"; i++) await Bun.sleep(10);
	return prompts.at(-1)!;
}

const noSentinel = (text: string) => {
	for (const value of [NAME, EMAIL, KEY, HIDDEN, "only-people.example", "Zebediah"]) expect(text).not.toContain(value);
};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [host] = await db.insert(runner).values({ orgId, scope: "org", name: "box-01", tokenHash: "h-box-01", version: "0.23.0", capabilities: caps }).returning();
	runnerId = host!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;

	// The runner: documents in memory, the database's tables as introspection reads them, and turns that keep their prompt.
	links.isOnline = () => true;
	links.version = () => "0.23.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		if (method === "insight.query" && params.mode === "introspect")
			return {
				tables: [
					{ schema: "public", name: "users", columns: [{ name: "id", type: "uuid", nullable: false }, { name: "name", type: "text", nullable: false }, { name: "email", type: "text", nullable: false }, { name: "plan", type: "text", nullable: false }, { name: "country", type: "text", nullable: true }, { name: "created_at", type: "timestamp with time zone", nullable: false }, { name: "last_ip", type: "inet", nullable: true }] },
					{ schema: "public", name: "audit", columns: [{ name: "id", type: "uuid", nullable: false }, { name: "note", type: "text", nullable: true }] },
				],
			};
		// What the API writes for the agent to read (a stat's file of the turn's context).
		if (method === "fs.write") {
			written.set(params.path as string, params.content as string);
			return { size: String(params.content).length };
		}
		throw new Error(`the stand-in runner has no ${method}`);
	}) as typeof links.call;
	rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => change(docOf(docId))) as never;
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	rooms.drop = () => {};
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		prompts.push(params.prompt);
		const stream = { data: [] as ((event: unknown) => void)[], end: [] as ((info: { code?: number }) => void)[] };
		streams.push(stream);
		return { sid: `s${streams.length}`, runnerId, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void stream.data.push(listener), onEnd: (listener: (info: { code?: number }) => void) => void stream.end.push(listener) };
	}) as never;
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("detection", () => {
	test("reading a source's tables marks personal columns, and they start as Only people", async () => {
		const made = await json<InsightSource>(await alex.post(`/v1/workspaces/${wsId}/insights/sources`, { name: "Shop", url: "postgres://reader:pw@db.northport.dev:5432/shop" }));
		sourceId = made.id;
		const source = await json<InsightSource>(await alex.post(`/v1/insights/sources/${sourceId}/introspect`, {}));
		const users = source.tables.find((table) => table.name === "users")!;
		const of = (name: string) => users.columns.find((c) => c.name === name)!;
		for (const name of ["name", "email", "last_ip"]) expect(of(name)).toMatchObject({ access: "people", detected: "personal", visible: false });
		for (const name of ["id", "plan", "country", "created_at"]) expect(of(name)).toMatchObject({ access: "ai", detected: null, visible: true });

		// A person's choice survives the next read; a column they opened stays open though it is still detected.
		await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: [{ schema: "public", name: "users", columns: [{ name: "last_ip", access: "ai" }, { name: "country", access: "people" }] }] });
		const again = await json<InsightSource>(await alex.post(`/v1/insights/sources/${sourceId}/introspect`, {}));
		const after = again.tables.find((table) => table.name === "users")!;
		expect(after.columns.find((c) => c.name === "last_ip")).toMatchObject({ access: "ai", detected: "personal" });
		expect(after.columns.find((c) => c.name === "country")).toMatchObject({ access: "people", detected: null });
		expect(after.columns.find((c) => c.name === "email")).toMatchObject({ access: "people" });
		await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: [{ schema: "public", name: "users", columns: [{ name: "last_ip", access: "people" }, { name: "country", access: "ai" }] }] });
	});

	test("a column hidden before field access is Only people, and the old flag still sets it", async () => {
		expect(normalizeTables([{ schema: "public", name: "t", visible: true, columns: [{ name: "note", type: "text", nullable: true, visible: false }, { name: "total", type: "integer", nullable: true, visible: true }, { name: "email", type: "text", nullable: true, visible: true }] }])[0]!.columns.map((c) => [c.name, c.access, c.visible])).toEqual([["note", "people", false], ["total", "ai", true], ["email", "people", false]]);
		const source = (await json<{ sources: InsightSource[] }>(await alex.get(`/v1/workspaces/${wsId}/insights/sources`))).sources[0]!;
		// The browser of before sends the whole structure back with `visible` changed.
		const sent = source.tables.map((table) => ({ ...table, columns: table.columns.map((c) => ({ ...c, visible: c.name === "plan" ? false : c.visible })) }));
		const hidden = await json<InsightSource>(await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: sent }));
		expect(hidden.tables.find((table) => table.name === "users")!.columns.find((c) => c.name === "plan")).toMatchObject({ access: "people", visible: false });
		const shown = await json<InsightSource>(await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: hidden.tables.map((table) => ({ ...table, columns: table.columns.map((c) => ({ ...c, visible: c.name === "plan" ? true : c.visible })) })) }));
		expect(shown.tables.find((table) => table.name === "users")!.columns.find((c) => c.name === "plan")).toMatchObject({ access: "ai", visible: true });
	});
});

describe("no value of an Only people column reaches a model", () => {
	test("the browser gets the whole result, with who gets each column", async () => {
		const { db } = t.deps;
		addBlock(docOf(docIds.workspace(wsId)), { id: "blk_customers", type: "stat", x: 0, y: 0, title: "Newest customers", question: "Who signed up last?" });
		const [holder] = await db.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId, name: "Shop", holder: true, sheetId: null, createdBy: alex.id }).returning();
		const [card] = await db.insert(insightCard).values({ boardId: holder!.id, question: "Who signed up last?", title: "Newest customers", sql: QUERY, viz: "table", status: "approved", blockId: "blk_customers", createdBy: alex.id }).returning();
		cardId = card!.id;
		await db.insert(insightSnapshot).values({ cardId, result: RESULT, error: null });
		// A stat on a table that is turned off: nothing of it is for a model, whatever its columns are called.
		await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: [{ schema: "public", name: "audit", visible: false }] });
		const [hiddenCard] = await db.insert(insightCard).values({ boardId: holder!.id, question: "What was noted?", title: "Audit notes", sql: "SELECT a.note AS remark FROM audit a", viz: "table", status: "approved", blockId: "blk_audit", createdBy: alex.id }).returning();
		hiddenCardId = hiddenCard!.id;
		await db.insert(insightSnapshot).values({ cardId: hiddenCardId, result: { columns: ["remark"], rows: [{ remark: HIDDEN }], truncated: false, durationMs: 1 }, error: null });

		const seen = await json<InsightCard>(await alex.get(`/v1/insights/cards/${cardId}`));
		expect(seen.latest!.result!.rows[0]).toEqual(RESULT.rows[0]!);
		expect(seen.columns).toEqual([
			{ name: "name", type: "text", access: "people", detected: "personal", own: false, derived: false },
			{ name: "email", type: "text", access: "people", detected: "personal", own: false, derived: false },
			{ name: "plan", type: "text", access: "ai", detected: null, own: false, derived: false },
			// Made from `email` under another name: no source column is called `lookup`, and it is held back all the same.
			{ name: "lookup", type: "text", access: "people", detected: null, own: false, derived: true },
			{ name: "created_at", type: "timestamp with time zone", access: "ai", detected: null, own: false, derived: false },
		]);
		expect(seen.sourceName).toBe("Shop");
		expect(seen.tables).toEqual(["users"]);
		const listed = await json<{ stats: InsightCard[] }>(await alex.get(`/v1/workspaces/${wsId}/stats?place=insights`));
		expect(JSON.stringify(listed.stats)).toContain(EMAIL);
		expect(JSON.stringify(listed.stats)).toContain(HIDDEN);
		expect(listed.stats.find((s) => s.id === hiddenCardId)!.columns).toEqual([{ name: "remark", type: "text", access: "people", detected: null, own: false, derived: true }]);
	});

	test("forAgent leaves the values out and keeps the column", async () => {
		const stat = forAgent(await t.deps.monitors.insights.dto(cardId));
		expect(stat.withheld).toEqual(["name", "email", "lookup"]);
		expect(stat.columns.map((c) => c.name)).toEqual(RESULT.columns);
		expect(stat.latest!.result!.columns).toEqual(RESULT.columns);
		expect(stat.latest!.result!.rows).toEqual([{ plan: PLAN, created_at: "2026-10-10T09:00:00Z" }, { plan: "Free", created_at: "2026-10-09T09:00:00Z" }]);
		noSentinel(JSON.stringify(stat));
		// A key of a row that no column describes does not pass either.
		const odd = forAgent({ ...(await t.deps.monitors.insights.dto(cardId)), latest: { id: "x", error: null, takenAt: "now", result: { ...RESULT, rows: [{ ...RESULT.rows[0]!, extra: EMAIL }] } } });
		noSentinel(JSON.stringify(odd));
		// A number whose column is held back takes its earlier values with it.
		const number = forAgent({ ...(await t.deps.monitors.insights.dto(cardId)), viz: "stat", mapping: { value: "email" }, trend: [1, 2, 3] });
		expect(number.trend).toEqual([]);
	});

	test("a database error loses the value it quotes, and keeps the names", async () => {
		expect(errorForAgent(`invalid input syntax for type integer: "${EMAIL}"`)).toBe('invalid input syntax for type integer: "(value left out)"');
		expect(errorForAgent(`duplicate key value violates unique constraint "users_email_key" DETAIL: Key (email)=(${EMAIL}) already exists.`)).toBe('duplicate key value violates unique constraint "users_email_key" DETAIL: Key (email)=(value left out) already exists.');
		expect(errorForAgent('column "emial" does not exist')).toBe('column "emial" does not exist');
		expect(errorForAgent('syntax error at or near "FROM"')).toBe('syntax error at or near "FROM"');
		const failed = forAgent({ ...(await t.deps.monitors.insights.dto(cardId)), error: `invalid input syntax for type integer: "${EMAIL}"`, latest: { id: "x", takenAt: "now", result: null, error: `invalid input syntax for type integer: "${EMAIL}"` } });
		noSentinel(JSON.stringify(failed));
	});

	test("the insights.list box operation", async () => {
		const out = await box({ op: "insights.list" });
		noSentinel(out);
		expect(out).toContain(PLAN);
		expect(out).toContain('"withheld":["name","email","lookup"]');
		expect(out).toContain('"withheld":["remark"]');
	});

	test("the prompt of the stat's own chat", async () => {
		const chat = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/block-chats`, { blockId: "blk_customers", title: "Newest customers" }));
		const prompt = await turn(chat.id, { text: "Add the country" });
		noSentinel(prompt);
		expect(prompt).toContain("<last_result>");
		expect(prompt).toContain(PLAN);
		expect(prompt).toContain('<column name="email" type="text" nullable="false" values="only-people"/>');
		expect(prompt).toContain('Not shown to you, set to "Only people": name (text), email (text), lookup (text).');
		expect(prompt).toContain("<restricted_table>public.audit</restricted_table>");
		// A stat's own chat was given no stats as context: its answer gets no line.
		const last = (await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chat.id))).filter((m) => m.role === "agent").at(-1)!;
		expect(last.text).toBe("Here is what I found.");
	});

	test("the chat context of a message that brings stats: a file of its own, written through forAgent, and the line under its answer", async () => {
		const { id: chatId } = await json<{ id: string }>(await alex.get(await plainChatPath(alex, wsId)));
		const prompt = await turn(chatId, { text: "Why do so many stop?", statIds: [cardId] }, "Most are on the Team plan.");
		noSentinel(prompt);
		const path = `.yard/run/context/stat/${cardId}.md`;
		expect(prompt).toContain(`- STAT “Newest customers” — ${path}`);
		// The stat is a generated file: its query and last result, without the values of "Only people" columns.
		const file = written.get(path)!;
		noSentinel(file);
		expect(file).toContain(QUERY);
		expect(file).toContain(PLAN);
		expect(file).toContain('Not shown to you, set to "Only people": name (text), email (text), lookup (text).');
		expect(prompt).not.toContain(PLAN);
		const messages = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId));
		const asked = messages.find((m) => m.text === "Why do so many stop?")!;
		expect(asked.meta.statIds).toEqual([cardId]);
		expect(asked.meta.context?.filter((c: { type: string }) => c.type !== "canvas")).toEqual([{ id: cardId, type: "stat", title: "Newest customers" }]);
		// The API writes the line; the model's text is above it.
		expect(messages.filter((m) => m.role === "agent").at(-1)!.text).toBe('Most are on the Team plan.\n\nRead: Newest customers. Not read: name, email and lookup, which are set to "Only people".');

		// Every stat at once: the one on the table that is turned off comes with nothing but its column's name.
		const all = await turn(chatId, { text: "And overall?", allStats: true }, "Nothing else stands out.");
		noSentinel(all);
		expect(all).toContain("- STAT “Audit notes”");
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId))).filter((m) => m.role === "agent").at(-1)!.text).toBe('Nothing else stands out.\n\nRead: Newest customers and Audit notes. Not read: name, email, lookup and remark, which are set to "Only people".');

		// A message without stats gets no line.
		await turn(chatId, { text: "Thanks" }, "You are welcome.");
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId))).filter((m) => m.role === "agent").at(-1)!.text).toBe("You are welcome.");
	});

	test("a stat on a tab the sender may not open is not given, and one of another workspace is not either", async () => {
		const { db } = t.deps;
		const vic = await t.signUp("vic@northport.dev", "Vic");
		const [tab] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Closed", access: "restricted", createdBy: vic.id }).returning();
		await db.insert(canvasSheetMember).values({ sheetId: tab!.id, userId: vic.id, role: "editor" });
		const [holder] = await db.insert(insightBoard).values({ orgId, workspaceId: wsId, sourceId, name: "Shop", holder: true, sheetId: tab!.id, createdBy: vic.id }).returning();
		const [closed] = await db.insert(insightCard).values({ boardId: holder!.id, question: "?", title: "Closed stat", sql: "SELECT u.plan AS plan FROM users u", viz: "table", status: "approved", blockId: "blk_closed", createdBy: vic.id }).returning();
		await db.insert(insightSnapshot).values({ cardId: closed!.id, result: { columns: ["plan"], rows: [{ plan: "closed-tab-value" }], truncated: false, durationMs: 1 }, error: null });
		const given = await describeStats(t.deps, wsId, new Set(), { allStats: true });
		expect(given!.read.read).toEqual(["Newest customers", "Audit notes"]);
		expect(JSON.stringify(given)).not.toContain("closed-tab-value");
		expect(await describeStats(t.deps, "ws_someoneelses", new Set(), { statIds: [cardId] })).toMatchObject({ notes: [], read: { read: [] } });
		expect(await describeStats(t.deps, wsId, new Set(), {})).toBeNull();
		await db.delete(insightCard).where(eq(insightCard.id, closed!.id));
	});
});

describe("choices", () => {
	test("a stat's own choice applies to that stat at once, and null takes it away", async () => {
		const opened = await json<InsightCard>(await alex.patch(`/v1/insights/cards/${cardId}/columns`, { columns: { email: "ai", plan: "people" } }));
		expect(opened.columns.find((c) => c.name === "email")).toMatchObject({ access: "ai", own: true, detected: "personal" });
		expect(opened.columns.find((c) => c.name === "plan")).toMatchObject({ access: "people", own: true });
		const out = await box({ op: "insights.list" });
		// Opened by a person for this stat: now it is sent, which shows that the filter is what held it back before.
		expect(out).toContain(EMAIL);
		expect(out).not.toContain(PLAN);
		expect(out).not.toContain(NAME);
		const back = await json<InsightCard>(await alex.patch(`/v1/insights/cards/${cardId}/columns`, { columns: { email: null, plan: null } }));
		expect(back.columns.find((c) => c.name === "email")).toMatchObject({ access: "people", own: false });
		expect(back.columns.find((c) => c.name === "plan")).toMatchObject({ access: "ai", own: false });
		noSentinel(await box({ op: "insights.list" }));
		expect((await alex.patch(`/v1/insights/cards/${cardId}/columns`, { columns: { email: "everyone" } })).status).toBe(400);
	});

	test("the source's choice applies to every stat without its own", async () => {
		await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: [{ schema: "public", name: "users", columns: [{ name: "plan", access: "people" }] }] });
		expect((await json<InsightCard>(await alex.get(`/v1/insights/cards/${cardId}`))).columns.find((c) => c.name === "plan")).toMatchObject({ access: "people", own: false });
		expect(await box({ op: "insights.list" })).not.toContain(PLAN);
		await alex.patch(`/v1/insights/sources/${sourceId}`, { tables: [{ schema: "public", name: "users", columns: [{ name: "plan", access: "ai" }] }] });
		expect(await box({ op: "insights.list" })).toContain(PLAN);
	});

	test("a result column no source column names is judged by its own name, and a query that cannot be read holds everything back", () => {
		const tables = normalizeTables([{ schema: "public", name: "users", visible: true, columns: [{ name: "email", type: "text", nullable: false }, { name: "plan", type: "text", nullable: false }] }]);
		const result = (columns: string[]): InsightResult => ({ columns, rows: [Object.fromEntries(columns.map((c) => [c, 1]))], truncated: false, durationMs: 1 });
		expect(resultColumns({ sql: "SELECT count(*) AS signups, max(u.plan) AS user_email FROM users u" }, result(["signups", "user_email"]), tables).map((c) => [c.name, c.access, c.detected])).toEqual([["signups", "ai", null], ["user_email", "people", "personal"]]);
		expect(resultColumns({ sql: "SELECT 'unterminated AS plan FROM users" }, result(["plan"]), tables).map((c) => [c.access, c.derived])).toEqual([["people", true]]);
		// A column of the same name in two tables: one "Only people" is enough.
		const two = normalizeTables([{ schema: "public", name: "a", visible: true, columns: [{ name: "label", type: "text", nullable: false, access: "ai" }] }, { schema: "public", name: "b", visible: true, columns: [{ name: "label", type: "text", nullable: false, access: "people" }] }]);
		expect(resultColumns({ sql: "SELECT a.label AS label FROM a" }, result(["label"]), two)[0]).toMatchObject({ access: "people", derived: false });
	});

	test("the line under an answer", () => {
		expect(statsReadLine({ read: ["Sign-ups this week"], withheld: [] })).toBe("Read: Sign-ups this week.");
		expect(statsReadLine({ read: ["A", "B", "C"], withheld: ["email"] })).toBe('Read: A, B and C. Not read: email, which is set to "Only people".');
		expect(statsReadLine({ read: [], withheld: ["email"] })).toBe("");
	});
});

import { newId, RequestError } from "@yard/shared";
import { addBlock, docIds, emptySpot, getBlock, readBlocks, updateBlock } from "@yard/shared/canvas";
import { type AgentChoice, InsightQuery, type InsightBoard, type InsightCard, type InsightMapping, type InsightProposal, type InsightResult, type InsightSource, type InsightTable, type InsightViz } from "@yard/shared/contract";
import { InsightSqlError, validateSelectSql } from "@yard/monitors";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { canvasBoard, canvasSheet, insightBoard, insightCard, insightSnapshot, insightSource, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { PromptStat } from "../chat/prompt.ts";
import { askOnce, firstJsonObject, OneShotError } from "../one-shot.ts";
import { ensureBoards } from "../sheets.ts";
import { callMonitor, monitorRunner } from "./runner-call.ts";

/**
 * Insights (docs/monitors.md → Insights), ported from Internalize's insights
 * module: a Postgres source per workspace, boards of cards, each card a
 * question answered by one SELECT. The model is asked through a one-shot turn
 * on the asking person's own agent account (`askOnce`); queries and
 * introspection run in the workspace's box on its runner (`insight.query`);
 * the API never connects to a customer database.
 */

export type SourceRow = typeof insightSource.$inferSelect;
export type BoardRow = typeof insightBoard.$inferSelect;
export type CardRow = typeof insightCard.$inferSelect;
type Person = { id: string; name: string; email: string };

/** What the board that takes the insight boards from before stats is called. */
export const STATS_BOARD_NAME = "Stats";

/** A card's title until its query has one: the start of the question. */
const titleOf = (question: string) => {
	const line = question.replace(/\s+/g, " ").trim();
	return line.length > 80 ? `${line.slice(0, 79)}…` : line;
};

const VIZ_WORDS: Record<InsightViz, string> = { stat: "a number", line: "a line graph", bar: "a bar graph", table: "a table" };

/** A board's interval, as one of a stat's: every hour or every day. */
const statRefresh = (minutes: number | null) => (minutes === null ? null : minutes <= 720 ? 60 : 1440);

function checkSql(text: string): string {
	const query = text.trim().replace(/;\s*$/, "");
	try {
		validateSelectSql(query);
	} catch (err) {
		throw new RequestError(422, "insight_sql_refused", err instanceof InsightSqlError ? err.message : "The query was refused.");
	}
	return query;
}

/** Snapshots kept per card. */
export const SNAPSHOTS_KEPT = 50;
/** Rows a card's query returns at most, and how long it may run. */
const MAX_ROWS = 10_000;
const QUERY_TIMEOUT_MS = 60_000;
/** How often the refresh worker looks for due boards. */
export const REFRESH_INTERVAL_MS = 60_000;
/** Numbers kept for a stat card's trend. */
const TREND = 20;

export const sourceSecretName = (id: string) => `insight-source:${id}`;

/** Host, port and database of a Postgres URL: what the app shows. Never the user or password. */
export function displayOf(url: string): string {
	try {
		const u = new URL(url);
		return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname && u.pathname !== "/" ? u.pathname : ""}`;
	} catch {
		throw new RequestError(400, "invalid_url", "That is not a postgres:// URL.");
	}
}

/** The model's whole view of the data: visible tables and columns only (ported from prompt.ts). */
export function schemaBlock(tables: InsightTable[]): string {
	return tables
		.filter((t) => t.visible)
		.map((t) => {
			const cols = t.columns.filter((c) => c.visible).map((c) => `  <column name="${c.name}" type="${c.type}" nullable="${c.nullable}"/>`);
			return `<table name="${t.schema}.${t.name}">\n${cols.join("\n")}\n</table>`;
		})
		.join("\n");
}

/** Names what the model may not touch, so it refuses instead of substituting. */
export function restrictedBlock(tables: InsightTable[]): string {
	const lines: string[] = [];
	for (const t of tables) {
		if (!t.visible) lines.push(`  <restricted_table>${t.schema}.${t.name}</restricted_table>`);
		else {
			const hidden = t.columns.filter((c) => !c.visible).map((c) => c.name);
			if (hidden.length) lines.push(`  <restricted_columns table="${t.schema}.${t.name}">${hidden.join(", ")}</restricted_columns>`);
		}
	}
	return lines.length ? `<restricted_data>\n  <notice>These tables and columns are hidden. Never query, join, reference or mention them. If the question needs them, answer with {"error": "…"}.</notice>\n${lines.join("\n")}\n</restricted_data>` : "";
}

/** The whole prompt. Its first line tells tooling (and the scripted agent) what kind of call this is. */
export function buildInsightPrompt(input: { question: string; tables: InsightTable[]; previous?: Pick<CardRow, "question" | "title" | "sql" | "viz"> | null }): string {
	const restricted = restrictedBlock(input.tables);
	return [
		"<!-- yard:mode=insight -->",
		"You are a PostgreSQL analytics expert. Translate the question into ONE read-only SQL query and say how to show it.",
		"",
		"<data_structure>",
		schemaBlock(input.tables) || "(no visible tables)",
		"</data_structure>",
		restricted,
		"<response_format>",
		'Reply with one JSON object and nothing else: {"title": "…", "sql": "…", "viz": "stat" | "table" | "line" | "bar", "mapping": {…}}',
		'- stat: one headline number; mapping {"value": "<column>"}.',
		"- table: rows as they are; mapping {}.",
		'- line: a measure over time; mapping {"x": "<time column>", "y": ["<column>", …]}.',
		'- bar: a measure per category or time bucket; mapping {"x": "<column>", "y": ["<column>"]}.',
		"- The mapped names must be the exact column aliases of the query.",
		'- If the question cannot be answered from the tables above, reply {"error": "…"} naming the tables that are available.',
		"</response_format>",
		"<rules>",
		"- SELECT (or WITH … SELECT) only, exactly one statement, no trailing semicolon, no comments.",
		"- Use ONLY the tables and columns listed above; never invent one. Qualify tables with their schema unless it is public.",
		"- Never SELECT *; alias every column. ORDER BY so the result is deterministic; LIMIT top-N questions.",
		"- Time series: emit one row per bucket over the window the question names (else the last 30 days) with generate_series and COALESCE(…, 0).",
		"- Do not call any tools. Do not explain.",
		"</rules>",
		input.previous ? `<previous_card>\nThe question refines this card: "${input.previous.question}" (${input.previous.viz}, "${input.previous.title}"):\n${input.previous.sql}\n</previous_card>` : "",
		`<question>\n${input.question.trim().slice(0, 1000)}\n</question>`,
	]
		.filter((part) => part !== "")
		.join("\n");
}

/** The model's answer, parsed strictly against `{sql,title,viz,mapping}`; its own refusal comes back as a 422. */
export function parseInsightReply(text: string): InsightQuery {
	const raw = firstJsonObject(text) as Record<string, unknown> | null;
	if (!raw) throw new RequestError(422, "insight_unparseable", "The agent's answer was not a query.");
	if (typeof raw.error === "string") throw new RequestError(422, "insight_refused", raw.error.slice(0, 500));
	const mapping = raw.mapping && typeof raw.mapping === "object" ? (raw.mapping as Record<string, unknown>) : {};
	// Models write a single y column as a string now and then.
	if (typeof mapping.y === "string") mapping.y = [mapping.y];
	const parsed = InsightQuery.safeParse({ ...raw, mapping });
	if (!parsed.success) throw new RequestError(422, "insight_unparseable", "The agent's answer did not have a query, a title and a chart type.");
	return { ...parsed.data, sql: parsed.data.sql.trim().replace(/;\s*$/, "") };
}

/** The single value of a stat card's result, for its trend. */
function statValue(card: Pick<CardRow, "viz" | "mapping">, result: InsightResult | null): number | null {
	if (card.viz !== "stat" || !result?.rows[0]) return null;
	const column = card.mapping.value ?? result.columns[0];
	const value = column ? Number(result.rows[0][column]) : Number.NaN;
	return Number.isFinite(value) ? value : null;
}

export class Insights {
	private timer: ReturnType<typeof setInterval> | null = null;
	/** Workspaces whose boards from before stats are being moved to tabs right now. */
	private readonly migrating = new Map<string, Promise<number>>();

	constructor(private readonly deps: AppDeps) {}

	/** `stats`: how many stats ask it (`sourceOut` counts them). */
	sourceDto(row: SourceRow, stats = 0): InsightSource {
		return { id: row.id, workspaceId: row.workspaceId, name: row.name, display: row.display, sslMode: row.sslMode, allowSelfSigned: row.allowSelfSigned, tables: row.tableStructure, introspectedAt: row.introspectedAt?.toISOString() ?? null, stats, createdAt: row.createdAt.toISOString() };
	}

	/** How many stats ask each of these databases. */
	private async statCounts(sourceIds: string[]): Promise<Map<string, number>> {
		if (!sourceIds.length) return new Map();
		const rows = await this.deps.db.select({ sourceId: insightBoard.sourceId, n: sql<number>`count(*)::int` }).from(insightCard).innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId)).where(inArray(insightBoard.sourceId, sourceIds)).groupBy(insightBoard.sourceId);
		return new Map(rows.map((r) => [r.sourceId, r.n]));
	}

	/** One database as the API answers it, with how many stats ask it. */
	async sourceOut(row: SourceRow): Promise<InsightSource> {
		return this.sourceDto(row, (await this.statCounts([row.id])).get(row.id) ?? 0);
	}

	async sources(workspaceId: string): Promise<InsightSource[]> {
		const rows = await this.deps.db.select().from(insightSource).where(eq(insightSource.workspaceId, workspaceId)).orderBy(asc(insightSource.createdAt));
		const counts = await this.statCounts(rows.map((r) => r.id));
		return rows.map((r) => this.sourceDto(r, counts.get(r.id) ?? 0));
	}

	async createSource(ws: { id: string; orgId: string }, body: { name: string; url: string; sslMode: SourceRow["sslMode"]; allowSelfSigned: boolean }, userId: string): Promise<SourceRow> {
		const display = displayOf(body.url);
		const [row] = await this.deps.db.insert(insightSource).values({ id: newId("isrc"), orgId: ws.orgId, workspaceId: ws.id, name: body.name, display, sslMode: body.sslMode, allowSelfSigned: body.allowSelfSigned, createdBy: userId }).returning();
		await this.deps.secrets.put("org", ws.orgId, sourceSecretName(row!.id), body.url);
		this.changed(row!.workspaceId, "insight-source", row!.id);
		return row!;
	}

	async updateSource(row: SourceRow, body: { name?: string; url?: string; sslMode?: SourceRow["sslMode"]; allowSelfSigned?: boolean; tables?: InsightTable[] }): Promise<SourceRow> {
		if (body.url) await this.deps.secrets.put("org", row.orgId, sourceSecretName(row.id), body.url);
		// Visibility is taken from what was sent, for tables and columns the source really has.
		const tables = body.tables
			? row.tableStructure.map((t) => {
					const sent = body.tables!.find((s) => s.schema === t.schema && s.name === t.name);
					return sent ? { ...t, visible: sent.visible, columns: t.columns.map((c) => ({ ...c, visible: sent.columns.find((sc) => sc.name === c.name)?.visible ?? c.visible })) } : t;
				})
			: row.tableStructure;
		const [updated] = await this.deps.db
			.update(insightSource)
			.set({ name: body.name ?? row.name, display: body.url ? displayOf(body.url) : row.display, sslMode: body.sslMode ?? row.sslMode, allowSelfSigned: body.allowSelfSigned ?? row.allowSelfSigned, tableStructure: tables })
			.where(eq(insightSource.id, row.id))
			.returning();
		this.changed(row.workspaceId, "insight-source", row.id);
		return updated!;
	}

	async removeSource(row: SourceRow): Promise<void> {
		await this.deps.db.delete(insightSource).where(eq(insightSource.id, row.id));
		await this.deps.secrets.delete("org", row.orgId, sourceSecretName(row.id));
		this.changed(row.workspaceId, "insight-source", row.id);
	}

	private async connection(row: SourceRow): Promise<string> {
		const url = await this.deps.secrets.get("org", row.orgId, sourceSecretName(row.id));
		if (!url) throw new RequestError(409, "source_unreadable", "This source's connection string cannot be read: enter it again.");
		return url;
	}

	/** Lists the source's tables and columns from inside the box; new ones are visible, and earlier choices are kept. */
	async introspect(row: SourceRow): Promise<SourceRow> {
		const target = await monitorRunner(this.deps, row.workspaceId);
		const out = await callMonitor(this.deps, target.runnerId, "insight.query", { workspaceId: row.workspaceId, mode: "introspect", url: await this.connection(row), sslMode: row.sslMode, allowSelfSigned: row.allowSelfSigned, allowPrivate: target.allowPrivate, maxRows: MAX_ROWS, timeoutMs: QUERY_TIMEOUT_MS }, QUERY_TIMEOUT_MS + 20_000).catch(rethrowQuery);
		const before = new Map(row.tableStructure.map((t) => [`${t.schema}.${t.name}`, t]));
		const tables: InsightTable[] = (out.tables ?? []).map((t) => {
			const old = before.get(`${t.schema}.${t.name}`);
			return { schema: t.schema, name: t.name, visible: old?.visible ?? true, columns: t.columns.map((c) => ({ ...c, visible: old?.columns.find((oc) => oc.name === c.name)?.visible ?? true })) };
		});
		const [updated] = await this.deps.db.update(insightSource).set({ tableStructure: tables, introspectedAt: new Date() }).where(eq(insightSource.id, row.id)).returning();
		this.changed(row.workspaceId, "insight-source", row.id);
		return updated!;
	}

	/**
	 * Runs one validated SELECT on the source, read-only, in the box. Only `runCard` calls it, with a card's approved
	 * query: nothing an agent wrote reaches a database before a person approved it.
	 */
	async query(source: SourceRow, text: string): Promise<InsightResult> {
		checkSql(text);
		const target = await monitorRunner(this.deps, source.workspaceId);
		const out = await callMonitor(this.deps, target.runnerId, "insight.query", { workspaceId: source.workspaceId, mode: "query", url: await this.connection(source), sslMode: source.sslMode, allowSelfSigned: source.allowSelfSigned, allowPrivate: target.allowPrivate, sql: text, maxRows: MAX_ROWS, timeoutMs: QUERY_TIMEOUT_MS }, QUERY_TIMEOUT_MS + 20_000).catch(rethrowQuery);
		if (!out.result) throw new RequestError(502, "insight_failed", "The runner returned no rows.");
		return out.result;
	}

	// ---- boards and cards ----------------------------------------------------------------------------------------

	async getBoard(id: string): Promise<BoardRow | null> {
		const [row] = await this.deps.db.select().from(insightBoard).where(eq(insightBoard.id, id));
		return row ?? null;
	}

	async boards(workspaceId: string) {
		const rows = await this.deps.db.select().from(insightBoard).where(eq(insightBoard.workspaceId, workspaceId)).orderBy(asc(insightBoard.createdAt));
		const counts = rows.length ? await this.deps.db.select({ boardId: insightCard.boardId, n: sql<number>`count(*)::int` }).from(insightCard).where(inArray(insightCard.boardId, rows.map((r) => r.id))).groupBy(insightCard.boardId) : [];
		const byBoard = new Map(counts.map((c) => [c.boardId, c.n]));
		return rows.map((r) => ({ ...this.boardHead(r), cardCount: byBoard.get(r.id) ?? 0 }));
	}

	private boardHead(row: BoardRow) {
		return { id: row.id, workspaceId: row.workspaceId, sourceId: row.sourceId, name: row.name, holder: row.holder, sheetId: row.sheetId, refreshMinutes: row.refreshMinutes, lastRefreshedAt: row.lastRefreshedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
	}

	async cardDtos(cards: CardRow[]): Promise<InsightCard[]> {
		if (!cards.length) return [];
		const snaps = await this.deps.db
			.select()
			.from(insightSnapshot)
			.where(and(inArray(insightSnapshot.cardId, cards.map((c) => c.id)), sql`${insightSnapshot.id} in (select id from (select id, row_number() over (partition by card_id order by created_at desc) as n from insight_snapshot where card_id in ${cards.map((c) => c.id)}) r where r.n <= ${TREND})`))
			.orderBy(desc(insightSnapshot.takenAt));
		const boards = new Map((await this.deps.db.select().from(insightBoard).where(inArray(insightBoard.id, [...new Set(cards.map((c) => c.boardId))]))).map((b) => [b.id, b]));
		return cards.map((card) => {
			const mine = snaps.filter((s) => s.cardId === card.id);
			const latest = mine[0] ?? null;
			const board = boards.get(card.boardId);
			return {
				id: card.id,
				boardId: card.boardId,
				sourceId: board?.sourceId ?? "",
				sheetId: board?.sheetId ?? null,
				blockId: card.blockId,
				question: card.question,
				title: card.title,
				sql: card.sql,
				viz: card.viz,
				mapping: card.mapping,
				status: card.status,
				proposal: card.proposal,
				askedQuestion: card.askedQuestion,
				error: card.error,
				refreshMinutes: card.refreshMinutes,
				lastRunAt: card.lastRunAt?.toISOString() ?? null,
				position: card.position,
				latest: latest ? { id: latest.id, result: latest.result, error: latest.error, takenAt: latest.takenAt.toISOString() } : null,
				trend: mine
					.slice()
					.reverse()
					.map((s) => statValue(card, s.result))
					.filter((v): v is number => v !== null),
				createdAt: card.createdAt.toISOString(),
			};
		});
	}

	async board(row: BoardRow): Promise<InsightBoard> {
		const cards = await this.deps.db.select().from(insightCard).where(eq(insightCard.boardId, row.id)).orderBy(asc(insightCard.position), asc(insightCard.createdAt));
		return { ...this.boardHead(row), cards: await this.cardDtos(cards) };
	}

	async createBoard(ws: { id: string; orgId: string }, body: { name: string; sourceId: string; refreshMinutes: number | null }, userId: string): Promise<BoardRow> {
		const [source] = await this.deps.db.select({ id: insightSource.id }).from(insightSource).where(and(eq(insightSource.id, body.sourceId), eq(insightSource.workspaceId, ws.id)));
		if (!source) throw new RequestError(400, "source_not_found", "That source is not in this workspace.");
		const [row] = await this.deps.db.insert(insightBoard).values({ id: newId("ibrd"), orgId: ws.orgId, workspaceId: ws.id, sourceId: body.sourceId, name: body.name, refreshMinutes: body.refreshMinutes, createdBy: userId }).returning();
		this.changed(ws.id, "insight-board", row!.id);
		return row!;
	}

	/**
	 * "Ask" on a board: a one-shot turn on the asker's own agent account, its answer parsed strictly and checked as one
	 * SELECT. It is saved as a proposed card and does not run: a person approves it first (`approve`).
	 */
	async ask(board: BoardRow, question: string, userId: string): Promise<InsightCard> {
		const [source] = await this.deps.db.select().from(insightSource).where(eq(insightSource.id, board.sourceId));
		if (!source) throw new RequestError(409, "source_not_found", "This board's source is gone.");
		if (!source.tableStructure.length) throw new RequestError(409, "source_not_introspected", "Read the source's tables first (Introspect), so the agent knows what it may query.");
		const target = await monitorRunner(this.deps, board.workspaceId);
		let answer: Awaited<ReturnType<typeof askOnce>>;
		try {
			answer = await askOnce(this.deps, { runnerId: target.runnerId, workspaceId: board.workspaceId, userId, prompt: buildInsightPrompt({ question, tables: source.tableStructure }) });
		} catch (err) {
			if (err instanceof OneShotError) throw err;
			throw new RequestError(502, "agent_failed", "The agent could not be asked.");
		}
		const query = parseInsightReply(answer.text);
		const text = checkSql(query.sql);
		const [card] = await this.deps.db
			.insert(insightCard)
			.values({ id: newId("icrd"), boardId: board.id, question, title: query.title, sql: "", viz: query.viz, mapping: query.mapping, status: "proposed", proposal: { question, sql: text, title: query.title, viz: query.viz, mapping: query.mapping, at: new Date().toISOString() }, position: await this.nextPosition(board.id), agent: `${answer.provider}${answer.model ? `/${answer.model}` : ""}`, createdBy: userId })
			.returning();
		this.changed(board.workspaceId, "insight-board", board.id);
		return (await this.cardDtos([card!]))[0]!;
	}

	private async nextPosition(boardId: string): Promise<number> {
		const [{ position } = { position: 0 }] = await this.deps.db.select({ position: sql<number>`coalesce(max(${insightCard.position}) + 1, 0)::int` }).from(insightCard).where(eq(insightCard.boardId, boardId));
		return position;
	}

	// ---- stats: one card per stat block of a tab -----------------------------------------------------------------

	async card(id: string): Promise<CardRow | null> {
		return (await this.deps.db.select().from(insightCard).where(eq(insightCard.id, id)))[0] ?? null;
	}

	async dto(id: string): Promise<InsightCard> {
		const row = await this.card(id);
		if (!row) throw new RequestError(404, "card_not_found");
		return (await this.cardDtos([row]))[0]!;
	}

	/** The card a stat block of a tab shows (`sheetId` null: the first tab). */
	async cardOfBlock(workspaceId: string, sheetId: string | null, blockId: string): Promise<{ card: CardRow; board: BoardRow } | null> {
		const [found] = await this.deps.db
			.select({ card: insightCard, board: insightBoard })
			.from(insightCard)
			.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
			.where(and(eq(insightBoard.workspaceId, workspaceId), eq(insightBoard.holder, true), sheetId ? eq(insightBoard.sheetId, sheetId) : isNull(insightBoard.sheetId), eq(insightCard.blockId, blockId)))
			.orderBy(desc(insightCard.createdAt))
			.limit(1);
		return found ?? null;
	}

	/** The stats of a workspace's tabs (of one tab with `sheetId`; null: the first), each with its last result. */
	async stats(workspaceId: string, sheetId?: string | null): Promise<InsightCard[]> {
		const rows = await this.deps.db
			.select({ card: insightCard })
			.from(insightCard)
			.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
			.where(and(eq(insightBoard.workspaceId, workspaceId), eq(insightBoard.holder, true), sheetId === undefined ? undefined : sheetId ? eq(insightBoard.sheetId, sheetId) : isNull(insightBoard.sheetId)))
			.orderBy(asc(insightCard.createdAt));
		return this.cardDtos(rows.map((r) => r.card));
	}

	/** The hidden holder of a tab's stats on one source, made when the tab has none for it. */
	async holder(ws: { id: string; orgId: string }, sheetId: string | null, source: Pick<SourceRow, "id" | "name">, userId: string): Promise<BoardRow> {
		const { db } = this.deps;
		const where = and(eq(insightBoard.workspaceId, ws.id), eq(insightBoard.holder, true), eq(insightBoard.sourceId, source.id), sheetId ? eq(insightBoard.sheetId, sheetId) : isNull(insightBoard.sheetId));
		const [existing] = await db.select().from(insightBoard).where(where).orderBy(asc(insightBoard.createdAt)).limit(1);
		if (existing) return existing;
		const [made] = await db.insert(insightBoard).values({ id: newId("ibrd"), orgId: ws.orgId, workspaceId: ws.id, sourceId: source.id, name: source.name, holder: true, sheetId, refreshMinutes: null, createdBy: userId }).returning();
		return made!;
	}

	/** Writes to the stat block of a card, when its tab can be reached; a block that is gone, or a runner that is away, is no error. */
	private async writeBlock(workspaceId: string, sheetId: string | null, blockId: string, patch: { cardId?: string; title?: string; sourceId?: string; question?: string }): Promise<void> {
		const [ws] = await this.deps.db.select({ runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws?.runnerId || ws.status !== "ready" || !this.deps.links.isOnline(ws.runnerId)) return;
		await this.deps.rooms
			.edit(docIds.sheet(workspaceId, sheetId), ws.runnerId, (doc) => {
				const block = getBlock(doc, blockId);
				if (block?.type !== "stat") return;
				const next = Object.fromEntries(Object.entries(patch).filter(([key, value]) => value !== undefined && (block as Record<string, unknown>)[key] !== value));
				if (Object.keys(next).length) updateBlock(doc, blockId, next, "api");
			})
			.catch((err) => console.error(JSON.stringify({ tag: "stat_block_write_failed", workspaceId, blockId, error: String(err) })));
	}

	/**
	 * "Add stat": the card of a stat block, with nothing approved yet, and a turn in the block's own chat that turns
	 * the question into a query. Without `blockId` the block is added to the tab here (the runner must be online).
	 * Asked again for a block that has a card, the question goes to that card (`askAgain`).
	 */
	async addStat(ws: { id: string; orgId: string; runnerId: string | null }, input: { sheetId: string | null; blockId?: string; sourceId: string; question: string; viz?: InsightViz } & AgentChoice, person: Person): Promise<{ card: InsightCard; chatId: string; blockId: string }> {
		const { db, chats, rooms, links } = this.deps;
		const [source] = await db.select().from(insightSource).where(and(eq(insightSource.id, input.sourceId), eq(insightSource.workspaceId, ws.id)));
		if (!source) throw new RequestError(400, "source_not_found", "That database is not connected to this workspace.");
		if (!source.tableStructure.length) throw new RequestError(409, "source_not_introspected", "Read the database's tables first, so the agent knows what it may query.");
		const choice = { provider: input.provider, model: input.model, effort: input.effort };
		const existing = input.blockId ? await this.cardOfBlock(ws.id, input.sheetId, input.blockId) : null;
		if (existing) return { ...(await this.askAgain(existing.card, existing.board, input.question, person, { ...choice, viz: input.viz })), blockId: input.blockId! };
		const title = titleOf(input.question);
		let blockId = input.blockId;
		if (!blockId) {
			if (!ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline, so the stat cannot be put on the board now.");
			blockId = await rooms.edit(docIds.sheet(ws.id, input.sheetId), ws.runnerId, (doc) => {
				const spot = emptySpot(readBlocks(doc), 300, 200);
				return addBlock(doc, { type: "stat", ...spot, title, sourceId: source.id, question: input.question, ...(input.viz ? { viz: input.viz } : {}), by: person.name, byId: person.id }, "api").id;
			});
		}
		const board = await this.holder(ws, input.sheetId, source, person.id);
		const [card] = await db
			.insert(insightCard)
			.values({ id: newId("icrd"), boardId: board.id, question: input.question, title, sql: "", viz: input.viz ?? "table", status: "proposed", askedQuestion: input.question, blockId, position: await this.nextPosition(board.id), createdBy: person.id })
			.returning();
		const chat = await chats.ensureBlock(ws.id, input.sheetId, blockId, person.id, title);
		if (input.blockId) await this.writeBlock(ws.id, input.sheetId, blockId, { cardId: card!.id, title, sourceId: source.id, question: input.question });
		else await this.writeBlock(ws.id, input.sheetId, blockId, { cardId: card!.id });
		await chats.send(chat, person, { text: questionMessage(input.question, input.viz), ...choice }, "chat");
		this.changed(ws.id, "insight-card", card!.id);
		return { card: (await this.cardDtos([card!]))[0]!, chatId: chat.id, blockId };
	}

	/**
	 * A new question for a stat: it goes to the block's chat and comes back as a new query to approve. The approved
	 * query and its last result stay as they are until then.
	 */
	async askAgain(card: CardRow, board: BoardRow, question: string, person: Person, choice: AgentChoice & { viz?: InsightViz } = {}): Promise<{ card: InsightCard; chatId: string }> {
		if (!card.blockId || !board.holder) throw new RequestError(409, "stat_has_no_block", "This card is not on a board yet, so it has no chat to ask in.");
		const { viz, ...agent } = choice;
		const chat = await this.deps.chats.ensureBlock(board.workspaceId, board.sheetId, card.blockId, person.id, card.title);
		// An earlier proposal answered an earlier question: the new one replaces it when it comes.
		const [updated] = await this.deps.db.update(insightCard).set({ askedQuestion: question, proposal: null, ...(card.status === "proposed" ? { question, title: titleOf(question) } : {}) }).where(eq(insightCard.id, card.id)).returning();
		await this.deps.chats.send(chat, person, { text: questionMessage(question, viz), ...agent }, "chat");
		this.changed(board.workspaceId, "insight-card", card.id);
		return { card: (await this.cardDtos([updated!]))[0]!, chatId: chat.id };
	}

	/** "Ask the agent to fix it": the error of the last run goes into the block's chat as a turn. */
	async fix(card: CardRow, board: BoardRow, person: Person, choice: AgentChoice = {}): Promise<{ card: InsightCard; chatId: string }> {
		if (!card.blockId || !board.holder) throw new RequestError(409, "stat_has_no_block", "This card is not on a board yet, so it has no chat to ask in.");
		const [last] = card.error ? [] : await this.deps.db.select({ error: insightSnapshot.error }).from(insightSnapshot).where(eq(insightSnapshot.cardId, card.id)).orderBy(desc(insightSnapshot.takenAt)).limit(1);
		const error = card.error ?? last?.error ?? null;
		if (!error) throw new RequestError(409, "nothing_to_fix", "The last run of this stat did not fail.");
		const chat = await this.deps.chats.ensureBlock(board.workspaceId, board.sheetId, card.blockId, person.id, card.title);
		const text = [`The query failed when it ran:`, "", "```", error, "```", "", "The query:", "", "```sql", card.sql, "```", "", "Fix it and hand in the corrected query. It is run again once a person approves it."].join("\n");
		const [updated] = await this.deps.db.update(insightCard).set({ askedQuestion: card.question }).where(eq(insightCard.id, card.id)).returning();
		await this.deps.chats.send(chat, person, { text, ...choice }, "chat");
		this.changed(board.workspaceId, "insight-card", card.id);
		return { card: (await this.cardDtos([updated!]))[0]!, chatId: chat.id };
	}

	/**
	 * `yard insight ask --sql …` in a stat block's chat: the query the agent wrote, kept beside what the card has.
	 * Checked as one SELECT, never run. The block gets its card and, while nothing is approved, the query's title.
	 */
	async propose(chat: { workspaceId: string; sheetId: string | null; blockId: string | null }, query: { sql: string; title: string; viz?: InsightViz; mapping?: InsightMapping }): Promise<InsightCard> {
		const found = chat.blockId ? await this.cardOfBlock(chat.workspaceId, chat.sheetId, chat.blockId) : null;
		if (!found) throw new RequestError(409, "not_a_stat_chat", "This is not the chat of a stat block, so there is no stat to write the query to. In the workspace's chat, `yard insight add \"<question>\"` puts a stat on the board.");
		const { card, board } = found;
		const text = checkSql(query.sql);
		const proposal: InsightProposal = { question: card.askedQuestion ?? card.question, sql: text, title: query.title, viz: query.viz ?? card.viz, mapping: query.mapping ?? {}, at: new Date().toISOString() };
		const [updated] = await this.deps.db.update(insightCard).set({ proposal, askedQuestion: null, ...(card.status === "proposed" ? { title: query.title, question: proposal.question } : {}) }).where(eq(insightCard.id, card.id)).returning();
		await this.writeBlock(board.workspaceId, board.sheetId, card.blockId!, { cardId: card.id, ...(card.status === "proposed" ? { title: query.title } : {}) });
		this.changed(board.workspaceId, "insight-card", card.id);
		return (await this.cardDtos([updated!]))[0]!;
	}

	/**
	 * "Approve and run": the proposed query (or `edited`, the person's own version of it) becomes the card's query,
	 * with the proposal's question, title and chart, and runs. With nothing proposed, `edited` alone is a query a
	 * person wrote: saving it approves it (`keep`: the card's question and title stay).
	 */
	async approve(card: CardRow, board: BoardRow, edited?: string, keep = false): Promise<InsightCard> {
		const proposal = keep ? null : card.proposal;
		const wanted = edited ?? proposal?.sql ?? (card.status === "approved" ? card.sql : "");
		if (!wanted) throw new RequestError(409, "nothing_to_approve", "This stat has no query to approve yet.");
		const text = checkSql(wanted);
		// Told before anything is saved: an approval that cannot run now would look approved and empty.
		await monitorRunner(this.deps, board.workspaceId);
		const [updated] = await this.deps.db
			.update(insightCard)
			.set({ sql: text, status: "approved", proposal: null, askedQuestion: null, error: null, ...(proposal ? { question: proposal.question, title: proposal.title, viz: proposal.viz, mapping: proposal.mapping } : {}) })
			.where(eq(insightCard.id, card.id))
			.returning();
		if (updated!.blockId && board.holder) await this.writeBlock(board.workspaceId, board.sheetId, updated!.blockId, { cardId: card.id, title: updated!.title, question: updated!.question });
		await this.runCard(updated!, board, true);
		return this.dto(card.id);
	}

	/**
	 * Runs a card's approved query and keeps the result as a snapshot (the last 50 per card). A run that fails keeps
	 * its error on the card and as a snapshot. A card without an approved query is refused: this is the one place a
	 * card's SQL goes to a database from. `manual`: a person asked, so a runner that is away is told to them (409)
	 * rather than kept as the card's error.
	 */
	async runCard(card: CardRow, board: BoardRow, manual = false, source?: SourceRow | null): Promise<void> {
		if (card.status !== "approved" || !card.sql.trim()) throw new RequestError(409, "stat_not_approved", "This stat's query was not approved yet, so it does not run.");
		const from = source === undefined ? ((await this.deps.db.select().from(insightSource).where(eq(insightSource.id, board.sourceId)))[0] ?? null) : source;
		let result: InsightResult | null = null;
		let error: string | null = null;
		try {
			if (!from) throw new Error("This stat's database is gone.");
			result = await this.query(from, card.sql);
		} catch (err) {
			if (manual && err instanceof RequestError && (err.code === "runner_offline" || err.code === "runner_outdated")) throw err;
			error = err instanceof Error ? err.message.slice(0, 500) : String(err);
		}
		await this.deps.db.insert(insightSnapshot).values({ id: newId("isnp"), cardId: card.id, result, error });
		await this.deps.db.execute(sql`delete from insight_snapshot where card_id = ${card.id} and id not in (select id from insight_snapshot where card_id = ${card.id} order by created_at desc limit ${SNAPSHOTS_KEPT})`);
		await this.deps.db.update(insightCard).set({ error, lastRunAt: new Date() }).where(eq(insightCard.id, card.id));
		this.changed(board.workspaceId, "insight-card", card.id);
	}

	/** "Run all stats again" on a tab: every approved stat of it, one after another. Proposed ones are left alone. */
	async runTab(workspaceId: string, sheetId: string | null): Promise<InsightCard[]> {
		await monitorRunner(this.deps, workspaceId);
		const rows = await this.deps.db
			.select({ card: insightCard, board: insightBoard })
			.from(insightCard)
			.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
			.where(and(eq(insightBoard.workspaceId, workspaceId), eq(insightBoard.holder, true), sheetId ? eq(insightBoard.sheetId, sheetId) : isNull(insightBoard.sheetId), eq(insightCard.status, "approved")))
			.orderBy(asc(insightCard.createdAt));
		for (const { card, board } of rows) await this.runCard(card, board, true);
		return this.stats(workspaceId, sheetId);
	}

	/** What a stat's chat is told about its block: the database as far as the agent may see it, and what is approved. */
	async promptFor(workspaceId: string, sheetId: string | null, blockId: string): Promise<PromptStat | null> {
		const found = await this.cardOfBlock(workspaceId, sheetId, blockId);
		if (!found) return null;
		const [source] = await this.deps.db.select().from(insightSource).where(eq(insightSource.id, found.board.sourceId));
		if (!source) return null;
		const { card } = found;
		return {
			source: `${source.name} (${source.display})`,
			schema: schemaBlock(source.tableStructure),
			restricted: restrictedBlock(source.tableStructure),
			approved: card.status === "approved" && card.sql ? { question: card.question, title: card.title, sql: card.sql, viz: card.viz } : null,
			error: card.status === "approved" ? card.error : null,
		};
	}

	/**
	 * Moves the insight boards from before stats onto tabs: each becomes a tab named after it on a board "Stats", with
	 * one stat block per card, and is from then on that tab's hidden holder. The cards keep their queries, their
	 * approval and their results. Needs the runner (the blocks are written into the tab's document), so it runs when
	 * the workspace is read while its runner is online; a board is moved once. Returns how many were moved.
	 *
	 * An old `insight` block that shows the board on another tab is not turned into stat blocks: a card belongs to one
	 * tab (its holder board's), and a stat block reads its card from its own tab, so a copy there would find nothing.
	 * The block stays, reads `holder` and `sheetId` from the board, and says "This board moved to Stats" with the way
	 * to that tab (`apps/web/src/lib/canvas/blocks/Insight.svelte`).
	 */
	migrateBoards(ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
		const running = this.migrating.get(ws.id);
		if (running) return running;
		const work = this.moveBoards(ws).finally(() => this.migrating.delete(ws.id));
		this.migrating.set(ws.id, work);
		return work;
	}

	private async moveBoards(ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
		const { db, rooms, links } = this.deps;
		const legacy = await db.select().from(insightBoard).where(and(eq(insightBoard.workspaceId, ws.id), eq(insightBoard.holder, false))).orderBy(asc(insightBoard.createdAt));
		if (!legacy.length) return 0;
		const runnerId = ws.runnerId;
		if (!runnerId || ws.status !== "ready" || !links.isOnline(runnerId)) return 0;
		const boards = await ensureBoards(db, ws.id);
		let stats = boards.find((b) => !b.first && b.name === STATS_BOARD_NAME);
		if (!stats) [stats] = await db.insert(canvasBoard).values({ workspaceId: ws.id, name: STATS_BOARD_NAME, position: boards.reduce((max, b) => Math.max(max, b.position + 1), 0) }).returning();
		let moved = 0;
		for (const board of legacy) {
			const cards = await db.select().from(insightCard).where(eq(insightCard.boardId, board.id)).orderBy(asc(insightCard.position), asc(insightCard.createdAt));
			const [{ position } = { position: 0 }] = await db.select({ position: sql<number>`coalesce(max(${canvasSheet.position}) + 1, 0)::int` }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id));
			const [sheet] = await db.insert(canvasSheet).values({ workspaceId: ws.id, boardId: stats!.id, name: board.name, position, createdBy: board.createdBy }).returning();
			try {
				// Three to a row, in the board's order.
				const blockIds = await rooms.edit(docIds.sheet(ws.id, sheet!.id), runnerId, (doc) => cards.map((card, i) => addBlock(doc, { type: "stat", x: 60 + (i % 3) * 340, y: 60 + Math.floor(i / 3) * 260, w: 300, h: 220, title: card.title, cardId: card.id, sourceId: board.sourceId, question: card.question }, "api").id));
				// Another request moved it meanwhile: its tab stands, this one goes.
				const [claimed] = await db.update(insightBoard).set({ holder: true, sheetId: sheet!.id, refreshMinutes: null }).where(and(eq(insightBoard.id, board.id), eq(insightBoard.holder, false))).returning({ id: insightBoard.id });
				if (!claimed) throw new Error("moved by another request");
				for (const [i, card] of cards.entries()) await db.update(insightCard).set({ blockId: blockIds[i]!, refreshMinutes: statRefresh(board.refreshMinutes), lastRunAt: board.lastRefreshedAt }).where(eq(insightCard.id, card.id));
				moved++;
				this.changed(ws.id, "insight-board", board.id);
			} catch (err) {
				await db.delete(canvasSheet).where(eq(canvasSheet.id, sheet!.id));
				console.error(JSON.stringify({ tag: "insight_board_move_failed", boardId: board.id, error: String(err) }));
			}
		}
		if (moved) this.deps.broker.publish(`ws:${ws.id}`, "sheets.changed", { workspaceId: ws.id });
		return moved;
	}

	/** Re-runs every approved card of a board. A card that fails keeps its error; a proposed one is not run. */
	async refresh(board: BoardRow): Promise<void> {
		const [source] = await this.deps.db.select().from(insightSource).where(eq(insightSource.id, board.sourceId));
		const cards = await this.deps.db.select().from(insightCard).where(and(eq(insightCard.boardId, board.id), eq(insightCard.status, "approved")));
		for (const card of cards) await this.runCard(card, board, false, source ?? null);
		await this.deps.db.update(insightBoard).set({ lastRefreshedAt: new Date() }).where(eq(insightBoard.id, board.id));
		this.changed(board.workspaceId, "insight-board", board.id);
	}

	/** Boards from before stats whose refresh is due, and stats whose own interval is: run one after another. Only approved queries run. */
	async tick(now = new Date()): Promise<number> {
		const online = new Map<string, boolean>();
		const reachable = async (workspaceId: string) => {
			if (!online.has(workspaceId)) online.set(workspaceId, this.deps.links.isOnline((await monitorRunner(this.deps, workspaceId).catch(() => null))?.runnerId ?? ""));
			return online.get(workspaceId)!;
		};
		const due = await this.deps.db
			.select()
			.from(insightBoard)
			.where(and(isNotNull(insightBoard.refreshMinutes), or(sql`${insightBoard.lastRefreshedAt} is null`, lt(insightBoard.lastRefreshedAt, sql`${now}::timestamptz - make_interval(mins => ${insightBoard.refreshMinutes})`))))
			.limit(20);
		let done = 0;
		for (const board of due) {
			if (!(await reachable(board.workspaceId))) continue;
			await this.refresh(board).catch((err) => console.error(JSON.stringify({ tag: "insight_refresh_failed", boardId: board.id, error: String(err) })));
			done++;
		}
		const stats = await this.deps.db
			.select({ card: insightCard, board: insightBoard })
			.from(insightCard)
			.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
			.where(and(eq(insightCard.status, "approved"), isNotNull(insightCard.refreshMinutes), or(sql`${insightCard.lastRunAt} is null`, lt(insightCard.lastRunAt, sql`${now}::timestamptz - make_interval(mins => ${insightCard.refreshMinutes})`))))
			.limit(50);
		for (const { card, board } of stats) {
			if (!(await reachable(board.workspaceId))) continue;
			await this.runCard(card, board).catch((err) => console.error(JSON.stringify({ tag: "stat_refresh_failed", cardId: card.id, error: String(err) })));
			done++;
		}
		return done;
	}

	start(leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
		if (this.timer) return;
		const run = () => void leader("insights", async () => void (await this.tick())).catch((err) => console.error(JSON.stringify({ tag: "insight_worker_failed", error: String(err) })));
		this.timer = setInterval(run, REFRESH_INTERVAL_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	changed(workspaceId: string, kind: string, id: string): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "monitor.changed", { workspaceId, kind, id });
	}
}

/** A query the box refused or the database rejected is the asker's to fix (422); the runner being gone is a 409. */
function rethrowQuery(err: unknown): never {
	if (err instanceof RequestError && (err.code === "insight_failed" || err.code === "monitor_failed")) throw new RequestError(422, "insight_query_failed", err.message);
	throw err;
}

/** What is written into a stat's chat for a question: the question, and how the person wants it shown. */
function questionMessage(question: string, viz?: InsightViz): string {
	return viz ? `${question.trim()}\n\nShow as: ${VIZ_WORDS[viz]} (${viz})` : question.trim();
}

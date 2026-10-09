import { newId, RequestError } from "@yard/shared";
import { InsightQuery, type InsightBoard, type InsightCard, type InsightResult, type InsightSource, type InsightTable } from "@yard/shared/contract";
import { InsightSqlError, validateSelectSql } from "@yard/monitors";
import { and, asc, desc, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { insightBoard, insightCard, insightSnapshot, insightSource } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { askOnce, firstJsonObject, OneShotError } from "../one-shot.ts";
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

	constructor(private readonly deps: AppDeps) {}

	sourceDto(row: SourceRow): InsightSource {
		return { id: row.id, workspaceId: row.workspaceId, name: row.name, display: row.display, sslMode: row.sslMode, allowSelfSigned: row.allowSelfSigned, tables: row.tableStructure, introspectedAt: row.introspectedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
	}

	async sources(workspaceId: string): Promise<InsightSource[]> {
		const rows = await this.deps.db.select().from(insightSource).where(eq(insightSource.workspaceId, workspaceId)).orderBy(asc(insightSource.createdAt));
		return rows.map((r) => this.sourceDto(r));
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

	/** Runs one validated SELECT on the source, read-only, in the box. */
	async query(source: SourceRow, text: string): Promise<InsightResult> {
		try {
			validateSelectSql(text);
		} catch (err) {
			throw new RequestError(422, "insight_sql_refused", err instanceof InsightSqlError ? err.message : "The query was refused.");
		}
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
		return { id: row.id, workspaceId: row.workspaceId, sourceId: row.sourceId, name: row.name, refreshMinutes: row.refreshMinutes, lastRefreshedAt: row.lastRefreshedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
	}

	async cardDtos(cards: CardRow[]): Promise<InsightCard[]> {
		if (!cards.length) return [];
		const snaps = await this.deps.db
			.select()
			.from(insightSnapshot)
			.where(and(inArray(insightSnapshot.cardId, cards.map((c) => c.id)), sql`${insightSnapshot.id} in (select id from (select id, row_number() over (partition by card_id order by created_at desc) as n from insight_snapshot where card_id in ${cards.map((c) => c.id)}) r where r.n <= ${TREND})`))
			.orderBy(desc(insightSnapshot.takenAt));
		return cards.map((card) => {
			const mine = snaps.filter((s) => s.cardId === card.id);
			const latest = mine[0] ?? null;
			return {
				id: card.id,
				boardId: card.boardId,
				question: card.question,
				title: card.title,
				sql: card.sql,
				viz: card.viz,
				mapping: card.mapping,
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
	 * "Ask": a one-shot turn on the asker's own agent account, its answer parsed strictly, the SQL validated as one
	 * SELECT, run read-only on the runner, and saved as a card with its first snapshot. A query the model wrote that
	 * is not a single SELECT (a DELETE, say) is refused before it goes anywhere.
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
		const result = await this.query(source, query.sql);
		const [{ position } = { position: 0 }] = await this.deps.db.select({ position: sql<number>`coalesce(max(${insightCard.position}) + 1, 0)::int` }).from(insightCard).where(eq(insightCard.boardId, board.id));
		const [card] = await this.deps.db
			.insert(insightCard)
			.values({ id: newId("icrd"), boardId: board.id, question, title: query.title, sql: query.sql, viz: query.viz, mapping: query.mapping, position, agent: `${answer.provider}${answer.model ? `/${answer.model}` : ""}`, createdBy: userId })
			.returning();
		await this.deps.db.insert(insightSnapshot).values({ id: newId("isnp"), cardId: card!.id, result });
		this.changed(board.workspaceId, "insight-board", board.id);
		return (await this.cardDtos([card!]))[0]!;
	}

	/** Re-runs every card of a board and keeps the last 50 snapshots per card. A card that fails keeps its error as a snapshot. */
	async refresh(board: BoardRow): Promise<void> {
		const [source] = await this.deps.db.select().from(insightSource).where(eq(insightSource.id, board.sourceId));
		const cards = await this.deps.db.select().from(insightCard).where(eq(insightCard.boardId, board.id));
		for (const card of cards) {
			let result: InsightResult | null = null;
			let error: string | null = null;
			try {
				if (!source) throw new Error("This board's source is gone.");
				result = await this.query(source, card.sql);
			} catch (err) {
				error = err instanceof Error ? err.message.slice(0, 500) : String(err);
			}
			await this.deps.db.insert(insightSnapshot).values({ id: newId("isnp"), cardId: card.id, result, error });
			await this.deps.db.execute(sql`delete from insight_snapshot where card_id = ${card.id} and id not in (select id from insight_snapshot where card_id = ${card.id} order by created_at desc limit ${SNAPSHOTS_KEPT})`);
		}
		await this.deps.db.update(insightBoard).set({ lastRefreshedAt: new Date() }).where(eq(insightBoard.id, board.id));
		this.changed(board.workspaceId, "insight-board", board.id);
	}

	/** Boards whose refresh is due, refreshed one after another. */
	async tick(now = new Date()): Promise<number> {
		const due = await this.deps.db
			.select()
			.from(insightBoard)
			.where(and(isNotNull(insightBoard.refreshMinutes), or(sql`${insightBoard.lastRefreshedAt} is null`, lt(insightBoard.lastRefreshedAt, sql`${now}::timestamptz - make_interval(mins => ${insightBoard.refreshMinutes})`))))
			.limit(20);
		let done = 0;
		for (const board of due) {
			if (!this.deps.links.isOnline((await monitorRunner(this.deps, board.workspaceId).catch(() => null))?.runnerId ?? "")) continue;
			await this.refresh(board).catch((err) => console.error(JSON.stringify({ tag: "insight_refresh_failed", boardId: board.id, error: String(err) })));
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

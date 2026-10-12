import { newId, RequestError } from "@yard/shared";
import { addBlock, docIds, emptySpot, getBlock, readBlocks, updateBlock } from "@yard/shared/canvas";
import { type AgentChoice, type InsightAccess, InsightQuery, insightDisplay, type InsightTarget, parseInsightDisplay, type InsightBoard, type InsightCard, type InsightMapping, type InsightProposal, type InsightResult, type InsightResultColumn, type InsightSource, type InsightTable, type InsightViz } from "@yard/shared/contract";
import { detectPersonal, InsightSqlError, namesTable, outputsFrom, tablesNamed, validateSelectSql } from "@yard/monitors";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { canvasBoard, canvasSheet, insightBoard, insightCard, insightSnapshot, insightSource, workspace } from "../../db/schema/index.ts";
import type { StoredInsightTable } from "../../db/schema/monitors.ts";
import type { AppDeps } from "../../deps.ts";
import type { PromptStat } from "../chat/prompt.ts";
import { askOnce, firstJsonObject, OneShotError } from "../one-shot.ts";
import { ensureBoards } from "../sheets.ts";
import { callMonitor, monitorRunner } from "./runner-call.ts";
import { customerSecretForRunner, deleteCustomerSecret, putCustomerSecret, requireOpener, type SealedForRunner, type SecretInput, secretNotSealed } from "../vault.ts";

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

// ---- field access ----------------------------------------------------------------------------------------------
//
// Who gets a column's values: `ai` ("AI can read") or `people` ("Only people"). The choice is kept per column of a
// source's tables, and a stat can have its own per result column. `forAgent` is the one place a stat's result is made
// ready for a model: the prompt, the chat context and the box operations all take it from there.

/** A source's table as it may be stored: rows from before field access have `visible` only. */
type StoredTable = StoredInsightTable;

/**
 * A source's tables as the app reads them. A column without a stored choice is `people` when it was hidden before
 * (`visible: false`) or its name looks personal, else `ai`. `visible` follows `access`.
 */
export function normalizeTables(tables: readonly StoredTable[] | null | undefined): InsightTable[] {
	return (tables ?? []).map((t) => ({
		schema: t.schema,
		name: t.name,
		visible: t.visible !== false,
		columns: t.columns.map((c) => {
			const detected = detectPersonal(c.name, c.type);
			const access: InsightAccess = c.access ?? (c.visible === false || detected ? "people" : "ai");
			return { name: c.name, type: c.type, nullable: c.nullable, visible: access === "ai", access, detected };
		}),
	}));
}

/** What a column's values look like, for a result column no source column names. */
function typeOfValues(result: InsightResult, column: string): string {
	for (const row of result.rows.slice(0, 20)) {
		const value = row[column];
		if (value === null || value === undefined) continue;
		if (typeof value === "number" || typeof value === "bigint") return "number";
		if (typeof value === "boolean") return "boolean";
		if (typeof value === "object") return "json";
		return /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/.test(String(value)) ? "date" : "text";
	}
	return "";
}

/**
 * The columns of a stat's result, each with who gets its values. In this order: the stat's own choice; `people` for a
 * column the query makes from an "Only people" column under another name, or any column of a query that names a table
 * turned off (`derived`); the choice of the source column of that name (of any table: one `people` is enough); `people`
 * when the name looks personal; else `ai`.
 */
export function resultColumns(card: { sql: string; columnAccess?: Record<string, InsightAccess> | null }, result: InsightResult | null, tables: InsightTable[]): InsightResultColumn[] {
	if (!result) return [];
	const shown = tables.filter((t) => t.visible);
	const off = tables.filter((t) => !t.visible);
	const guarded = shown.flatMap((t) => t.columns.filter((c) => c.access === "people").map((c) => c.name));
	// A stat without its query (a card from before approval, or one whose query was cleared) cannot be read for this: every column is held back.
	const made = card.sql.trim() ? outputsFrom(card.sql, guarded) : guarded.length ? "all" : new Set<string>();
	const fromOff = card.sql.trim() ? namesTable(card.sql, off) : off.length > 0;
	return result.columns.map((name) => {
		const lower = name.toLowerCase();
		const same = shown.flatMap((t) => t.columns.filter((c) => c.name.toLowerCase() === lower));
		const sameOff = off.flatMap((t) => t.columns.filter((c) => c.name.toLowerCase() === lower));
		const type = same[0]?.type ?? sameOff[0]?.type ?? typeOfValues(result, name);
		const detected = detectPersonal(name, same[0]?.type ?? sameOff[0]?.type ?? "");
		const own = card.columnAccess?.[name] ?? null;
		const source: InsightAccess | null = same.length ? (same.some((c) => c.access === "people") ? "people" : "ai") : sameOff.length ? "people" : null;
		const derived = source !== "people" && (fromOff || made === "all" || made.has(lower));
		return { name, type, access: own ?? (derived ? "people" : (source ?? (detected ? "people" : "ai"))), detected, own: own !== null, derived };
	});
}

/**
 * A database error as an agent may read it. PostgreSQL quotes the value a query failed on (`invalid input syntax for
 * type integer: "dana@example.com"`, `Key (email)=(dana@example.com)`), and that value can be one of an "Only people"
 * column. What follows a colon in quotes, and what stands in `=(…)`, is taken out; names of columns and tables
 * (`column "emial" does not exist`) stay, since they are what the agent fixes the query with. A match on the
 * message's shape, not a proof: it is the one text about a result that is not built from `columns`.
 */
export function errorForAgent(error: string | null): string | null {
	if (!error) return error;
	return error.replace(/:\s*"(?:[^"\\]|\\.)*"/g, ': "(value left out)"').replace(/=\((?:[^()]|\([^()]*\))*\)/g, "=(value left out)");
}

/** A stat as an agent may receive it: the card, with the values of "Only people" columns taken out, and their names. */
export type AgentStat = InsightCard & { withheld: string[] };

/**
 * THE one way a stat's result leaves for a model. The values of every column that is not `ai` are left out of every
 * row; the column's name and type stay (`columns`), so the model knows it exists. Only columns listed as `ai` pass: a
 * key of a row that no column describes is dropped too. A number's earlier values (`trend`) go with its column.
 */
export function forAgent(card: InsightCard): AgentStat {
	const readable = new Set(card.columns.filter((c) => c.access === "ai").map((c) => c.name));
	const result = card.latest?.result ?? null;
	const rows = result ? result.rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => readable.has(key)))) : [];
	const valueColumn = card.mapping.value ?? result?.columns[0];
	return {
		...card,
		error: errorForAgent(card.error),
		latest: card.latest ? { ...card.latest, error: errorForAgent(card.latest.error), result: result ? { ...result, rows } : null } : null,
		trend: valueColumn && readable.has(valueColumn) ? card.trend : [],
		withheld: card.columns.filter((c) => c.access !== "ai").map((c) => c.name),
	};
}

/** Rows of a stat's result written into a prompt at most, and characters. */
const AGENT_ROWS = 40;
const AGENT_CHARS = 6000;

/** A stat's last result as prompt text, from `forAgent` only: its columns (the withheld ones named), then one JSON object per row. */
export function resultText(stat: AgentStat): string {
	const result = stat.latest?.result;
	if (!result) return stat.latest?.error ? `The last run failed: ${stat.latest.error}` : "It has not run yet.";
	const readable = stat.columns.filter((c) => c.access === "ai");
	const lines = [`Columns: ${readable.map((c) => (c.type ? `${c.name} (${c.type})` : c.name)).join(", ") || "none you may read"}.`];
	if (stat.withheld.length) lines.push(`Not shown to you, set to "Only people": ${stat.columns.filter((c) => c.access !== "ai").map((c) => (c.type ? `${c.name} (${c.type})` : c.name)).join(", ")}. Their values are left out below; do not ask for them or guess them.`);
	const shown = result.rows.slice(0, AGENT_ROWS);
	let text = "";
	let written = 0;
	for (const row of shown) {
		const line = JSON.stringify(row);
		if (text.length + line.length > AGENT_CHARS) break;
		text += `${line}\n`;
		written++;
	}
	lines.push(`${result.rows.length} ${result.rows.length === 1 ? "row" : "rows"}${result.truncated ? " (more were not kept)" : ""}${written < result.rows.length ? `, the first ${written} here` : ""}, ran ${stat.latest!.takenAt}:`);
	if (text) lines.push(text.trimEnd());
	return lines.join("\n");
}

/** The model's view of the data: the tables that are on, with every column; an "Only people" column is marked. */
export function schemaBlock(tables: readonly StoredTable[]): string {
	return normalizeTables(tables)
		.filter((t) => t.visible)
		.map((t) => {
			const cols = t.columns.map((c) => `  <column name="${c.name}" type="${c.type}" nullable="${c.nullable}"${c.access === "people" ? ' values="only-people"' : ""}/>`);
			return `<table name="${t.schema}.${t.name}">\n${cols.join("\n")}\n</table>`;
		})
		.join("\n");
}

/** Names what the model may not touch (tables turned off), and what it may select but never read ("Only people" columns). */
export function restrictedBlock(tables: readonly StoredTable[]): string {
	const all = normalizeTables(tables);
	const lines = all.filter((t) => !t.visible).map((t) => `  <restricted_table>${t.schema}.${t.name}</restricted_table>`);
	const parts: string[] = [];
	if (lines.length) parts.push(`<restricted_data>\n  <notice>These tables are hidden. Never query, join, reference or mention them. If the question needs them, answer with {"error": "…"}.</notice>\n${lines.join("\n")}\n</restricted_data>`);
	if (all.some((t) => t.visible && t.columns.some((c) => c.access === "people")))
		parts.push('<only_people_columns>\nColumns marked values="only-people" hold personal or secret values. A query may select such a column so the people who read the stat see it: select it as it is, under its own name. Its values are never shown to you. Do not compute other columns from it (no lower(), no concatenation, no CASE over it) and do not rename it: a column made from one is held back as well.\n</only_people_columns>');
	return parts.join("\n");
}

/** The whole prompt. Its first line tells tooling (and the scripted agent) what kind of call this is. */
export function buildInsightPrompt(input: { question: string; tables: readonly StoredTable[]; previous?: Pick<CardRow, "question" | "title" | "sql" | "viz"> | null }): string {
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
		'- bar: a measure per category or time bucket; mapping {"x": "<column>", "y": ["<column>"]}. Add "horizontal": true for steps one after another (a funnel) or long names: one row per bar, in the order of the query.',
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
		return { id: row.id, workspaceId: row.workspaceId, name: row.name, display: row.display, sslMode: row.sslMode, allowSelfSigned: row.allowSelfSigned, tables: normalizeTables(row.tableStructure), introspectedAt: row.introspectedAt?.toISOString() ?? null, stats, createdAt: row.createdAt.toISOString() };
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

	/**
	 * Where a new or changed connection URL points, and how it is stored: sealed in the browser with its `target`
	 * (decision 22), or, from a client older than the vault, as a URL the API seals under the master key.
	 */
	private connectionInput(body: { url?: string; sealedUrl?: SecretInput["sealed"]; target?: InsightTarget }): { display: string; secret: SecretInput } | null {
		if (body.sealedUrl) {
			if (!body.target) throw new RequestError(400, "invalid_source", "A sealed URL comes with the host, port and database it points at.");
			return { display: insightDisplay(body.target), secret: { sealed: body.sealedUrl } };
		}
		if (!body.url) return null;
		if (this.deps.env.CUSTOMER_SECRETS_SEALED) throw secretNotSealed();
		return { display: displayOf(body.url), secret: { value: body.url } };
	}

	async createSource(ws: { id: string; orgId: string }, body: { name: string; url?: string; sealedUrl?: SecretInput["sealed"]; target?: InsightTarget; sslMode: SourceRow["sslMode"]; allowSelfSigned: boolean }, userId: string): Promise<SourceRow> {
		const connection = this.connectionInput(body);
		if (!connection) throw new RequestError(400, "invalid_source", "Give the database's connection URL.");
		if (connection.secret.sealed) await this.deps.vaults.requireVault(ws.orgId);
		const [row] = await this.deps.db.insert(insightSource).values({ id: newId("isrc"), orgId: ws.orgId, workspaceId: ws.id, name: body.name, display: connection.display, sslMode: body.sslMode, allowSelfSigned: body.allowSelfSigned, createdBy: userId }).returning();
		await putCustomerSecret(this.deps, "org", ws.orgId, sourceSecretName(row!.id), ws.orgId, connection.secret);
		this.changed(row!.workspaceId, "insight-source", row!.id);
		return row!;
	}

	async updateSource(row: SourceRow, body: { name?: string; url?: string; sealedUrl?: SecretInput["sealed"]; target?: InsightTarget; sslMode?: SourceRow["sslMode"]; allowSelfSigned?: boolean; tables?: { schema: string; name: string; visible?: boolean; columns?: { name: string; access?: InsightAccess; visible?: boolean }[] }[] }): Promise<SourceRow> {
		const connection = this.connectionInput(body);
		if (connection) await putCustomerSecret(this.deps, "org", row.orgId, sourceSecretName(row.id), row.orgId, connection.secret);
		// Field access is taken from what was sent, for tables and columns the source really has. `access` decides; a
		// column sent with only its `visible` changed (the flag from before field access) is `people` for false.
		const stored = normalizeTables(row.tableStructure);
		const tables = body.tables
			? stored.map((t) => {
					const sent = body.tables!.find((s) => s.schema === t.schema && s.name === t.name);
					if (!sent) return t;
					const columns = t.columns.map((c) => {
						const sc = sent.columns?.find((x) => x.name === c.name);
						if (!sc) return c;
						const access: InsightAccess = sc.access !== undefined && sc.access !== c.access ? sc.access : sc.visible !== undefined && sc.visible !== c.visible ? (sc.visible ? "ai" : "people") : c.access;
						return { ...c, access, visible: access === "ai" };
					});
					return { ...t, visible: sent.visible ?? t.visible, columns };
				})
			: stored;
		const [updated] = await this.deps.db
			.update(insightSource)
			.set({ name: body.name ?? row.name, display: connection ? connection.display : row.display, sslMode: body.sslMode ?? row.sslMode, allowSelfSigned: body.allowSelfSigned ?? row.allowSelfSigned, tableStructure: tables })
			.where(eq(insightSource.id, row.id))
			.returning();
		this.changed(row.workspaceId, "insight-source", row.id);
		return updated!;
	}

	async removeSource(row: SourceRow): Promise<void> {
		await this.deps.db.delete(insightSource).where(eq(insightSource.id, row.id));
		await deleteCustomerSecret(this.deps, "org", row.orgId, sourceSecretName(row.id));
		this.changed(row.workspaceId, "insight-source", row.id);
	}

	/**
	 * How the connection URL goes to the runner: sealed, with the target it must point at (only a runner holding the
	 * org vault opens it), or, stored before the vault and not migrated yet, as the URL.
	 */
	private async connection(row: SourceRow, runnerId: string): Promise<{ url: string } | { sealedUrl: SealedForRunner; display?: InsightTarget }> {
		const found = await customerSecretForRunner(this.deps, "org", row.orgId, sourceSecretName(row.id));
		if (!found) throw new RequestError(409, "source_unreadable", "This source's connection string cannot be read: enter it again.");
		if (found.plain !== undefined) return { url: found.plain };
		await requireOpener(this.deps, row.orgId, runnerId);
		return { sealedUrl: found.sealed, display: parseInsightDisplay(row.display) ?? undefined };
	}

	/**
	 * Lists the source's tables and columns from inside the box. Earlier choices are kept. A new column whose name looks
	 * personal (`detectPersonal`) starts as "Only people"; any other starts as "AI can read".
	 */
	async introspect(row: SourceRow): Promise<SourceRow> {
		const target = await monitorRunner(this.deps, row.workspaceId);
		const out = await callMonitor(this.deps, target.runnerId, "insight.query", { workspaceId: row.workspaceId, mode: "introspect", ...(await this.connection(row, target.runnerId)), sslMode: row.sslMode, allowSelfSigned: row.allowSelfSigned, allowPrivate: target.allowPrivate, maxRows: MAX_ROWS, timeoutMs: QUERY_TIMEOUT_MS }, QUERY_TIMEOUT_MS + 20_000).catch(rethrowQuery);
		const before = new Map(normalizeTables(row.tableStructure).map((t) => [`${t.schema}.${t.name}`, t]));
		const tables = (out.tables ?? []).map((t) => {
			const old = before.get(`${t.schema}.${t.name}`);
			// A column kept from before keeps its choice; `normalizeTables` gives a new one its start.
			return normalizeTables([{ schema: t.schema, name: t.name, visible: old?.visible ?? true, columns: t.columns.map((c) => ({ name: c.name, type: c.type, nullable: c.nullable, access: old?.columns.find((oc) => oc.name === c.name)?.access })) }])[0]!;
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
		const out = await callMonitor(this.deps, target.runnerId, "insight.query", { workspaceId: source.workspaceId, mode: "query", ...(await this.connection(source, target.runnerId)), sslMode: source.sslMode, allowSelfSigned: source.allowSelfSigned, allowPrivate: target.allowPrivate, sql: text, maxRows: MAX_ROWS, timeoutMs: QUERY_TIMEOUT_MS }, QUERY_TIMEOUT_MS + 20_000).catch(rethrowQuery);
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
		const sourceIds = [...new Set([...boards.values()].map((b) => b.sourceId))];
		const sources = new Map((sourceIds.length ? await this.deps.db.select({ id: insightSource.id, name: insightSource.name, tableStructure: insightSource.tableStructure }).from(insightSource).where(inArray(insightSource.id, sourceIds)) : []).map((s) => [s.id, { name: s.name, tables: normalizeTables(s.tableStructure) }]));
		return cards.map((card) => {
			const mine = snaps.filter((s) => s.cardId === card.id);
			const latest = mine[0] ?? null;
			const board = boards.get(card.boardId);
			const source = board ? sources.get(board.sourceId) : undefined;
			// The last result that has rows decides the columns: a run that failed has none of its own.
			const columns = resultColumns(card, latest?.result ?? null, source?.tables ?? []);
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
				columns,
				sourceName: source?.name ?? "",
				tables: card.sql.trim() ? (tablesNamed(card.sql, source?.tables ?? []) ?? []).map((t) => (t.schema === "public" ? t.name : `${t.schema}.${t.name}`)) : [],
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
			answer = await askOnce(this.deps, { runnerId: target.runnerId, workspaceId: board.workspaceId, userId, prompt: buildInsightPrompt({ question, tables: normalizeTables(source.tableStructure) }) });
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
		// The error goes into a chat an agent reads: without the value the database quoted in it.
		const error = errorForAgent(card.error ?? last?.error ?? null);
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
		// What the block shows, as an agent may have it: only through `forAgent`.
		const stat = forAgent((await this.cardDtos([card]))[0]!);
		const approved = stat.status === "approved" && !!stat.sql;
		return {
			source: `${source.name} (${source.display})`,
			schema: schemaBlock(source.tableStructure),
			restricted: restrictedBlock(source.tableStructure),
			approved: approved ? { question: stat.question, title: stat.title, sql: stat.sql, viz: stat.viz } : null,
			error: stat.status === "approved" ? stat.error : null,
			result: approved && stat.latest?.result ? resultText(stat) : null,
		};
	}

	/** A stat's own choice per result column (`null` takes one away): applies to this stat at once, wherever it is shown. */
	async setColumnAccess(card: CardRow, board: BoardRow, columns: Record<string, InsightAccess | null>): Promise<InsightCard> {
		const next = { ...(card.columnAccess ?? {}) };
		for (const [name, access] of Object.entries(columns)) {
			if (access === null) delete next[name];
			else next[name] = access;
		}
		const [updated] = await this.deps.db.update(insightCard).set({ columnAccess: next }).where(eq(insightCard.id, card.id)).returning();
		this.changed(board.workspaceId, "insight-card", card.id);
		return (await this.cardDtos([updated!]))[0]!;
	}

	/**
	 * The stats of the Insights page: the ones on the tabs of the board named "Stats" when the workspace has one
	 * (`scope: "stats-board"`), else the stats of every board (`all`).
	 */
	async placeStats(workspaceId: string): Promise<{ stats: InsightCard[]; scope: "stats-board" | "all" }> {
		const tabs = await this.statsTabs(workspaceId);
		const all = await this.stats(workspaceId);
		if (!tabs) return { stats: all, scope: "all" };
		return { stats: all.filter((card) => (card.sheetId === null ? tabs.first : tabs.sheetIds.includes(card.sheetId))), scope: "stats-board" };
	}

	/** The tabs of the board named "Stats", in their order (`first`: the workspace's first tab is one of them); null when no board has that name. */
	async statsTabs(workspaceId: string): Promise<{ sheetIds: string[]; first: boolean } | null> {
		const boards = await this.deps.db.select().from(canvasBoard).where(and(eq(canvasBoard.workspaceId, workspaceId), eq(canvasBoard.name, STATS_BOARD_NAME))).orderBy(asc(canvasBoard.position), asc(canvasBoard.createdAt));
		if (!boards.length) return null;
		const sheets = await this.deps.db.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, workspaceId), inArray(canvasSheet.boardId, boards.map((b) => b.id)))).orderBy(asc(canvasSheet.position), asc(canvasSheet.createdAt));
		return { sheetIds: sheets.map((sheet) => sheet.id), first: boards.some((b) => b.first) };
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

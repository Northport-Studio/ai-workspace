import { RequestError } from "@yard/shared";
import { type InsightAccess, type InsightCard, InsightQuery, type InsightResult, type InsightResultColumn, type InsightTable } from "@yard/shared/contract";
import { detectPersonal, namesTable, outputsFrom } from "@yard/monitors";
import type { insightCard } from "../../db/schema/index.ts";
import type { StoredInsightTable } from "../../db/schema/monitors.ts";
import { firstJsonObject } from "../one-shot.ts";

/** What a model sees of insights: field access on a stat's result, and the prompt and reply of an insight question. */

type CardRow = typeof insightCard.$inferSelect;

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

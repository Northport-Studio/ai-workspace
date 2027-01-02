import { chatTitle } from "@yard/shared/chat";
import type { Run, RunAbout, RunKind, RunKpis, RunList, RunQuery, RunTotals } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { agentAccount, chat, chatMessage, item, object, project } from "../../db/schema/index.ts";
import { run } from "../../db/schema/runs.ts";
import type { RunRow } from "./ingest.ts";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** The chat an agent's run is a turn of (`<chat>:<turn>`). */
export const chatOfRun = (r: Pick<RunRow, "sourceTable" | "sourceId">): string | null => (r.sourceTable === "chat_turn" ? (r.sourceId.split(":")[0] ?? null) : null);

/** What a run's row was called before its chat had a name to give it. */
export const UNNAMED_TURN = "Agent turn";

/**
 * What chats are called, by id: the title a chat was given, else its first message in short. A tab's chat is only
 * called by its own title: its messages are for the people who can open that tab.
 */
export async function chatNames(db: Db, ids: string[]): Promise<Map<string, string>> {
	if (!ids.length) return new Map();
	const chats = await db.select({ id: chat.id, title: chat.blockTitle, sheetId: chat.sheetId }).from(chat).where(inArray(chat.id, ids));
	const names = new Map(chats.flatMap((c): [string, string][] => (c.title ? [[c.id, (!c.sheetId && c.title) || chatTitle(c.title) || c.title]] : [])));
	const untitled = chats.filter((c) => !c.title && !c.sheetId).map((c) => c.id);
	if (!untitled.length) return names;
	const first = await db
		.selectDistinctOn([chatMessage.chatId], { chatId: chatMessage.chatId, text: chatMessage.text })
		.from(chatMessage)
		.where(and(inArray(chatMessage.chatId, untitled), eq(chatMessage.role, "user")))
		.orderBy(chatMessage.chatId, chatMessage.seq);
	for (const m of first) {
		const name = chatTitle(m.text);
		if (name) names.set(m.chatId, name);
	}
	return names;
}

/** Runs as the API sends them, each with what it is attached to: read for the whole list at once. */
export async function runDtos(db: Db, rows: RunRow[]): Promise<Run[]> {
	const itemIds = [...new Set(rows.flatMap((r) => (r.itemId ? [r.itemId] : [])))];
	const chatIds = [...new Set(rows.flatMap((r) => (r.itemId ? [] : (chatOfRun(r) ?? []))))];
	const accountIds = [...new Set(rows.flatMap((r) => (r.agentAccountId ? [r.agentAccountId] : [])))];
	// An item's run is called by the item, which is read anyway.
	const unnamed = [...new Set(rows.flatMap((r) => ((r.title && r.title !== UNNAMED_TURN) || r.itemId ? [] : (chatOfRun(r) ?? []))))];
	const [names, accounts, items, docs] = await Promise.all([
		chatNames(db, unnamed),
		accountIds.length ? db.select({ id: agentAccount.id, provider: agentAccount.provider }).from(agentAccount).where(inArray(agentAccount.id, accountIds)) : [],
		itemIds.length ? db.select({ id: item.id, number: item.number, title: item.title, key: project.key }).from(item).innerJoin(project, eq(project.id, item.projectId)).where(inArray(item.id, itemIds)) : [],
		// The doc a chat was started from, by the name the registry has for it in the chat's own project.
		chatIds.length
			? db
					.select({ chatId: chat.id, id: object.refId, title: object.title })
					.from(chat)
					.innerJoin(object, and(eq(object.kind, "doc"), eq(object.refId, chat.docId), eq(object.projectId, chat.workspaceId)))
					.where(inArray(chat.id, chatIds))
			: [],
	]);
	const itemOf = new Map(items.map((i): [string, RunAbout] => [i.id, { kind: "item", id: i.id, key: itemKey(i.key, i.number), title: i.title }]));
	const docOf = new Map(docs.map((d): [string, RunAbout] => [d.chatId, { kind: "doc", id: d.id, key: null, title: d.title || "Untitled" }]));
	const providerOf = new Map(accounts.map((a): [string, string] => [a.id, a.provider]));
	return rows.map((r) => {
		const chatId = chatOfRun(r) ?? "";
		const about = (r.itemId ? itemOf.get(r.itemId) : docOf.get(chatId)) ?? null;
		const title = r.title && r.title !== UNNAMED_TURN ? r.title : (names.get(chatId) ?? about?.title ?? r.title);
		return runDto({ ...r, title }, about, (r.agentAccountId && providerOf.get(r.agentAccountId)) || null);
	});
}

function runDto(r: RunRow, about: RunAbout | null, agentProvider: string | null): Run {
	return {
		id: r.id,
		number: r.number,
		kind: r.kind,
		sourceTable: r.sourceTable,
		sourceId: r.sourceId,
		projectId: r.projectId,
		itemId: r.itemId,
		chatId: chatOfRun(r),
		about,
		title: r.title,
		status: r.status,
		agentAccountId: r.agentAccountId,
		agentProvider,
		startedBy: r.startedBy,
		machineId: r.machineId,
		location: r.location,
		queuedAt: iso(r.queuedAt),
		startedAt: iso(r.startedAt),
		endedAt: iso(r.endedAt),
		durationMs: r.durationMs,
		testsPassed: r.testsPassed,
		testsFailed: r.testsFailed,
		costCents: r.costCents,
		tokensIn: r.tokensIn,
		tokensOut: r.tokensOut,
		diagnosis: r.diagnosis ? { cause: r.diagnosis.cause, text: r.diagnosis.text, fixes: r.diagnosis.fixes } : null,
	};
}

/** When a run counts for a period: when it started, or was queued, or was written. */
const at = sql`coalesce(${run.startedAt}, ${run.queuedAt}, ${run.createdAt})`;

function filters(scope: { orgId: string; projectIds: string[] }, q: Omit<RunQuery, "limit" | "before">): SQL[] {
	return [
		eq(run.orgId, scope.orgId),
		inArray(run.projectId, scope.projectIds.length ? scope.projectIds : ["-"]),
		...(q.project ? [eq(run.projectId, q.project)] : []),
		...(q.kind ? [eq(run.kind, q.kind)] : []),
		...(q.status ? [eq(run.status, q.status)] : []),
		...(q.item ? [eq(run.itemId, q.item)] : []),
		...(q.machine ? [q.machine === "web" ? eq(run.location, "web") : eq(run.machineId, q.machine)] : []),
		// `at` is an expression, not a column, so drizzle does not encode the value: postgres-js refuses a `Date` there.
		...(q.since ? [gte(at, sql`${new Date(q.since).toISOString()}::timestamptz`)] : []),
		...(q.until ? [lt(at, sql`${new Date(q.until).toISOString()}::timestamptz`)] : []),
	];
}

/** Newest first, in the projects given (the ones the caller can open). `q.item` is an item id. */
export async function listRuns(db: Db, scope: { orgId: string; projectIds: string[] }, q: RunQuery): Promise<RunList> {
	const limit = q.limit ?? 100;
	const rows = await db
		.select()
		.from(run)
		.where(and(...filters(scope, q), ...(q.before !== undefined ? [lt(run.number, q.before)] : [])))
		.orderBy(desc(run.number))
		.limit(limit + 1);
	const page = rows.slice(0, limit);
	return { runs: await runDtos(db, page), nextBefore: rows.length > limit ? (page.at(-1)?.number ?? null) : null };
}

export function totalsOf(rows: Pick<RunRow, "status" | "durationMs" | "costCents">[]): RunTotals {
	const ended = rows.filter((r) => r.status === "succeeded" || r.status === "failed" || r.status === "warning");
	const succeeded = rows.filter((r) => r.status === "succeeded").length;
	const failed = rows.filter((r) => r.status === "failed").length;
	const durations = rows
		.map((r) => r.durationMs)
		.filter((d): d is number => d !== null)
		.sort((a, b) => a - b);
	const mid = durations.length >> 1;
	const median = durations.length === 0 ? null : durations.length % 2 ? durations[mid]! : (durations[mid - 1]! + durations[mid]!) / 2;
	return { total: rows.length, succeeded, failed, successRate: ended.length ? succeeded / ended.length : null, medianDurationMs: median, costCents: rows.reduce((s, r) => s + (r.costCents ?? 0), 0) };
}

const DAY = 86_400_000;

/** KPIs of `[since, until)` (default the last 7 days) against the period of the same length before it, with a daily series; for every run asked for and for each kind. */
export async function runKpis(db: Db, scope: { orgId: string; projectIds: string[] }, q: Omit<RunQuery, "limit" | "before">, now = new Date()): Promise<RunKpis> {
	const until = q.until ? new Date(q.until) : now;
	const since = q.since ? new Date(q.since) : new Date(until.getTime() - 7 * DAY);
	const span = Math.max(DAY / 24, until.getTime() - since.getTime());
	const prevSince = new Date(since.getTime() - span);
	const cols = { kind: run.kind, status: run.status, durationMs: run.durationMs, costCents: run.costCents, at: sql<Date>`${at}`.mapWith((v: string | Date) => new Date(v)) };
	const rows = await db
		.select(cols)
		.from(run)
		.where(and(...filters(scope, { ...q, since: prevSince.toISOString(), until: until.toISOString() })));
	const part = (of: typeof rows) => {
		const current = of.filter((r) => r.at >= since);
		const days = new Map<string, { runs: number; failed: number }>();
		for (let t = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()); t < until.getTime(); t += DAY) days.set(new Date(t).toISOString().slice(0, 10), { runs: 0, failed: 0 });
		for (const r of current) {
			const d = days.get(r.at.toISOString().slice(0, 10));
			if (!d) continue;
			d.runs++;
			if (r.status === "failed") d.failed++;
		}
		return { current: totalsOf(current), previous: totalsOf(of.filter((r) => r.at < since)), series: [...days].map(([day, v]) => ({ day, ...v })) };
	};
	const byKind = new Map<RunKind, typeof rows>();
	for (const r of rows) {
		const of = byKind.get(r.kind);
		if (of) of.push(r);
		else byKind.set(r.kind, [r]);
	}
	return { since: since.toISOString(), until: until.toISOString(), ...part(rows), kinds: [...byKind].map(([kind, of]) => ({ kind, ...part(of) })) };
}

const CSV_COLUMNS = ["number", "kind", "status", "title", "projectId", "itemId", "startedAt", "endedAt", "durationMs", "testsPassed", "testsFailed", "costCents", "tokensIn", "tokensOut"] as const;

const cell = (v: unknown): string => {
	const s = v === null || v === undefined ? "" : String(v);
	// A cell a spreadsheet would read as a formula is quoted with a leading apostrophe.
	const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
	return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function runsCsv(runs: Run[]): string {
	return [CSV_COLUMNS.join(","), ...runs.map((r) => CSV_COLUMNS.map((k) => cell(r[k])).join(","))].join("\n") + "\n";
}


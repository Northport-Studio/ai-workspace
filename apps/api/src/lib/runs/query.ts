import type { Run, RunKpis, RunList, RunQuery, RunTotals } from "@yard/shared/contract";
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { run } from "../../db/schema/runs.ts";

import type { RunRow } from "./ingest.ts";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function runDto(r: RunRow): Run {
	return {
		id: r.id,
		number: r.number,
		kind: r.kind,
		sourceTable: r.sourceTable,
		sourceId: r.sourceId,
		projectId: r.projectId,
		itemId: r.itemId,
		title: r.title,
		status: r.status,
		agentAccountId: r.agentAccountId,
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
		...(q.since ? [gte(at, new Date(q.since))] : []),
		...(q.until ? [lt(at, new Date(q.until))] : []),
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
	return { runs: page.map(runDto), nextBefore: rows.length > limit ? (page.at(-1)?.number ?? null) : null };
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

/** KPIs of `[since, until)` (default the last 7 days) against the period of the same length before it, and a daily series. */
export async function runKpis(db: Db, scope: { orgId: string; projectIds: string[] }, q: Omit<RunQuery, "limit" | "before">, now = new Date()): Promise<RunKpis> {
	const until = q.until ? new Date(q.until) : now;
	const since = q.since ? new Date(q.since) : new Date(until.getTime() - 7 * DAY);
	const span = Math.max(DAY / 24, until.getTime() - since.getTime());
	const prevSince = new Date(since.getTime() - span);
	const cols = { status: run.status, durationMs: run.durationMs, costCents: run.costCents, at: sql<Date>`${at}`.mapWith((v: string | Date) => new Date(v)) };
	const rows = await db
		.select(cols)
		.from(run)
		.where(and(...filters(scope, { ...q, since: prevSince.toISOString(), until: until.toISOString() })));
	const current = rows.filter((r) => r.at >= since);
	const previous = rows.filter((r) => r.at < since);
	const days = new Map<string, { runs: number; failed: number }>();
	for (let t = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()); t < until.getTime(); t += DAY) days.set(new Date(t).toISOString().slice(0, 10), { runs: 0, failed: 0 });
	for (const r of current) {
		const d = days.get(r.at.toISOString().slice(0, 10));
		if (!d) continue;
		d.runs++;
		if (r.status === "failed") d.failed++;
	}
	return { since: since.toISOString(), until: until.toISOString(), current: totalsOf(current), previous: totalsOf(previous), series: [...days].map(([day, v]) => ({ day, ...v })) };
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


import { and, eq, sql } from "drizzle-orm";
import type { AppDeps } from "../../deps.ts";
import type { Db } from "../../db/client.ts";
import { item } from "../../db/schema/item.ts";
import { project } from "../../db/schema/project.ts";
import { RUN_KINDS, RUN_LOCATIONS, RUN_STATUSES, run } from "../../db/schema/runs.ts";
import { onRunEnded } from "../inbox/conditions.ts";
import { ciResult } from "../inbox/produce.ts";
import { publishOrg } from "../realtime.ts";
import { diagnoseRun } from "./diagnose.ts";

export type RunKind = (typeof RUN_KINDS)[number];
export type RunStatus = (typeof RUN_STATUSES)[number];
export type RunRow = typeof run.$inferSelect;

/** What one source says about one of its runs; only the fields given are written (W40, one writer per source). */
export type RunReport = {
	/** The source row: `chat_turn` + `<chat>:<turn>`, `test_run` + id, `remote_run` + id, `flow_run`, `action_run`, … */
	sourceTable: string;
	sourceId: string;
	kind: RunKind;
	projectId: string | null;
	/** Taken from the project when not given. */
	orgId?: string;
	status: RunStatus;
	itemId?: string | null;
	/** The item is the one of this container when `itemId` is not given. */
	containerId?: string | null;
	title?: string;
	agentAccountId?: string | null;
	startedBy?: string | null;
	machineId?: string | null;
	location?: (typeof RUN_LOCATIONS)[number] | null;
	startedAt?: Date | null;
	endedAt?: Date | null;
	durationMs?: number | null;
	testsPassed?: number | null;
	testsFailed?: number | null;
	costCents?: number | null;
	tokensIn?: number | null;
	tokensOut?: number | null;
	migratedFrom?: string | null;
};

const ENDED: ReadonlySet<RunStatus> = new Set(["succeeded", "failed", "warning", "cancelled", "moved"]);
export const runEnded = (status: RunStatus): boolean => ENDED.has(status);

/**
 * Writes the run index row of one source run, numbering it per org on first sight ("Run #1201"), and tells the org
 * (`run.started` when it starts running, `run.ended` when it ends). Never throws to the caller's turn: a failed index
 * write is logged and the source keeps going.
 */
export async function reportRun(deps: Pick<AppDeps, "db" | "broker"> & Partial<Pick<AppDeps, "mailer" | "links">>, r: RunReport, opts: { quiet?: boolean } = {}): Promise<RunRow | null> {
	try {
		const before = opts.quiet ? null : (await deps.db.select({ status: run.status }).from(run).where(and(eq(run.sourceTable, r.sourceTable), eq(run.sourceId, r.sourceId))))[0]?.status;
		const row = await upsertRun(deps.db, r);
		if (row && !opts.quiet && row.status !== before) {
			const payload = { orgId: row.orgId, runId: row.id, projectId: row.projectId, kind: row.kind, status: row.status };
			if (row.status === "running") publishOrg(deps.broker, row.orgId, "run.started", payload);
			else if (runEnded(row.status)) {
				// Why it failed, by rule (W42): kept on the row before the org hears of the end.
				if (row.status === "failed") {
					const diagnosis = await diagnoseRun(deps, row);
					if (diagnosis) row.diagnosis = diagnosis;
				}
				publishOrg(deps.broker, row.orgId, "run.ended", payload);
				// "Until tests pass" snoozes and "send when green" replies (W29).
				await onRunEnded(deps, row).catch((err) => console.error(JSON.stringify({ tag: "run_conditions_failed", runId: row.id, error: String(err) })));
				// Tests and checks go to the Inbox of whoever started them: a failure opens a thread, a pass settles it (W28).
				if ((row.kind === "test" || row.kind === "check") && row.startedBy && (row.status === "failed" || row.status === "succeeded"))
					await ciResult(deps, [row.startedBy], { projectId: row.projectId, title: `${row.title || "Tests"} failed`, body: row.testsFailed ? `${row.testsFailed} failing` : "The run failed.", href: `/runs/${row.id}`, subjectKey: `ci:${row.kind}:${row.itemId ?? row.projectId}:${row.title}`, aboutItemId: row.itemId, passed: row.status === "succeeded" });
			}
		}
		return row;
	} catch (err) {
		console.error(JSON.stringify({ tag: "run_index_failed", source: r.sourceTable, sourceId: r.sourceId, error: String(err) }));
		return null;
	}
}

export async function upsertRun(db: Db, r: RunReport): Promise<RunRow | null> {
	const orgId = r.orgId ?? (r.projectId ? (await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, r.projectId)))[0]?.orgId : undefined);
	if (!orgId) return null;
	const itemId =
		r.itemId === undefined
			? r.containerId
				? ((await db.select({ id: item.id }).from(item).where(eq(item.containerId, r.containerId)).limit(1))[0]?.id ?? null)
				: undefined
			: r.itemId && (await db.select({ id: item.id }).from(item).where(eq(item.id, r.itemId)))[0]
				? r.itemId
				: null;
	const fields = {
		status: r.status,
		...(r.title !== undefined ? { title: r.title.slice(0, 300) } : {}),
		...(itemId !== undefined ? { itemId } : {}),
		...pick(r, ["agentAccountId", "startedBy", "machineId", "location", "testsPassed", "testsFailed", "costCents", "tokensIn", "tokensOut"]),
		...(r.status === "running" ? { startedAt: r.startedAt ?? new Date() } : r.startedAt !== undefined ? { startedAt: r.startedAt } : {}),
		...(runEnded(r.status) ? { endedAt: r.endedAt ?? new Date() } : r.endedAt !== undefined ? { endedAt: r.endedAt } : {}),
		...(r.durationMs !== undefined ? { durationMs: r.durationMs } : {}),
		updatedAt: new Date(),
	};
	if (fields.endedAt && fields.startedAt && fields.durationMs === undefined) Object.assign(fields, { durationMs: Math.max(0, fields.endedAt.getTime() - fields.startedAt.getTime()) });

	const [had] = await db.select().from(run).where(and(eq(run.sourceTable, r.sourceTable), eq(run.sourceId, r.sourceId)));
	if (had) {
		// An ended run is not reopened by a late "running" report.
		if (runEnded(had.status) && !runEnded(r.status)) return had;
		const durationMs = fields.durationMs === undefined && fields.endedAt && had.startedAt ? Math.max(0, fields.endedAt.getTime() - had.startedAt.getTime()) : fields.durationMs;
		const [up] = await db.update(run).set({ ...fields, ...(durationMs !== undefined ? { durationMs } : {}) }).where(eq(run.id, had.id)).returning();
		return up ?? had;
	}
	// The per-org number: the next one; two first reports at once race on `run_org_number`, the loser takes the next.
	for (let attempt = 0; attempt < 5; attempt++) {
		const [{ next }] = (await db.select({ next: sql<number>`coalesce(max(${run.number}), 0) + 1` }).from(run).where(eq(run.orgId, orgId))) as [{ next: number }];
		const inserted = await db
			.insert(run)
			.values({ orgId, projectId: r.projectId, number: Number(next), kind: r.kind, sourceTable: r.sourceTable, sourceId: r.sourceId, queuedAt: r.status === "queued" ? new Date() : null, migratedFrom: r.migratedFrom ?? null, ...fields })
			.onConflictDoNothing()
			.returning();
		if (inserted[0]) return inserted[0];
		const [same] = await db.select().from(run).where(and(eq(run.sourceTable, r.sourceTable), eq(run.sourceId, r.sourceId)));
		if (same) return upsertRun(db, r);
	}
	return null;
}

function pick<K extends keyof RunReport>(r: RunReport, keys: K[]): Partial<Pick<RunReport, K>> {
	const out: Partial<Pick<RunReport, K>> = {};
	for (const k of keys) if (r[k] !== undefined) out[k] = r[k];
	return out;
}

/** Maps a source's own end words onto the index's. */
export function statusOf(word: string): RunStatus {
	switch (word) {
		case "ok":
		case "passed":
		case "success":
		case "succeeded":
		case "done":
			return "succeeded";
		case "error":
		case "failed":
		case "failure":
			return "failed";
		case "cancelled":
		case "canceled":
		case "stopped":
			return "cancelled";
		case "warning":
		case "flaky":
			return "warning";
		case "running":
		case "started":
			return "running";
		default:
			return "queued";
	}
}

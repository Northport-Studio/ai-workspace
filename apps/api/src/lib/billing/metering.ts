/**
 * Remote-run minutes (plan O, O26). A run is counted once: its id goes into `run_minute_charge` first, and only the
 * call that inserted it adds to the month's `run_minute_usage`. A run reported ended twice (a retry, a watchdog and
 * the runner both) is still one charge. Minutes round up; a run under a minute counts as one.
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { machine, project, runMinuteCharge, runMinuteUsage } from "../../db/schema/index.ts";

export const periodOf = (at: Date): string => at.toISOString().slice(0, 7);

export const minutesOf = (startedAt: Date, endedAt: Date): number => Math.max(1, Math.ceil((endedAt.getTime() - startedAt.getTime()) / 60_000));

/** Counts a run. Returns false when it was counted before. */
export async function meterRun(db: Db, run: { runId: string; orgId: string; startedAt: Date; endedAt: Date; onBox: boolean }): Promise<boolean> {
	const minutes = minutesOf(run.startedAt, run.endedAt);
	const period = periodOf(run.endedAt);
	return db.transaction(async (tx) => {
		const inserted = await tx.insert(runMinuteCharge).values({ runId: run.runId, orgId: run.orgId, period, minutes, onBox: run.onBox }).onConflictDoNothing().returning({ runId: runMinuteCharge.runId });
		if (!inserted.length) return false;
		const box = run.onBox ? minutes : 0;
		await tx
			.insert(runMinuteUsage)
			.values({ orgId: run.orgId, period, minutes, boxMinutes: box })
			.onConflictDoUpdate({ target: [runMinuteUsage.orgId, runMinuteUsage.period], set: { minutes: sql`${runMinuteUsage.minutes} + ${minutes}`, boxMinutes: sql`${runMinuteUsage.boxMinutes} + ${box}` } });
		return true;
	});
}

/** A remote run that ended: its project's org, and whether it ran on a box. Errors are logged, never thrown. */
export async function meterRemoteRun(db: Db, row: { id: string; workspaceId: string; runnerId: string | null; createdAt: Date; finishedAt: Date | null }): Promise<void> {
	if (!row.finishedAt) return;
	try {
		const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, row.workspaceId));
		if (!p) return;
		const [m] = row.runnerId ? await db.select({ kind: machine.kind }).from(machine).where(eq(machine.id, row.runnerId)) : [];
		await meterRun(db, { runId: row.id, orgId: p.orgId, startedAt: row.createdAt, endedAt: row.finishedAt, onBox: m?.kind === "box" });
	} catch (err) {
		console.error(JSON.stringify({ tag: "run_minutes_meter_failed", runId: row.id, error: String(err instanceof Error ? err.message : err) }));
	}
}

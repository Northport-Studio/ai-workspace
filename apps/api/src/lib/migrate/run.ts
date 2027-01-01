/**
 * Runs one data migration job for one scope, at most once at a time across API instances. The `data_migration` row
 * is claimed with a compare-and-set lease: only a row that is pending, failed, or running with a lapsed lease (its
 * process died) can be taken, so two instances that reach it together run it once. The pass around it also holds the
 * cluster's advisory lock (`Cluster.leader`, `pg_try_advisory_xact_lock`), which keeps a second instance from even trying.
 */
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { dataMigration } from "../../db/schema/index.ts";
import type { MigrationDeps, MigrationJob } from "./registry.ts";

/** How long a claim holds without progress before another instance may take the job over. */
export const LEASE_MS = 5 * 60_000;
/** Failed runs are retried by the pass up to this many attempts; after that only a person's retry starts it again. */
export const MAX_AUTO_ATTEMPTS = 5;

export type RunOutcome = "done" | "failed" | "skipped";

type Row = typeof dataMigration.$inferSelect;

/** The job's row for this scope, made pending the first time it is asked for. */
export async function ensureRow(deps: MigrationDeps, job: MigrationJob, scopeId: string | null): Promise<Row> {
	await deps.db.insert(dataMigration).values({ name: job.name, scopeKind: job.scope, scopeId }).onConflictDoNothing();
	const [row] = await deps.db
		.select()
		.from(dataMigration)
		.where(and(eq(dataMigration.name, job.name), eq(dataMigration.scopeKind, job.scope), scopeId === null ? isNull(dataMigration.scopeId) : eq(dataMigration.scopeId, scopeId)));
	return row!;
}

/** Takes the row for `owner` if nobody else holds it and it is not done. Null: someone else has it, or it is finished. */
async function claim(deps: MigrationDeps, id: string, owner: string, maxAttempts: number): Promise<Row | null> {
	const [row] = await deps.db
		.update(dataMigration)
		.set({ state: "running", leaseOwner: owner, leaseUntil: sql`now() + ${`${LEASE_MS} milliseconds`}::interval`, attempt: sql`${dataMigration.attempt} + 1`, startedAt: sql`coalesce(${dataMigration.startedAt}, now())`, error: null })
		.where(
			and(
				eq(dataMigration.id, id),
				lt(dataMigration.attempt, maxAttempts),
				or(eq(dataMigration.state, "pending"), eq(dataMigration.state, "failed"), and(eq(dataMigration.state, "running"), lt(dataMigration.leaseUntil, sql`now()`))),
			),
		)
		.returning();
	return row ?? null;
}

/** Runs `job` for `scopeId` as `owner` unless it is done or held elsewhere. Errors are kept on the row, not thrown. */
export async function runJob(deps: MigrationDeps, job: MigrationJob, scopeId: string | null, owner: string, options: { maxAttempts?: number } = {}): Promise<RunOutcome> {
	const row = await ensureRow(deps, job, scopeId);
	if (row.state === "done") return "skipped";
	const claimed = await claim(deps, row.id, owner, options.maxAttempts ?? MAX_AUTO_ATTEMPTS);
	if (!claimed) return "skipped";
	const mine = and(eq(dataMigration.id, row.id), eq(dataMigration.leaseOwner, owner));
	try {
		await job.run({
			deps,
			scopeId,
			done: claimed.progress?.done ?? 0,
			progress: async (done, total) => {
				await deps.db
					.update(dataMigration)
					.set({ progress: { done, total }, leaseUntil: sql`now() + ${`${LEASE_MS} milliseconds`}::interval` })
					.where(mine);
			},
		});
		await deps.db.update(dataMigration).set({ state: "done", finishedAt: new Date(), leaseOwner: null, leaseUntil: null }).where(mine);
		console.log(JSON.stringify({ tag: "data_migration_done", job: job.name, scope: scopeId }));
		return "done";
	} catch (err) {
		// The message only: a job never puts a value it read into an error.
		const error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
		await deps.db.update(dataMigration).set({ state: "failed", error, leaseOwner: null, leaseUntil: null }).where(mine);
		console.error(JSON.stringify({ tag: "data_migration_failed", job: job.name, scope: scopeId, error }));
		return "failed";
	}
}

/** A person's retry: the failed runs of a scope start again from where they got to, with fresh attempts. */
export async function resetFailed(deps: MigrationDeps, scopeId: string): Promise<number> {
	const rows = await deps.db
		.update(dataMigration)
		.set({ state: "pending", attempt: 0, error: null })
		.where(and(eq(dataMigration.scopeId, scopeId), eq(dataMigration.state, "failed")))
		.returning({ id: dataMigration.id });
	return rows.length;
}

/**
 * The check (plan D, "Lossless audit"): what the upgrade would move, and what it cannot place, without changing
 * anything. `bun apps/api/src/lib/migrate/cli.ts check` or `GET /v1/admin/migrations/check`.
 *
 *   tables     every table of the old install (`COVERAGE`): its rows now, where they go, and whether its job is done
 *   unplaced   values no reader of the new model takes (`scanUnreadable`) and rows whose parent is gone; the
 *              upgrade keeps each one in `legacy_archive` (`kept` says whether it already has), it never drops them
 *   dryRun     the rollout's dry run: jobs still to run, failed ones, each project's move and what blocks it
 */
import type { MigrationCheck } from "@yard/shared/contract";
import { and, eq, isNotNull, notExists, sql } from "drizzle-orm";
import { container, dataMigration, legacyArchive, project, task } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { COVERAGE, TABLE_RENAMES } from "./coverage.ts";
import { scanUnreadable } from "./jobs/normalize-scan.ts";
import { JOBS, type MigrationDeps } from "./registry.ts";
import { dryRun } from "./rollout.ts";

type CheckDeps = MigrationDeps & Pick<AppDeps, "env"> & { links?: Pick<AppDeps, "links">["links"] };

export async function migrationCheck(deps: CheckDeps, orgId?: string): Promise<MigrationCheck> {
	const { db } = deps;
	const dry = await dryRun(deps, orgId);
	const done = new Set((await db.select({ name: dataMigration.name, scopeId: dataMigration.scopeId }).from(dataMigration).where(eq(dataMigration.state, "done"))).map((d) => `${d.name}\0${d.scopeId ?? ""}`));
	const pendingJobs = new Set<string>();
	for (const job of JOBS) if ((await job.scopes(deps)).some((s) => !done.has(`${job.name}\0${s ?? ""}`))) pendingJobs.add(job.name);

	const tables: MigrationCheck["tables"] = [];
	for (const [table, c] of Object.entries(COVERAGE).sort(([a], [b]) => a.localeCompare(b))) {
		const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(sql`${sql.identifier(TABLE_RENAMES[table] ?? table)}`);
		tables.push({ table, how: c.how, to: c.to, job: c.job ?? null, rows: Number(row?.n ?? 0), pending: c.job ? pendingJobs.has(c.job) : false });
	}

	const kept = new Set((await db.select({ t: legacyArchive.tableName, r: legacyArchive.rowId }).from(legacyArchive)).map((k) => `${k.t}\0${k.r}`));
	const unplaced: MigrationCheck["unplaced"] = [];
	const projects = await db.select({ id: project.id }).from(project).where(orgId ? eq(project.orgId, orgId) : undefined);
	for (const p of projects) {
		for (const u of await scanUnreadable(db, p.id)) unplaced.push({ what: u.shape, rowId: u.rowId, projectId: p.id, reason: "no reader of the new model takes this value; kept as it is", kept: kept.has(`${u.shape}\0${u.rowId}`) });
	}
	const orphans = await db
		.select({ id: task.id, projectId: task.workspaceId })
		.from(task)
		.where(and(isNotNull(task.containerId), notExists(db.select({ id: container.id }).from(container).where(eq(container.id, task.containerId))), orgId ? sql`${task.workspaceId} in (select id from project where org_id = ${orgId})` : undefined));
	for (const o of orphans) unplaced.push({ what: "task", rowId: o.id, projectId: o.projectId, reason: "its container is gone; it becomes an item of its own", kept: true });

	const rowsToMove = tables.filter((t) => t.how === "copied" || t.how === "renamed" || t.how === "archived").reduce((n, t) => n + t.rows, 0);
	return { tables, rowsToMove, unplaced, dryRun: dry };
}

/**
 * The soak gate of the model change (plan D, DM44). The cleanup (`cleanup.ts`) drops the old columns and tables only
 * when every check here passes:
 *
 *   soak_days       30 days since the soak clock started: the later of the last time an org or project went live on
 *                   the new model and the last rollback
 *   zero_rollbacks  no rollback in those 30 days (an admin's org rollback, or a move that rolled itself back)
 *   layout_v2       every project is on layout v2 and live, or archived
 *   cli_version     every machine seen in the last 30 days runs at least `CLEANUP_MIN_CLI_VERSION` (the `yard` CLI
 *                   ships with the runner): older ones still call `/v1/workspaces` and the v1 paths
 *   data_jobs       no data migration job is pending, running or failed
 *
 * Read only. The days come from `migration_event`, which is never deleted.
 */
import type { MigrationEvent, SoakCheck } from "@yard/shared/contract";
import { compareVersions, VERSION_RE } from "@yard/shared";
import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { dataMigration, migrationEvent, runner, workspace } from "../../db/schema/index.ts";
import type { MigrationDeps } from "./registry.ts";
import { ROLLBACK_KINDS } from "./rollout.ts";

export const SOAK_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
/**
 * The first runner release whose `yard` CLI calls only `/v1/projects` and the v2 paths. 0.75.0 moved the aliased
 * paths (files, git, code, chats, archive, logo, repos) but still calls about 30 workspace-only paths (mods, entities,
 * vault, terminals, containers, agents, chat). 0.76.0 did not move them either, so this is the release after it; when
 * the release that moves the rest ships, this is set to its version.
 */
export const CLEANUP_MIN_CLI_VERSION = "0.77.0";

export interface SoakGate {
	since: Date | null;
	lastRollbackAt: Date | null;
	daysSinceLastRollback: number | null;
	rollbacks: number;
	checks: SoakCheck[];
	allowed: boolean;
	events: MigrationEvent[];
}

const days = (from: Date, now: Date) => Math.floor((now.getTime() - from.getTime()) / DAY_MS);

export async function soakGate(deps: MigrationDeps, now = new Date()): Promise<SoakGate> {
	const { db } = deps;
	const [lastLive] = await db.select({ at: migrationEvent.at }).from(migrationEvent).where(inArray(migrationEvent.kind, ["enabled", "project_live"])).orderBy(desc(migrationEvent.at)).limit(1);
	const [lastRollback] = await db.select({ at: migrationEvent.at }).from(migrationEvent).where(inArray(migrationEvent.kind, [...ROLLBACK_KINDS])).orderBy(desc(migrationEvent.at)).limit(1);
	const windowStart = new Date(now.getTime() - SOAK_DAYS * DAY_MS);
	const rollbacks = await db.$count(migrationEvent, and(inArray(migrationEvent.kind, [...ROLLBACK_KINDS]), gt(migrationEvent.at, windowStart)));
	const since = [lastLive?.at, lastRollback?.at].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

	const waiting = await db
		.select({ id: workspace.id, key: workspace.key, layoutVersion: workspace.layoutVersion, migrationState: workspace.migrationState })
		.from(workspace)
		.where(and(isNull(workspace.archivedAt), ne(workspace.status, "archived"), or(ne(workspace.layoutVersion, 2), ne(workspace.migrationState, "live"))));
	const machines = await db.select({ id: runner.id, name: runner.name, version: runner.version }).from(runner).where(gt(runner.lastSeenAt, windowStart));
	const old = machines.filter((m) => !m.version || !VERSION_RE.test(m.version) || compareVersions(m.version, CLEANUP_MIN_CLI_VERSION) < 0);
	const jobs = await db.select({ name: dataMigration.name, state: dataMigration.state }).from(dataMigration).where(inArray(dataMigration.state, ["pending", "running", "failed"]));

	const soakDays = since ? days(since, now) : null;
	const checks: SoakCheck[] = [
		{ id: "soak_days", ok: soakDays !== null && soakDays >= SOAK_DAYS, detail: soakDays === null ? "Nothing has gone live on the new model yet." : `${soakDays} of ${SOAK_DAYS} days since the last go-live or rollback.` },
		{ id: "zero_rollbacks", ok: rollbacks === 0, detail: `${rollbacks} rollbacks in the last ${SOAK_DAYS} days.` },
		{ id: "layout_v2", ok: waiting.length === 0, detail: waiting.length ? `${waiting.length} projects are not live on layout v2 (${waiting.slice(0, 5).map((w) => w.key ?? w.id).join(", ")}).` : "Every project is on layout v2 or archived." },
		{
			id: "cli_version",
			ok: old.length === 0,
			detail: old.length ? `${old.length} machines seen in the last ${SOAK_DAYS} days run a Yard older than ${CLEANUP_MIN_CLI_VERSION} (${old.slice(0, 5).map((m) => `${m.name} ${m.version ?? "unknown"}`).join(", ")}).` : `Every machine runs ${CLEANUP_MIN_CLI_VERSION} or newer.`,
		},
		{ id: "data_jobs", ok: jobs.length === 0, detail: jobs.length ? `${jobs.length} data migration runs are not done (${[...new Set(jobs.map((j) => `${j.name} ${j.state}`))].slice(0, 5).join(", ")}).` : "Every data migration job is done." },
	];
	const events = await db.select().from(migrationEvent).orderBy(desc(migrationEvent.at)).limit(100);
	return {
		since,
		lastRollbackAt: lastRollback?.at ?? null,
		daysSinceLastRollback: lastRollback ? days(lastRollback.at, now) : null,
		rollbacks,
		checks,
		allowed: checks.every((c) => c.ok),
		events: events.map((e) => ({ id: e.id, orgId: e.orgId, projectId: e.projectId, kind: e.kind, actor: e.actor, detail: e.detail, at: e.at.toISOString() })),
	};
}

/** The cleanup steps already applied, from the soak record: step id → when. */
export async function appliedCleanups(deps: MigrationDeps): Promise<Map<string, Date>> {
	const rows = await deps.db.select({ detail: migrationEvent.detail, at: migrationEvent.at }).from(migrationEvent).where(eq(migrationEvent.kind, "cleanup"));
	return new Map(rows.flatMap((r) => (r.detail ? [[r.detail, r.at] as const] : [])));
}

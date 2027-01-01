/**
 * The model change's rollout (plan D, DM44): a dry run per org, staged enablement per org, and a rollback per org.
 *
 *   dry run    read only: per org, the data migration jobs still to run (and the failed ones), each project's move to
 *              layout v2 and what stands in its way (computer offline or too old, tasks without an item yet)
 *   flag       `org_migration.state`: `on` moves the org's folders even while the instance only rehearses, `off` keeps
 *              them on layout 1 (rehearsed only) even when the instance moves everyone; no row follows the instance.
 *              `LAYOUT_V2_MOVE=off` stops the background pass for everyone, whatever the flags say.
 *   rollback   the flag off, and each project on layout v2 back to layout 1 through its runner (`layout.rollback`,
 *              the backup in `backup-layout-v2/`). A project whose computer is offline is listed with the command to
 *              run on that machine (`yard runner layout rollback <id>`). The database needs nothing: the old columns
 *              are still written beside the new ones until the cleanup (`cleanup.ts`), which is what makes this safe.
 *
 * Every change is written to `migration_event`, the soak record the cleanup gate reads (`soak.ts`).
 */
import { notFound } from "@yard/shared";
import type { MigrationDryRun, MigrationDryRunOrg, OrgMigrationFlag, OrgRollbackResult } from "@yard/shared/contract";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { dataMigration, item, migrationEvent, org, orgMigration, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { type LayoutDeps, layoutStatus, moveBlocker } from "../layout-v2.ts";
import { publishProject } from "../realtime.ts";
import { expectedItemCount } from "./jobs/item-merge.ts";
import { JOBS, type MigrationDeps } from "./registry.ts";

export type MoveMode = "off" | "rehearse" | "on";
export type EventKind = (typeof migrationEvent.$inferInsert)["kind"];
/** Kinds that count as a rollback for the soak. A move that rolled itself back counts too: the gate errs on waiting. */
export const ROLLBACK_KINDS: readonly EventKind[] = ["rollback", "move_rolled_back"];

/** What the background pass does with an org's projects, from the instance's setting and the org's flag. */
export function moveMode(instance: MoveMode, flag: "on" | "off" | null): MoveMode {
	if (instance === "off") return "off";
	if (flag === "on") return "on";
	if (flag === "off") return "rehearse";
	return instance;
}

export async function recordEvent(deps: MigrationDeps, event: { kind: EventKind; orgId?: string | null; projectId?: string | null; actor?: string | null; detail?: string | null }): Promise<void> {
	await deps.db.insert(migrationEvent).values({ kind: event.kind, orgId: event.orgId ?? null, projectId: event.projectId ?? null, actor: event.actor ?? null, detail: event.detail?.slice(0, 500) ?? null });
}

/** The flags of these orgs (all orgs when not given); an org without a row is absent. */
export async function orgFlags(deps: MigrationDeps, orgIds?: string[]): Promise<Map<string, typeof orgMigration.$inferSelect>> {
	if (orgIds && !orgIds.length) return new Map();
	const rows = await deps.db
		.select()
		.from(orgMigration)
		.where(orgIds ? inArray(orgMigration.orgId, orgIds) : undefined);
	return new Map(rows.map((r) => [r.orgId, r]));
}

const flagDto = (orgId: string, row: typeof orgMigration.$inferSelect | undefined, instance: MoveMode): OrgMigrationFlag => ({
	orgId,
	state: row?.state ?? "default",
	mode: moveMode(instance, row?.state ?? null),
	liveAt: row?.liveAt?.toISOString() ?? null,
});

export async function orgFlag(deps: MigrationDeps & Pick<AppDeps, "env">, orgId: string): Promise<OrgMigrationFlag> {
	return flagDto(orgId, (await orgFlags(deps, [orgId])).get(orgId), deps.env.LAYOUT_V2_MOVE);
}

/** An org by id or slug, for the admin routes. */
export async function resolveOrg(deps: MigrationDeps, idOrSlug: string): Promise<{ id: string; slug: string }> {
	const [row] = await deps.db
		.select({ id: org.id, slug: org.slug })
		.from(org)
		.where(or(eq(org.id, idOrSlug), eq(org.slug, idOrSlug)));
	if (!row) throw notFound("org");
	return row;
}

/** Staged enablement: turns an org on or off. Turning it on the first time is when it went live. */
export async function setOrgFlag(deps: MigrationDeps & Pick<AppDeps, "env">, orgId: string, state: "on" | "off", actor: string | null, reason?: string): Promise<OrgMigrationFlag> {
	const before = (await orgFlags(deps, [orgId])).get(orgId);
	const liveAt = before?.liveAt ?? (state === "on" ? new Date() : null);
	await deps.db
		.insert(orgMigration)
		.values({ orgId, state, liveAt, updatedBy: actor })
		.onConflictDoUpdate({ target: orgMigration.orgId, set: { state, liveAt, updatedBy: actor } });
	if (before?.state !== state) await recordEvent(deps, { kind: state === "on" ? "enabled" : "disabled", orgId, actor, detail: reason ?? null });
	return orgFlag(deps, orgId);
}

/** The mode for one project's org: what the background pass and the owner's move route go by. */
export async function projectMoveMode(deps: MigrationDeps & Pick<AppDeps, "env">, workspaceId: string): Promise<MoveMode> {
	const [row] = await deps.db.select({ state: orgMigration.state }).from(workspace).leftJoin(orgMigration, eq(orgMigration.orgId, workspace.orgId)).where(eq(workspace.id, workspaceId));
	return moveMode(deps.env.LAYOUT_V2_MOVE, row?.state ?? null);
}

/**
 * The dry run: what the rollout would do for each org (or one), and what blocks it. Reads only. `links` is optional
 * so the CLI can run it without a link to the runners; the computer then reads as unknown.
 */
export async function dryRun(deps: MigrationDeps & Pick<AppDeps, "env"> & { links?: Pick<AppDeps, "links">["links"] }, orgId?: string): Promise<MigrationDryRun> {
	const { db } = deps;
	const orgs = await db
		.select({ id: org.id, slug: org.slug })
		.from(org)
		.where(orgId ? eq(org.id, orgId) : undefined)
		.orderBy(asc(org.slug));
	const projects = await db
		.select({ id: workspace.id, orgId: workspace.orgId, key: workspace.key, name: workspace.name, runnerId: workspace.runnerId, layoutVersion: workspace.layoutVersion, migrationState: workspace.migrationState, archivedAt: workspace.archivedAt, status: workspace.status })
		.from(workspace)
		.where(orgId ? eq(workspace.orgId, orgId) : undefined)
		.orderBy(asc(workspace.createdAt));
	const flags = await orgFlags(deps, orgId ? [orgId] : undefined);

	// Which scopes each job still has to do: what its `scopes()` lists, less the scopes it is done with.
	const done = await db.select({ name: dataMigration.name, scopeId: dataMigration.scopeId }).from(dataMigration).where(eq(dataMigration.state, "done"));
	const doneSet = new Set(done.map((d) => `${d.name}\0${d.scopeId ?? ""}`));
	const pending = new Map<string, string[]>();
	const pendingGlobalJobs: string[] = [];
	for (const job of JOBS) {
		const scopes = (await job.scopes(deps)).filter((s) => !doneSet.has(`${job.name}\0${s ?? ""}`));
		if (job.scope === "global") {
			if (scopes.length) pendingGlobalJobs.push(job.name);
			continue;
		}
		pending.set(job.name, scopes.filter((s): s is string => s !== null));
	}
	const failed = await db.select().from(dataMigration).where(eq(dataMigration.state, "failed"));

	const out: MigrationDryRunOrg[] = [];
	for (const o of orgs) {
		const mine = projects.filter((p) => p.orgId === o.id);
		const ids = new Set([o.id, ...mine.map((p) => p.id)]);
		const rows = [];
		for (const p of mine) {
			const archived = p.archivedAt !== null || p.status === "archived";
			const pendingItems = (await db.select({ id: item.id }).from(item).where(and(eq(item.projectId, p.id), isNotNull(item.slug), isNull(item.bundlePath), isNull(item.deletedAt))).limit(5000)).length;
			const { expected, actual } = await expectedItemCount(db, p.id);
			const blocker = deps.links ? moveBlocker({ links: deps.links }, p.runnerId) : p.runnerId ? null : "This project is not on a computer.";
			rows.push({
				id: p.id,
				key: p.key,
				name: p.name,
				layoutVersion: p.layoutVersion,
				migrationState: p.migrationState,
				archived,
				wouldMove: !archived && (p.layoutVersion === 1 || pendingItems > 0),
				pendingItems,
				unmergedItems: Math.max(0, expected - actual),
				blocker: archived ? null : blocker,
			});
		}
		const pendingJobs = [...pending].flatMap(([name, scopes]) => {
			const n = scopes.filter((s) => ids.has(s)).length;
			return n ? [{ name, scopes: n }] : [];
		});
		const failedJobs = failed.filter((f) => f.scopeId !== null && ids.has(f.scopeId)).map((f) => ({ name: f.name, scopeId: f.scopeId, error: f.error }));
		const blockers = [
			...rows.filter((r) => r.wouldMove && r.blocker).map((r) => `${r.key ?? r.id}: ${r.blocker}`),
			...rows.filter((r) => r.migrationState === "failed").map((r) => `${r.key ?? r.id}: its last move failed and was not rolled back.`),
			...rows.filter((r) => r.unmergedItems > 0).map((r) => `${r.key ?? r.id}: ${r.unmergedItems} tasks or containers have no item yet.`),
			...failedJobs.map((f) => `${f.name} failed for ${f.scopeId}: ${f.error ?? "no reason recorded"}`),
		];
		out.push({ orgId: o.id, slug: o.slug, flag: flagDto(o.id, flags.get(o.id), deps.env.LAYOUT_V2_MOVE), pendingJobs, failedJobs, projects: rows, blockers });
	}
	return { instanceMode: deps.env.LAYOUT_V2_MOVE, pendingGlobalJobs, orgs: out };
}

type RollbackDeps = LayoutDeps & Pick<AppDeps, "env">;

/** One project's folder back to layout 1 through its runner, as a failed move does it (`migrateProjectLayout`). */
async function rollbackProject(deps: RollbackDeps, workspaceId: string, reason: string): Promise<OrgRollbackResult["projects"][number]> {
	const status = await layoutStatus(deps, workspaceId);
	if (status.layoutVersion === 1 && status.migrationState === "live") return { id: workspaceId, outcome: "already_v1", detail: null };
	if (status.migrationState !== "live" && status.migrationState !== "failed") return { id: workspaceId, outcome: "failed", detail: "A move is under way; roll back again once it ends." };
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws?.runnerId || !deps.links.isOnline(ws.runnerId)) return { id: workspaceId, outcome: "offline", detail: `The project's computer is offline: run \`yard runner layout rollback ${workspaceId}\` on it, then roll back here again.` };
	const announce = async (values: { migrationState: "live" | "moving" | "failed"; layoutVersion?: number }, error: string | null) => {
		const row = await deps.workspaces.set(workspaceId, values);
		if (row) deps.workspaces.announce(row);
		publishProject(deps.broker, workspaceId, "project.migration", { projectId: workspaceId, state: values.migrationState, step: "rollback", layoutVersion: row?.layoutVersion ?? values.layoutVersion ?? 1, error });
	};
	await announce({ migrationState: "moving" }, reason);
	try {
		await deps.links.call(ws.runnerId, "layout.rollback", { workspaceId }, { timeoutMs: 30 * 60_000 });
	} catch (err) {
		const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
		await announce({ migrationState: "failed" }, error);
		return { id: workspaceId, outcome: "failed", detail: error };
	}
	await deps.db.update(item).set({ bundlePath: null }).where(eq(item.projectId, workspaceId));
	await announce({ migrationState: "live", layoutVersion: 1 }, null);
	return { id: workspaceId, outcome: "rolled_back", detail: null };
}

/**
 * The rollback of one org: the flag off first (so no pass moves it again), then each project on layout v2 back to
 * layout 1. Recorded as one `rollback` event, which restarts the soak clock.
 */
export async function rollbackOrg(deps: RollbackDeps, orgId: string, actor: string | null, reason: string): Promise<OrgRollbackResult> {
	const flag = await setOrgFlag(deps, orgId, "off", actor, reason);
	const rows = await deps.db
		.select({ id: workspace.id })
		.from(workspace)
		.where(and(eq(workspace.orgId, orgId), or(ne(workspace.layoutVersion, 1), ne(workspace.migrationState, "live"))))
		.orderBy(asc(workspace.createdAt));
	const projects = [];
	for (const p of rows) projects.push(await rollbackProject(deps, p.id, reason));
	const counts = projects.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.outcome]: (acc[p.outcome] ?? 0) + 1 }), {});
	await recordEvent(deps, { kind: "rollback", orgId, actor, detail: `projects: ${JSON.stringify(counts)}` });
	return { flag, projects };
}

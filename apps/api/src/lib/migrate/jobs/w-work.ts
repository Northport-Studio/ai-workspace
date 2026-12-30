/**
 * Plan W's data jobs (sub-plan W section 4, W47) for the tables of its work apps. Each runs per project or org in
 * batches of 500 by id, is idempotent by the natural keys of the table it writes (a second run writes nothing new),
 * and marks what it wrote with `migrated_from` so a rollback deletes exactly those rows. Old tables are only read.
 *
 * - `w-items-derive`: every item's derived status recomputed from its container, task, queue and plan state.
 * - `w-relations`: `item_repo.follows_id` (a follow-up worktree of another item) → `item_relation` kind `follows`.
 * - `w-item-queue`: tasks handed to an agent "when free" (`task.agent.whenFree`) → pending `item_queue` entries.
 * - `w-inbox`: `notification` → `inbox_thread` (+ the person's `inbox_entry`), read and settled kept.
 * - `w-runs-backfill`: the last 90 days of agent turns (`agent_usage`), tests, remote runs and action runs → `run`.
 */
import { and, asc, eq, exists, gt, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { actionRun, agentUsage, dataMigration, inboxEntry, inboxThread, item, itemQueue, itemRelation, itemRepo, notification, project, remoteRun, task, testRun } from "../../../db/schema/index.ts";
import { refreshItemStatus } from "../../items/status.ts";
import { upsertRun, statusOf } from "../../runs/ingest.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 500;
const quiet = { publish: () => {} };
/** Projects whose items D's `item-merge` has made: W's jobs read and write those items. */
async function projects({ db }: { db: Db }): Promise<string[]> {
	const merged = db
		.select({ one: dataMigration.id })
		.from(dataMigration)
		.where(and(eq(dataMigration.name, "item-merge"), eq(dataMigration.scopeKind, "project"), eq(dataMigration.scopeId, project.id), eq(dataMigration.state, "done")));
	return (await db.select({ id: project.id }).from(project).where(exists(merged)).orderBy(asc(project.id))).map((r) => r.id);
}

export const wItemsDeriveJob: MigrationJob = {
	name: "w-items-derive",
	scope: "project",
	scopes: projects,
	async run({ deps, scopeId, progress }) {
		let after = "";
		let done = 0;
		for (;;) {
			const rows = await deps.db
				.select({ id: item.id })
				.from(item)
				.where(and(eq(item.projectId, scopeId!), gt(item.id, after)))
				.orderBy(asc(item.id))
				.limit(BATCH);
			for (const r of rows) await refreshItemStatus({ db: deps.db, broker: quiet }, r.id, { quiet: true });
			done += rows.length;
			await progress(done, done);
			if (rows.length < BATCH) break;
			after = rows.at(-1)!.id;
		}
	},
};

export const wRelationsJob: MigrationJob = {
	name: "w-relations",
	scope: "project",
	scopes: projects,
	async run({ deps, scopeId, progress }) {
		const { db } = deps;
		const rows = await db
			.select({ id: itemRepo.id, itemId: itemRepo.itemId, followsId: itemRepo.followsId })
			.from(itemRepo)
			.innerJoin(item, eq(item.id, itemRepo.itemId))
			.where(and(eq(item.projectId, scopeId!), isNotNull(itemRepo.followsId)));
		const targets = rows.length ? await db.select({ id: itemRepo.id, itemId: itemRepo.itemId }).from(itemRepo).where(inArray(itemRepo.id, [...new Set(rows.map((r) => r.followsId!))])) : [];
		const itemOf = new Map(targets.map((t) => [t.id, t.itemId]));
		const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, scopeId!));
		let done = 0;
		for (const r of rows) {
			const to = itemOf.get(r.followsId!);
			// A follow-up of the item's own other worktree is no relation between items.
			if (p && r.itemId && to && to !== r.itemId) await db.insert(itemRelation).values({ orgId: p.orgId, fromItemId: r.itemId, toItemId: to, kind: "follows", gatesMerge: false, migratedFrom: `item_repo:${r.id}` }).onConflictDoNothing();
			done++;
		}
		await progress(done, done);
	},
};

export const wItemQueueJob: MigrationJob = {
	name: "w-item-queue",
	scope: "project",
	scopes: projects,
	async run({ deps, scopeId, progress }) {
		const { db } = deps;
		const rows = await db
			.select({ task, itemId: item.id, orgId: item.orgId, done: item.statusOverride })
			.from(task)
			.innerJoin(item, eq(item.taskId, task.id))
			.where(and(eq(task.workspaceId, scopeId!), sql`(${task.agent}->>'whenFree')::boolean is true`, inArray(task.status, ["todo", "doing"])))
			.orderBy(asc(task.position), asc(task.id));
		let position = (await db.select({ max: sql<number>`coalesce(max(${itemQueue.position}), 0)` }).from(itemQueue).where(eq(itemQueue.projectId, scopeId!)))[0]?.max ?? 0;
		let done = 0;
		for (const r of rows) {
			done++;
			if (r.done || !r.task.createdBy) continue;
			// One pending entry per item: one already there (a second run, or Start work since) is kept.
			await db
				.insert(itemQueue)
				.values({ itemId: r.itemId, orgId: r.orgId, projectId: scopeId!, workspaceAgentId: r.task.agent?.agentId ?? null, planFirst: r.task.agent?.flow !== "direct", position: ++position, requestedBy: r.task.createdBy, migratedFrom: `task:${r.task.id}` })
				.onConflictDoNothing();
		}
		await progress(done, done);
	},
};

/** Old notification kinds → the Inbox source they come from now. */
const SOURCE: Record<string, (typeof inboxThread.$inferInsert)["source"]> = { needs_input: "agent", done: "agent", error: "agent", monitor: "automation" };

export const wInboxJob: MigrationJob = {
	name: "w-inbox",
	scope: "global",
	scopes: async () => [null],
	async run({ deps, done: before, progress }) {
		const { db } = deps;
		let after = "";
		let done = 0;
		for (;;) {
			const rows = await db
				.select({ n: notification, orgId: sql<string | null>`coalesce(${notification.orgId}, (select ${project.orgId} from ${project} where ${project.id} = ${notification.workspaceId}))` })
				.from(notification)
				.where(gt(notification.id, after))
				.orderBy(asc(notification.id))
				.limit(BATCH);
			for (const { n, orgId } of rows) {
				if (!orgId) continue;
				const [thread] = await db
					.insert(inboxThread)
					.values({ orgId, projectId: n.workspaceId, source: SOURCE[n.kind] ?? "system", sourceRef: n.href, subject: n.title.slice(0, 500), preview: n.body.replace(/\s+/g, " ").slice(0, 240), audience: "person", subjectKey: n.subject, settledAt: n.settledAt, lastActivityAt: n.createdAt, createdAt: n.createdAt, migratedFrom: `notification:${n.id}` })
					.onConflictDoNothing()
					.returning({ id: inboxThread.id });
				if (thread) await db.insert(inboxEntry).values({ threadId: thread.id, userId: n.userId, reason: "owner", readAt: n.readAt ?? n.settledAt, createdAt: n.createdAt }).onConflictDoNothing();
			}
			done += rows.length;
			await progress(Math.max(done, before), Math.max(done, before));
			if (rows.length < BATCH) break;
			after = rows.at(-1)!.n.id;
		}
	},
};

const DAY = 86_400_000;

export const wRunsBackfillJob: MigrationJob = {
	name: "w-runs-backfill",
	scope: "project",
	scopes: projects,
	async run({ deps, scopeId, progress }) {
		const { db } = deps;
		const since = new Date(Date.now() - 90 * DAY);
		const ws = scopeId!;
		const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, ws));
		if (!p) return;
		let done = 0;
		const write = async (r: Parameters<typeof upsertRun>[1]) => {
			await upsertRun(db, { ...r, orgId: p.orgId, projectId: ws, migratedFrom: `${r.sourceTable}:${r.sourceId}` });
			done++;
		};
		for (const u of await db.select().from(agentUsage).where(and(eq(agentUsage.workspaceId, ws), gte(agentUsage.at, since))).orderBy(asc(agentUsage.at)))
			await write({ sourceTable: "agent_usage", sourceId: u.id, kind: "agent", projectId: ws, status: statusOf(u.ok), title: "Agent turn", agentAccountId: u.accountId, startedBy: u.userId, startedAt: new Date(u.at.getTime() - u.durationMs), endedAt: u.at, durationMs: u.durationMs, tokensIn: u.inputTokens, tokensOut: u.outputTokens, costCents: u.costUsd == null ? null : Math.round(u.costUsd * 100) });
		const tests = await db.select({ run: testRun, itemId: item.id }).from(testRun).innerJoin(item, eq(item.containerId, testRun.containerId)).where(and(eq(item.projectId, ws), gte(testRun.createdAt, since)));
		for (const { run: t, itemId } of tests) await write({ sourceTable: "test_run", sourceId: t.id, kind: "test", projectId: ws, itemId, status: t.failures.length ? "failed" : "succeeded", title: "Tests", startedAt: t.createdAt, endedAt: t.createdAt, testsFailed: t.failures.length });
		for (const r of await db.select().from(remoteRun).where(and(eq(remoteRun.workspaceId, ws), gte(remoteRun.createdAt, since))))
			await write({ sourceTable: "remote_run", sourceId: r.id, kind: "remote", projectId: ws, containerId: r.containerId, status: statusOf(r.state), title: r.probe ? "Probe" : r.command.slice(0, 200), startedBy: r.startedBy, location: "remote", startedAt: r.createdAt, endedAt: r.finishedAt });
		for (const a of await db.select().from(actionRun).where(and(eq(actionRun.workspaceId, ws), gte(actionRun.createdAt, since))))
			await write({ sourceTable: "action_run", sourceId: a.id, kind: "automation", projectId: ws, status: a.status === "waiting" ? "running" : statusOf(a.status), title: a.label ?? "Action", startedBy: a.startedBy, startedAt: a.startedAt ?? a.createdAt, endedAt: a.finishedAt });
		await progress(done, done);
	},
};

export const W_JOBS: readonly MigrationJob[] = [wItemsDeriveJob, wRelationsJob, wItemQueueJob, wInboxJob, wRunsBackfillJob];

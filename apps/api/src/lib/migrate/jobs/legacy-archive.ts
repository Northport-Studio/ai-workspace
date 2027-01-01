/**
 * DM43: legacy and dead data, set aside, never deleted. Per project on layout v2 whose items are merged (DM11):
 *
 * - goals the item merge left without an item (`item.legacy_id`), and cycle goals no item points at, are leftovers;
 * - extra canvases (`canvas_sheet` kind `canvas`, the removed Sheets feature) and the review digest's rows
 *   (`review_digest`, `review_read`, a removed feature) are dead.
 *
 * Each group is exported to `.yard/archive/legacy/<group>.json` in the project's home (through the runner: it owns the
 * files) and every row gets a mark in `legacy_archive` with a copy of itself. The rows stay where they are; dropping
 * them is DM44's, and needs a person. Two things are only reported, as marks, because fixing them rewrites data:
 * values the DM3 scan cannot read (`unreadable`, one mark per shape with the counts) and an org bucket setting
 * (`org_storage`) that has no `storage_bucket` yet (finishing it re-seals the key: an admin saves the setting again).
 *
 * Idempotent: an export is the whole group each run, and a mark is keyed by table and row (a second run adds none).
 */
import type { RootRef } from "@yard/shared/protocol";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { canvasSheet, container, cycle, cycleGoal, dataMigration, goal, item, legacyArchive, orgStorage, project, reviewDigest, reviewRead, storageBucket } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";
import { scanProject } from "./normalize-scan.ts";
import { fileDeps, onlineV2Projects } from "./prototypes-to-yproto.ts";

export const LEGACY_DIR = ".yard/archive/legacy";

type Reason = (typeof legacyArchive.$inferInsert)["reason"];
interface Group {
	file: string;
	table: string;
	reason: Reason;
	rows: { id: string; data: Record<string, unknown> }[];
}

/** What one project has to set aside, by export file. */
export async function legacyGroups(db: Db, projectId: string): Promise<Group[]> {
	const goals = await db.select().from(goal).where(eq(goal.workspaceId, projectId));
	const merged = new Set(
		goals.length ? (await db.select({ legacyId: item.legacyId }).from(item).where(and(eq(item.projectId, projectId), inArray(item.legacyId, goals.map((g) => g.id))))).map((r) => r.legacyId) : [],
	);
	const cycleGoals = await db.select({ row: cycleGoal }).from(cycleGoal).innerJoin(cycle, eq(cycle.id, cycleGoal.cycleId)).where(eq(cycle.workspaceId, projectId));
	const pointed = new Set(
		cycleGoals.length ? (await db.select({ id: item.cycleGoalId }).from(item).where(and(eq(item.projectId, projectId), isNotNull(item.cycleGoalId)))).map((r) => r.id) : [],
	);
	const canvases = await db.select().from(canvasSheet).where(and(eq(canvasSheet.workspaceId, projectId), eq(canvasSheet.kind, "canvas")));
	const digests = await db.select({ row: reviewDigest }).from(reviewDigest).innerJoin(container, eq(container.id, reviewDigest.containerId)).where(eq(container.workspaceId, projectId));
	const reads = await db.select({ row: reviewRead }).from(reviewRead).innerJoin(container, eq(container.id, reviewRead.containerId)).where(eq(container.workspaceId, projectId));
	const groups: Group[] = [
		{ file: "goals.json", table: "goal", reason: "leftover", rows: goals.filter((g) => !merged.has(g.id)).map((g) => ({ id: g.id, data: g })) },
		{ file: "cycle-goals.json", table: "cycle_goal", reason: "leftover", rows: cycleGoals.filter((r) => !pointed.has(r.row.id)).map((r) => ({ id: r.row.id, data: r.row })) },
		{ file: "canvas-sheets.json", table: "canvas_sheet", reason: "dead", rows: canvases.map((s) => ({ id: s.id, data: s })) },
		{ file: "review-digests.json", table: "review_digest", reason: "dead", rows: digests.map((r) => ({ id: r.row.id, data: r.row })) },
		{ file: "review-reads.json", table: "review_read", reason: "dead", rows: reads.map((r) => ({ id: [r.row.userId, r.row.containerId, r.row.repoId, r.row.changeId].join(":"), data: r.row })) },
	];
	return groups.filter((g) => g.rows.length > 0);
}

async function mark(db: Db, at: { orgId: string; projectId: string }, table: string, reason: Reason, exportPath: string | null, rows: { id: string; data: unknown }[]): Promise<void> {
	for (let i = 0; i < rows.length; i += 200) {
		const batch = rows.slice(i, i + 200);
		await db
			.insert(legacyArchive)
			.values(batch.map((r) => ({ orgId: at.orgId, projectId: at.projectId, tableName: table, rowId: r.id, reason, exportPath, data: JSON.parse(JSON.stringify(r.data)) as unknown })))
			.onConflictDoNothing();
	}
}

/** The reports that need a person: unreadable DM3 values by shape, and an org bucket setting not carried over. */
async function reportOnly(db: Db, at: { orgId: string; projectId: string }): Promise<void> {
	const counts = await scanProject(db, at.projectId);
	await mark(db, at, "normalize-scan", "unreadable", null, Object.entries(counts).map(([shape, n]) => ({ id: `${at.projectId}:${shape}`, data: { shape, count: n } })));
	const [legacy] = await db.select().from(orgStorage).where(eq(orgStorage.orgId, at.orgId));
	if (legacy && legacy.kind !== "managed" && legacy.bucket) {
		const [carried] = await db.select({ id: storageBucket.id }).from(storageBucket).where(and(eq(storageBucket.orgId, at.orgId), eq(storageBucket.source, "legacy")));
		// No key in the copy: only where the setting points.
		if (!carried) await mark(db, at, "org_storage", "leftover", null, [{ id: at.orgId, data: { kind: legacy.kind, endpoint: legacy.endpoint, region: legacy.region, bucket: legacy.bucket } }]);
	}
}

export const legacyArchiveJob: MigrationJob = {
	name: "legacy-archive",
	scope: "project",
	async scopes(deps) {
		const online = await onlineV2Projects(deps);
		if (!online.length) return [];
		const merged = new Set(
			(
				await deps.db
					.select({ id: dataMigration.scopeId })
					.from(dataMigration)
					.where(and(eq(dataMigration.name, "item-merge"), eq(dataMigration.scopeKind, "project"), eq(dataMigration.state, "done"), inArray(dataMigration.scopeId, online.map((p) => p.id))))
			).map((r) => r.id),
		);
		return online.filter((p) => merged.has(p.id)).map((p) => p.id);
	},
	async run({ deps, scopeId, progress }) {
		const files = fileDeps(deps);
		if (!files) throw new Error("no runner link in this process");
		const [p] = await deps.db.select({ id: project.id, orgId: project.orgId, runnerId: project.runnerId }).from(project).where(eq(project.id, scopeId!));
		if (!p) return;
		if (!p.runnerId) throw new Error("the project has no runner");
		const at = { orgId: p.orgId, projectId: p.id };
		const groups = await legacyGroups(deps.db, p.id);
		const root: RootRef = { workspaceId: p.id, scope: "workspace" };
		if (groups.length) await files.links.call(p.runnerId, "fs.mkdir", { root, path: LEGACY_DIR });
		for (const [i, g] of groups.entries()) {
			const path = `${LEGACY_DIR}/${g.file}`;
			const content = `${JSON.stringify({ schema: "yard/legacy@1", table: g.table, reason: g.reason, rows: g.rows.map((r) => r.data) }, null, 2)}\n`;
			// The file first: a mark says where its row's copy is, so it is written once the copy is there.
			await files.links.call(p.runnerId, "fs.write", { root, path, content, encoding: "utf8" }, { timeoutMs: 120_000 });
			await mark(deps.db, at, g.table, g.reason, path, g.rows);
			await progress(i + 1, groups.length + 1);
		}
		await reportOnly(deps.db, at);
		await progress(groups.length + 1, groups.length + 1);
	},
};

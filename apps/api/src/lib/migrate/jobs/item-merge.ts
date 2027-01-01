/**
 * DM11: the item backfill of one project. Goals first (kind `goal`, so their projects can hang under them), then
 * every task in number order (a task and its container are one item, numbered as the task was), then every container
 * no task links to (numbered from `project.item_seq`; deleted ones too, in the trash, so their old ids still resolve),
 * then investigations; last, `parent_id` from sub-projects and goals. Each step is `syncItem`, the dual-write's own,
 * so a re-run updates instead of adding and the counts hold: tasks + containers no task links to = task items.
 * Runs only where the DM3 scan (`normalize-scan`) is done.
 */
import { and, asc, eq, isNull, notExists } from "drizzle-orm";
import { canvasSheet, container, dataMigration, goal, item, project, task } from "../../../db/schema/index.ts";
import { linkParents, syncContainerItem, syncGoalItem, syncInvestigationItem, syncTaskItem } from "../../items/sync.ts";
import type { MigrationJob } from "../registry.ts";

type Unit = { kind: "goal" | "task" | "container" | "sheet"; id: string };

export const itemMergeJob: MigrationJob = {
	name: "item-merge",
	scope: "project",
	async scopes({ db }) {
		const rows = await db
			.select({ id: project.id })
			.from(project)
			.innerJoin(dataMigration, and(eq(dataMigration.name, "normalize-scan"), eq(dataMigration.scopeKind, "project"), eq(dataMigration.scopeId, project.id), eq(dataMigration.state, "done")));
		return rows.map((r) => r.id);
	},
	async run({ deps, scopeId, done, progress }) {
		const db = deps.db;
		const projectId = scopeId!;
		const goals = await db.select({ id: goal.id }).from(goal).where(eq(goal.workspaceId, projectId)).orderBy(asc(goal.createdAt), asc(goal.id));
		const tasks = await db.select({ id: task.id }).from(task).where(eq(task.workspaceId, projectId)).orderBy(asc(task.number));
		const containers = await db
			.select({ id: container.id })
			.from(container)
			.where(and(eq(container.workspaceId, projectId), notExists(db.select({ one: task.id }).from(task).where(eq(task.containerId, container.id)))))
			.orderBy(asc(container.createdAt), asc(container.id));
		const sheets = await db
			.select({ id: canvasSheet.id })
			.from(canvasSheet)
			.where(and(eq(canvasSheet.workspaceId, projectId), eq(canvasSheet.kind, "investigation")))
			.orderBy(asc(canvasSheet.createdAt), asc(canvasSheet.id));
		const units: Unit[] = [
			...goals.map((r) => ({ kind: "goal" as const, id: r.id })),
			...tasks.map((r) => ({ kind: "task" as const, id: r.id })),
			...containers.map((r) => ({ kind: "container" as const, id: r.id })),
			...sheets.map((r) => ({ kind: "sheet" as const, id: r.id })),
		];
		// A resumed run skips what it did; the lists are in a stable order, and anything new since is synced by the dual-write.
		for (let i = done; i < units.length; i++) {
			const u = units[i]!;
			if (u.kind === "goal") await syncGoalItem(db, u.id);
			else if (u.kind === "task") await syncTaskItem(db, u.id);
			else if (u.kind === "container") await syncContainerItem(db, u.id);
			else await syncInvestigationItem(db, u.id);
			if ((i + 1) % 50 === 0) await progress(i + 1, units.length + 1);
		}
		await linkParents(db, projectId);
		await progress(units.length + 1, units.length + 1);
	},
};

/** Items of a project the backfill should have made, for checks: tasks + containers no task links to. */
export async function expectedItemCount(db: Parameters<MigrationJob["scopes"]>[0]["db"], projectId: string): Promise<{ expected: number; actual: number }> {
	const tasks = await db.$count(task, eq(task.workspaceId, projectId));
	const lone = await db.$count(container, and(eq(container.workspaceId, projectId), notExists(db.select({ one: task.id }).from(task).where(eq(task.containerId, container.id)))));
	const actual = await db.$count(item, and(eq(item.projectId, projectId), eq(item.kind, "task"), isNull(item.legacyId)));
	return { expected: tasks + lone, actual };
}

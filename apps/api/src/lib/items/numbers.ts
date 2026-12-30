/**
 * Item numbers (`KEY-n`, plan D DM12). One counter per project, `project.item_seq`, shared by tasks and items so a
 * task made today and an item made from a container never get the same number. The counter never goes below what
 * is in use: a row written before the counter existed (or by an old writer) still moves it on.
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { project } from "../../db/schema/index.ts";

/** The next free number in the project; atomic (the project row is locked for the update). */
export async function allocateItemNumber(db: Db, projectId: string): Promise<number> {
	const [row] = await db
		.update(project)
		.set({
			itemSeq: sql`greatest(
				${project.itemSeq},
				coalesce((select max("number") from "task" where "workspace_id" = ${projectId}), 0),
				coalesce((select max("number") from "item" where "project_id" = ${projectId}), 0)
			) + 1`,
		})
		.where(eq(project.id, projectId))
		.returning({ n: project.itemSeq });
	if (!row) throw new Error(`project ${projectId} not found`);
	return row.n;
}

/** Moves the counter up to `number` (a task kept its old number); never down. */
export async function bumpItemSeq(db: Db, projectId: string, number: number): Promise<void> {
	await db
		.update(project)
		.set({ itemSeq: sql`greatest(${project.itemSeq}, ${number})` })
		.where(eq(project.id, projectId));
}

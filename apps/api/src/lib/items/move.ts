/**
 * Manual moves (sub-plan W 3.1, W3): a person drags an item to a column or picks a status. The move only sets the
 * status: it never starts, stops or queues an agent (Start work, W4, is the one path that does). It wins until the
 * next agent event moves the item again (`applyAgentEvent`). A task-backed item writes its task's status too, so the
 * dual-write (DM12) keeps what the person chose.
 */
import type { ItemStoredStatus } from "@yard/shared/item";
import { manualMove } from "@yard/shared/item";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { item, task } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { updateTask } from "../plan.ts";
import { publishItemMoved, refreshItemStatus } from "./status.ts";
import type { ItemRow } from "./write.ts";

/** The task status a stored item status stands for (the reverse of `legacy.ts`'s `TASK_STATUS`). */
const TASK_STATUS: Record<ItemStoredStatus, "todo" | "doing" | "review" | "done" | "dropped"> = { planned: "todo", queued: "todo", working: "doing", review: "review", done: "done", dropped: "dropped" };

/** Moves the item to `status` (null: back to the derived status) as `by`; publishes `item.moved` once. */
export async function moveItem(deps: { db: Db; broker: Pick<Broker, "publish"> }, row: ItemRow, status: ItemStoredStatus | null, by: string, at = new Date()): Promise<ItemRow> {
	const { db } = deps;
	if (row.taskId) {
		const [t] = await db.select().from(task).where(eq(task.id, row.taskId));
		const wanted = status ? TASK_STATUS[status] : null;
		// The task follows (its own sync rewrites the item's legacy fields); nothing else of it changes.
		if (t && wanted && t.status !== wanted) await updateTask(db, t, by, { status: wanted }, deps.broker);
	}
	const fields = status ? { ...manualMove(status, by, at), statusSetAt: at, agentEventAt: null } : { status: null, statusSetBy: by, statusSetAt: at, agentEventAt: null, statusOverride: null };
	const [next] = await db.update(item).set(fields).where(eq(item.id, row.id)).returning();
	const derived = await refreshItemStatus(deps, row.id, { quiet: true });
	await publishItemMoved(deps, next!.projectId, next!.id, next!.number, derived?.status ?? next!.derivedStatus, { by, stored: status });
	const [now] = await db.select().from(item).where(eq(item.id, row.id));
	return now ?? next!;
}

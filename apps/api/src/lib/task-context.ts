/**
 * A task as an agent's context: its text (number, title, status, notes), written as a file for the turn, and what is
 * attached to it (`entity_link` rows of relation `attached`), which the resolver follows like any thing. Nothing
 * else of the task is context: not what it mentions, not what links to it, not its cycle.
 */
import { refOfEntityKey, type EntityRef } from "@yard/shared/entity";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { entityLink, task } from "../db/schema/index.ts";
import { docTexts } from "./attached.ts";
import { visibleKeys } from "./links.ts";
import { taskRef, type TaskRow } from "./plan.ts";

/** The text of a task as the agent reads it. */
export function taskText(row: Pick<TaskRow, "number" | "title" | "status" | "body">): string {
	const body = row.body?.trim();
	return `# ${taskRef(row.number)} ${row.title}\n\nStatus: ${row.status}\n${body ? `\n${body}\n` : ""}`;
}

/** The task's file for a turn, `task/T-<n>.md`, with its doc's text once it has one; null for a task that is not this workspace's. */
export async function taskContextFile(db: Db, workspaceId: string, taskId: string): Promise<{ path: string; text: string } | null> {
	const [row] = await db.select().from(task).where(and(eq(task.id, taskId), eq(task.workspaceId, workspaceId)));
	if (!row) return null;
	const docText = row.docId ? (await docTexts(db, workspaceId, [row.docId])).get(row.docId) : undefined;
	return { path: `task/${taskRef(row.number)}.md`, text: taskText({ ...row, body: docText ?? row.body }) };
}

/** What is attached to a thing, in the order it was attached, as `userId` may open it. Only `attached` links. */
export async function attachedTo(db: Db, at: { workspaceId: string; userId: string }, key: string): Promise<EntityRef[]> {
	const rows = await db
		.select({ toKey: entityLink.toKey })
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, at.workspaceId), eq(entityLink.fromKey, key), eq(entityLink.relation, "attached")))
		.orderBy(asc(entityLink.createdAt))
		.limit(200);
	const keys = [...new Set(rows.map((row) => row.toKey))];
	const visible = await visibleKeys(db, at.workspaceId, at.userId, keys);
	return keys.filter((k) => visible.has(k)).flatMap((k) => refOfEntityKey(k) ?? []);
}

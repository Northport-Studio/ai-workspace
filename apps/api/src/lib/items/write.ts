/**
 * Making an item directly on the `item` table (plan W, W2): a number from the project's counter (`numbers.ts`), the
 * derived status filled in (`status.ts`), `item.created` on `project:<id>`. Items made this way have no container or
 * task behind them; the old /v1/containers routes keep making theirs (and dual-write, DM12).
 */
import { itemKey } from "@yard/shared/item";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { item, project } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { publishProject } from "../realtime.ts";
import { allocateItemNumber } from "./numbers.ts";
import { itemStatusOf } from "./status.ts";

export type ItemRow = typeof item.$inferSelect;
export type NewItem = Omit<typeof item.$inferInsert, "id" | "orgId" | "projectId" | "number" | "createdAt" | "updatedAt">;

export interface ItemWriteDeps {
	db: Db;
	broker: Pick<Broker, "publish">;
}


export async function projectKeyOf(db: Db, projectId: string): Promise<string | null> {
	const [p] = await db.select({ key: project.key }).from(project).where(eq(project.id, projectId));
	return p?.key ?? null;
}

/**
 * Who a new item is for when its maker named nobody: a person making it themself (signed in, not through an API key)
 * gets it. An assignee they did name is kept, `null` (nobody) included.
 */
export function assigneeOfNew(auth: { user: { id: string }; apiKey?: unknown }, named: { assigneeUserId?: string | null; assigneeAgentId?: string | null } = {}): { assigneeUserId?: string | null } {
	if (named.assigneeUserId !== undefined) return { assigneeUserId: named.assigneeUserId };
	return auth.apiKey || named.assigneeAgentId ? {} : { assigneeUserId: auth.user.id };
}

export async function createItem(deps: ItemWriteDeps, scope: { orgId: string; projectId: string }, values: NewItem, toDto: (row: ItemRow, key: string) => unknown = (row) => ({ id: row.id })): Promise<{ row: ItemRow; key: string }> {
	const { db } = deps;
	const number = await allocateItemNumber(db, scope.projectId);
	const key = itemKey(await projectKeyOf(db, scope.projectId), number);
	const [inserted] = await db
		.insert(item)
		.values({ ...values, orgId: scope.orgId, projectId: scope.projectId, number, bundlePath: `.yard/items/${key}.item`, unstarted: values.unstarted ?? true })
		.returning();
	const derived = await itemStatusOf(db, inserted!);
	const [row] = await db.update(item).set({ derivedStatus: derived.status, derivedReason: derived.reason }).where(eq(item.id, inserted!.id)).returning();
	publishProject(deps.broker, scope.projectId, "item.created", { projectId: scope.projectId, itemId: row!.id, key, item: toDto(row!, key) });
	return { row: row!, key };
}

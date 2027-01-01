/**
 * Items (plan D, DM11–DM13): the rows, their numbers, their derived status, and the dual-write from containers and
 * tasks. Routes (sub-plan W) build on these.
 */
import { itemKey } from "@yard/shared/item";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { project } from "../../db/schema/index.ts";
import { publishProject } from "../realtime.ts";
import { type ItemStatusDeps, refreshItemStatus } from "./status.ts";
import { syncItem } from "./sync.ts";

export { itemFromLegacy, type LegacyItemFields } from "./legacy.ts";
export { allocateItemNumber, bumpItemSeq } from "./numbers.ts";
export { type ResolvedItem, resolveItem } from "./resolve.ts";
export { type ItemStatusDeps, itemStatusInput, itemStatusOf, publishItemMoved, refreshItemStatus, refreshItemStatusOfChat, refreshItemStatusOfContainers } from "./status.ts";
export { fillItemRefs, itemIdsOfContainers, type SyncResult, syncChildItems, syncContainerItem, syncItem, syncTaskItem } from "./sync.ts";

/**
 * The dual-write step every container and task writer calls after its own write: the item follows, its status is
 * derived again, and the project topic hears of it. Never throws: the old row is the one of record until the switch
 * (DM44), so a failure here is logged and the next write (or the `item-merge` job) catches up.
 */
export async function itemFollows(given: { db: Db; broker?: ItemStatusDeps["broker"] }, ref: { containerId?: string | null; taskId?: string | null }): Promise<string | null> {
	// Writers with only a database (the plan's task functions) still keep the item; the topic hears of it from the next write that has a broker.
	const deps: ItemStatusDeps = { db: given.db, broker: given.broker ?? { publish: () => {} } };
	try {
		const synced = await syncItem(deps.db, ref);
		if (!synced) return null;
		// A new item is announced with its status: no separate move.
		await refreshItemStatus(deps, synced.itemId, { quiet: synced.created });
		const key = itemKey(await projectKey(deps.db, synced.projectId), synced.number);
		if (synced.created) publishProject(deps.broker, synced.projectId, "item.created", { projectId: synced.projectId, itemId: synced.itemId, key, item: null });
		else publishProject(deps.broker, synced.projectId, "item.changed", { projectId: synced.projectId, itemId: synced.itemId, key, changed: [] });
		if (synced.mergedFrom) publishProject(deps.broker, synced.projectId, "item.deleted", { projectId: synced.projectId, itemId: synced.mergedFrom, key, movedTo: synced.itemId });
		return synced.itemId;
	} catch (err) {
		console.error(JSON.stringify({ tag: "item_dual_write_failed", ...ref, error: String(err) }));
		return null;
	}
}

async function projectKey(db: Db, projectId: string): Promise<string | null> {
	const [p] = await db.select({ key: project.key }).from(project).where(eq(project.id, projectId));
	return p?.key ?? null;
}

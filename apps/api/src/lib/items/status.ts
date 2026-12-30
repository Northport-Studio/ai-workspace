/**
 * The derived item status (plan D, DM13): `deriveItemStatus` of the item, its legacy rows while they are
 * dual-written, its chats' queue and its open conflicts, kept on the row (`derived_status`, `derived_reason`) so lists
 * filter and group in SQL. A change goes out once, as `item.moved` on the project topic (F55).
 */
import { itemKey } from "@yard/shared/item";
import { type DerivedItemStatus, deriveItemStatus, type ItemQueueEntry, type ItemStatusInput } from "@yard/shared/item";
import { normalizeLifecycle, tryNormalize } from "@yard/shared/normalize";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { chat, chatQueue, container, item, itemQueue, itemRepo, project, task } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { publishProject } from "../realtime.ts";
import { onItemDone } from "../inbox/conditions.ts";

export interface ItemStatusDeps {
	db: Db;
	broker: Pick<Broker, "publish">;
}

type ItemRow = typeof item.$inferSelect;

/** What `deriveItemStatus` reads of one item, from the database. */
export async function itemStatusInput(db: Db, row: ItemRow): Promise<{ input: ItemStatusInput; queue: ItemQueueEntry[] }> {
	const [c] = row.containerId ? await db.select({ status: container.status, agentState: container.agentState, unstarted: container.unstarted }).from(container).where(eq(container.id, row.containerId)) : [];
	const [t] = row.taskId ? await db.select({ status: task.status }).from(task).where(eq(task.id, row.taskId)) : [];
	const chatOf = row.containerId ? or(eq(chat.itemId, row.id), eq(chat.containerId, row.containerId)) : eq(chat.itemId, row.id);
	const chatQueued = await db.select({ heldBy: chatQueue.heldBy }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(chatOf);
	// A Start work waiting in the project's queue (W4) is queued too; one waiting out a usage limit is held.
	const startQueued = await db.select({ heldUntil: itemQueue.heldUntil }).from(itemQueue).where(and(eq(itemQueue.itemId, row.id), eq(itemQueue.state, "pending")));
	const queue = [...chatQueued, ...startQueued.map((q) => ({ heldBy: q.heldUntil && q.heldUntil > new Date() ? "item_queue" : null }))];
	const repoOf = row.containerId ? or(eq(itemRepo.itemId, row.id), eq(itemRepo.containerId, row.containerId)) : eq(itemRepo.itemId, row.id);
	const [conflicts] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(itemRepo)
		.where(and(repoOf, sql`(${itemRepo.prMergeable} = 'conflicting' or jsonb_array_length(coalesce(${itemRepo.stats}->'conflicted', '[]'::jsonb)) > 0)`));
	const life = tryNormalize(normalizeLifecycle, row.lifecycle);
	return {
		input: {
			agentState: c?.agentState ?? row.agentState,
			status: row.status,
			statusOverride: row.statusOverride,
			containerStatus: c?.status ?? null,
			taskStatus: t?.status ?? null,
			lifecycle: life.ok ? life.value : null,
			planState: row.planState,
			openConflicts: conflicts?.n ?? 0,
			unstarted: c ? c.unstarted : row.unstarted,
		},
		queue,
	};
}

/** The item's derived status now (does not write it). */
export async function itemStatusOf(db: Db, row: ItemRow): Promise<DerivedItemStatus> {
	const { input, queue } = await itemStatusInput(db, row);
	return deriveItemStatus(input, queue, []);
}

/**
 * Derives and stores the status of an item and publishes `item.moved` when it changed. Returns the status, or null
 * when there is no such item. Safe to call as often as anything changes: an unchanged status writes nothing.
 */
export async function refreshItemStatus(deps: ItemStatusDeps, itemId: string, options: { quiet?: boolean } = {}): Promise<DerivedItemStatus | null> {
	let [row] = await deps.db.select().from(item).where(eq(item.id, itemId));
	if (!row) return null;
	row = await planWaits(deps.db, row);
	const derived = await itemStatusOf(deps.db, row);
	const [changed] = await deps.db
		.update(item)
		.set({ derivedStatus: derived.status, derivedReason: derived.reason })
		.where(and(eq(item.id, itemId), sql`(${item.derivedStatus} is distinct from ${derived.status} or ${item.derivedReason} is distinct from ${derived.reason})`))
		.returning({ projectId: item.projectId, number: item.number });
	if (changed && !options.quiet) await publishItemMoved(deps, changed.projectId, itemId, changed.number, derived.status);
	return derived;
}

/**
 * Plan first (W4): the spec turn ended and the spec waits as a draft, so the plan waits for a person's approval
 * (Needs you). Runs on every refresh; a plan already waiting, or one still being written, is left as it is.
 */
async function planWaits(db: Db, row: ItemRow): Promise<ItemRow> {
	if (row.planState !== "drafting" || !row.containerId) return row;
	const [c] = await db.select({ status: container.status, agentState: container.agentState, unstarted: container.unstarted }).from(container).where(eq(container.id, row.containerId));
	if (!c || c.unstarted || c.status !== "draft" || c.agentState === "running" || c.agentState === "background") return row;
	const [queued] = await db.select({ n: sql<number>`count(*)::int` }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(eq(chat.containerId, row.containerId));
	if ((queued?.n ?? 0) > 0) return row;
	const [next] = await db.update(item).set({ planState: "waiting_approval" }).where(and(eq(item.id, row.id), eq(item.planState, "drafting"))).returning();
	return next ?? row;
}

/** Refreshes the items of containers (a chat's queue changed, a container's agent moved). */
export async function refreshItemStatusOfContainers(deps: ItemStatusDeps, containerIds: string[]): Promise<void> {
	if (containerIds.length === 0) return;
	const rows = await deps.db.select({ id: item.id }).from(item).where(inArray(item.containerId, containerIds));
	for (const r of rows) await refreshItemStatus(deps, r.id);
}

/** Refreshes the item a chat belongs to: its `item_id`, else its container's item. */
export async function refreshItemStatusOfChat(deps: ItemStatusDeps, chatId: string): Promise<void> {
	const [c] = await deps.db.select({ itemId: chat.itemId, containerId: chat.containerId }).from(chat).where(eq(chat.id, chatId));
	if (c?.itemId) await refreshItemStatus(deps, c.itemId);
	else if (c?.containerId) await refreshItemStatusOfContainers(deps, [c.containerId]);
}

/** Where item events go: the project topic (F55). One place, so a new topic for items is one change. */
export async function publishItemMoved(deps: ItemStatusDeps, projectId: string, itemId: string, number: number, status: string, manual?: { by: string; stored: string | null }): Promise<void> {
	const [p] = await deps.db.select({ key: project.key }).from(project).where(eq(project.id, projectId));
	publishProject(deps.broker, projectId, "item.moved", { projectId, itemId, key: itemKey(p?.key ?? null, number), status, ...(manual ? { by: manual.by, stored: manual.stored } : {}) });
	// "Until FJB-212 is done" snoozes wake (W29).
	if (status === "done") await onItemDone(deps, itemId).catch(() => 0);
}

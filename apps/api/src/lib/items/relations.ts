/**
 * Item relations (sub-plan W 3.2, W3): typed links between two items of one org, also across projects. `blocks` with
 * `gates_merge` makes the blocked item's merge wait until the blocking one is done (`mergeBlockers`). The caller checks
 * that the person may open both items; these functions only read and write rows.
 */
import type { ItemRelation, ItemRelationList } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { item, itemRelation } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { publishProject } from "../realtime.ts";
import { projectKeys } from "./query.ts";

export type ItemRelationRow = typeof itemRelation.$inferSelect;

const dto = (r: ItemRelationRow, toKey: string): ItemRelation => ({ id: r.id, fromItemId: r.fromItemId, toItemId: r.toItemId, toKey, kind: r.kind, gatesMerge: r.gatesMerge, createdAt: r.createdAt.toISOString() });

async function keysOf(db: Db, ids: string[]): Promise<Map<string, { key: string; projectId: string }>> {
	if (ids.length === 0) return new Map();
	const rows = await db.select({ id: item.id, projectId: item.projectId, number: item.number }).from(item).where(inArray(item.id, [...new Set(ids)]));
	const keys = await projectKeys(db, rows.map((r) => r.projectId));
	return new Map(rows.map((r) => [r.id, { key: itemKey(keys.get(r.projectId) ?? null, r.number), projectId: r.projectId }]));
}

/**
 * The item's relations both ways. `canSee(projectId)` filters out relations to items in projects the caller cannot
 * open: those stay in the database but are not shown (not even as a key).
 */
export async function listRelations(db: Db, itemId: string, canSee: (projectId: string) => Promise<boolean>): Promise<ItemRelationList> {
	const rows = await db.select().from(itemRelation).where(or(eq(itemRelation.fromItemId, itemId), eq(itemRelation.toItemId, itemId)));
	const keys = await keysOf(db, rows.flatMap((r) => [r.fromItemId, r.toItemId]));
	const seen = new Map<string, boolean>();
	const visible = async (id: string) => {
		const k = keys.get(id);
		if (!k) return false;
		if (!seen.has(k.projectId)) seen.set(k.projectId, await canSee(k.projectId));
		return seen.get(k.projectId)!;
	};
	const out: ItemRelationList = { outgoing: [], incoming: [] };
	for (const r of rows) {
		if (r.fromItemId === itemId && (await visible(r.toItemId))) out.outgoing.push(dto(r, keys.get(r.toItemId)!.key));
		else if (r.toItemId === itemId && (await visible(r.fromItemId))) out.incoming.push({ ...dto(r, keys.get(r.toItemId)!.key), fromKey: keys.get(r.fromItemId)!.key });
	}
	return out;
}

/** Adds a relation (the same one twice is the one row); announces `item.relation` on both items' projects. */
export async function addRelation(deps: { db: Db; broker: Pick<Broker, "publish"> }, from: { id: string; orgId: string; projectId: string }, to: { id: string; projectId: string }, kind: ItemRelationRow["kind"], gatesMerge: boolean, by: string): Promise<ItemRelation> {
	const [made] = await deps.db.insert(itemRelation).values({ orgId: from.orgId, fromItemId: from.id, toItemId: to.id, kind, gatesMerge: kind === "blocks" ? gatesMerge : false, createdBy: by }).onConflictDoNothing().returning();
	const row = made ?? (await deps.db.select().from(itemRelation).where(and(eq(itemRelation.fromItemId, from.id), eq(itemRelation.toItemId, to.id), eq(itemRelation.kind, kind))))[0]!;
	announce(deps.broker, [from, to]);
	const key = (await keysOf(deps.db, [to.id])).get(to.id)?.key ?? "";
	return dto(row, key);
}

export async function removeRelation(deps: { db: Db; broker: Pick<Broker, "publish"> }, row: ItemRelationRow): Promise<void> {
	await deps.db.delete(itemRelation).where(eq(itemRelation.id, row.id));
	const ends = await deps.db.select({ id: item.id, projectId: item.projectId }).from(item).where(inArray(item.id, [row.fromItemId, row.toItemId]));
	announce(deps.broker, ends);
}

function announce(broker: Pick<Broker, "publish">, items: { id: string; projectId: string }[]): void {
	for (const i of items) publishProject(broker, i.projectId, "item.relation", { projectId: i.projectId, itemId: i.id });
}

/** Items that block this one's merge and are not done yet (`blocks` with `gates_merge`, the blocker not done). */
export async function mergeBlockers(db: Db, itemId: string): Promise<{ id: string; key: string }[]> {
	const rows = await db
		.select({ id: item.id, projectId: item.projectId, number: item.number })
		.from(itemRelation)
		.innerJoin(item, eq(item.id, itemRelation.fromItemId))
		.where(and(eq(itemRelation.toItemId, itemId), eq(itemRelation.kind, "blocks"), eq(itemRelation.gatesMerge, true), ne(item.derivedStatus, "done"), isNull(item.deletedAt)));
	const keys = await projectKeys(db, rows.map((r) => r.projectId));
	return rows.map((r) => ({ id: r.id, key: itemKey(keys.get(r.projectId) ?? null, r.number) }));
}

/**
 * What holds a container's merge (W16): the open blockers of the items it does the work of, in any project. Merging by
 * hand answers 409 `merge_blocked` while there are any; the merge queue waits for them.
 */
export async function containerMergeBlockers(db: Db, containerId: string): Promise<{ id: string; key: string }[]> {
	const items = await db.select({ id: item.id }).from(item).where(and(eq(item.containerId, containerId), isNull(item.deletedAt)));
	const seen = new Map<string, { id: string; key: string }>();
	for (const it of items) for (const b of await mergeBlockers(db, it.id)) seen.set(b.id, b);
	return [...seen.values()];
}

/** The 409 a merge by hand answers while blockers are open. */
export const mergeBlockedLine = (blockers: { key: string }[]): string =>
	`The merge waits for ${blockers.map((b) => b.key).join(", ")} to be done: ${blockers.length === 1 ? "it blocks" : "they block"} this merge.`;

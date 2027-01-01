/** A person's pins (plan W, W5): their own, per org, in their order. Nobody else reads or changes them. */
import { notFound } from "@yard/shared";
import type { Pin } from "@yard/shared/contract";
import { and, asc, eq, max } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { pin } from "../../db/schema/index.ts";

export type PinRow = typeof pin.$inferSelect;

export const pinDto = (r: PinRow): Pin => ({ id: r.id, orgId: r.orgId, projectId: r.projectId, entityKey: r.entityKey, position: r.position, createdAt: r.createdAt.toISOString() });

export async function listPins(db: Db, orgId: string, userId: string): Promise<Pin[]> {
	const rows = await db.select().from(pin).where(and(eq(pin.orgId, orgId), eq(pin.userId, userId))).orderBy(asc(pin.position), asc(pin.createdAt));
	return rows.map(pinDto);
}

/** Pinning what is already pinned returns the existing pin. */
export async function addPin(db: Db, orgId: string, userId: string, entityKey: string, projectId: string | null): Promise<Pin> {
	const [existing] = await db.select().from(pin).where(and(eq(pin.userId, userId), eq(pin.entityKey, entityKey)));
	if (existing) return pinDto(existing);
	const [{ top } = { top: null }] = await db.select({ top: max(pin.position) }).from(pin).where(and(eq(pin.orgId, orgId), eq(pin.userId, userId)));
	const [row] = await db
		.insert(pin)
		.values({ orgId, userId, projectId, entityKey, position: (top ?? -1) + 1 })
		.onConflictDoNothing()
		.returning();
	if (row) return pinDto(row);
	const [raced] = await db.select().from(pin).where(and(eq(pin.userId, userId), eq(pin.entityKey, entityKey)));
	return pinDto(raced!);
}

/** The pin, if it is the caller's. */
export async function ownPin(db: Db, userId: string, pinId: string): Promise<PinRow> {
	const [row] = await db.select().from(pin).where(eq(pin.id, pinId));
	if (!row || row.userId !== userId) throw notFound("pin_not_found");
	return row;
}

export async function removePin(db: Db, row: PinRow): Promise<void> {
	await db.delete(pin).where(eq(pin.id, row.id));
}

/** `ids` first, in that order; the caller's other pins keep their order after them. Ids that are not theirs are ignored. */
export async function reorderPins(db: Db, orgId: string, userId: string, ids: string[]): Promise<Pin[]> {
	const rows = await db.select().from(pin).where(and(eq(pin.orgId, orgId), eq(pin.userId, userId))).orderBy(asc(pin.position), asc(pin.createdAt));
	const byId = new Map(rows.map((r) => [r.id, r]));
	const first = [...new Set(ids)].filter((id) => byId.has(id));
	const order = [...first, ...rows.map((r) => r.id).filter((id) => !first.includes(id))];
	await db.transaction(async (tx) => {
		for (const [position, id] of order.entries()) if (byId.get(id)!.position !== position) await tx.update(pin).set({ position }).where(eq(pin.id, id));
	});
	return listPins(db, orgId, userId);
}

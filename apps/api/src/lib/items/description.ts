/**
 * An item's description (wave 21): its own document, apart from the spec, the report and the conversation, kept as
 * versions in `item_description`. The newest version is the description; `item.body` mirrors its text (Start work reads
 * it as the instructions, and a task-backed item's `task.body` is written too, so the dual-write sync keeps it). A body
 * written before versions existed (or by a path that only sets `item.body`) reads as version 0 and is saved as
 * version 1 before the first edit, so no earlier text is lost.
 */
import { RequestError } from "@yard/shared";
import type { ItemDescription } from "@yard/shared/contract";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { item, itemDescription, task, user } from "../../db/schema/index.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { resolveItem } from "./resolve.ts";
import type { ItemRow } from "./write.ts";

type VersionRow = { body: string; version: number; createdAt: Date; via: string | null; userId: string | null; userName: string | null };

const dto = (v: VersionRow): ItemDescription => ({
	body: v.body,
	version: v.version,
	updatedAt: v.createdAt.toISOString(),
	updatedBy: v.userId ? { id: v.userId, name: v.userName ?? "Someone" } : null,
	via: v.via,
});

const versionsOf = (db: Db, itemId: string, limit?: number) => {
	const q = db
		.select({ body: itemDescription.body, version: itemDescription.version, createdAt: itemDescription.createdAt, via: itemDescription.via, userId: user.id, userName: user.name })
		.from(itemDescription)
		.leftJoin(user, eq(user.id, itemDescription.authorUserId))
		.where(eq(itemDescription.itemId, itemId))
		.orderBy(desc(itemDescription.version));
	return limit ? q.limit(limit) : q;
};

/** A body that has no version row yet: version 0, by whoever made the item. */
const unversioned = (row: ItemRow): VersionRow | null => (row.body?.trim() ? { body: row.body, version: 0, createdAt: row.createdAt, via: "create", userId: row.createdBy, userName: null } : null);

/** The item's description now, or null when it has none. */
export async function readDescription(db: Db, row: ItemRow): Promise<ItemDescription | null> {
	const [latest] = await versionsOf(db, row.id, 1);
	if (latest) return latest.body.trim() ? dto(latest) : null;
	const old = unversioned(row);
	if (!old) return null;
	const [who] = old.userId ? await db.select({ name: user.name }).from(user).where(eq(user.id, old.userId)) : [];
	return dto({ ...old, userName: who?.name ?? null });
}

/** Every saved version, newest first (with the unversioned body as version 0 when nothing was saved yet). */
export async function descriptionVersions(db: Db, row: ItemRow): Promise<ItemDescription[]> {
	const rows = await versionsOf(db, row.id);
	if (rows.length) return rows.map(dto);
	const current = await readDescription(db, row);
	return current ? [current] : [];
}

/**
 * Saves `body` as the next version. `base` is the version the editor started from: when a newer one was saved
 * meanwhile the save is refused (409 `description_conflict`) so nobody's text is written over unseen. The same text
 * again saves nothing. Returns the item row as it is now.
 */
export async function writeDescription(db: Db, row: ItemRow, edit: { body: string; base?: number; userId: string; via: string }): Promise<{ row: ItemRow; changed: boolean }> {
	return db.transaction(async (tx) => {
		// One writer at a time per item: the row lock orders concurrent saves, so versions never collide.
		const [locked] = await tx.select().from(item).where(eq(item.id, row.id)).for("update");
		const now = locked ?? row;
		const [latest] = await tx.select({ version: itemDescription.version, body: itemDescription.body }).from(itemDescription).where(eq(itemDescription.itemId, row.id)).orderBy(desc(itemDescription.version)).limit(1);
		const current = latest ?? (now.body?.trim() ? { version: 0, body: now.body } : null);
		const version = current?.version ?? 0;
		if (edit.base !== undefined && edit.base !== version) throw new RequestError(409, "description_conflict", "The description changed since you opened it: reload to see the newer text.");
		if ((current?.body ?? "") === edit.body) return { row: now, changed: false };
		let next = version + 1;
		// The body written before versions existed is kept as version 1.
		if (!latest && current) {
			await tx.insert(itemDescription).values({ itemId: row.id, version: 1, body: current.body, authorUserId: now.createdBy, via: "create", createdAt: now.createdAt });
			next = 2;
		}
		await tx.insert(itemDescription).values({ itemId: row.id, version: next, body: edit.body, authorUserId: edit.userId, via: edit.via });
		const body = edit.body.trim() ? edit.body : null;
		const [updated] = await tx.update(item).set({ body, updatedAt: new Date() }).where(eq(item.id, row.id)).returning();
		if (now.taskId) await tx.update(task).set({ body }).where(eq(task.id, now.taskId));
		return { row: updated!, changed: true };
	});
}

/** The longest description an agent is sent inline; longer ones are cut, with `yard item show` named for the rest. */
export const DESCRIPTION_INLINE_MAX = 6000;

/**
 * The items among `refs` (`item:SHED-41`, the Ask panel's "Looking at") with their descriptions, for an agent's
 * context: only items in projects `userId` may open (at most 5).
 */
export async function describedItems(db: Db, orgId: string, userId: string, refs: readonly string[]): Promise<{ key: string; title: string; description: string | null }[]> {
	const out: { key: string; title: string; description: string | null }[] = [];
	for (const ref of refs) {
		if (!ref.startsWith("item:") || out.length >= 5) continue;
		const key = ref.slice("item:".length);
		const found = await resolveItem(db, orgId, key);
		if (!found || !(await workspaceAccess(db, userId, found.projectId))) continue;
		const [row] = await db.select().from(item).where(eq(item.id, found.id));
		if (!row || row.deletedAt) continue;
		const d = await readDescription(db, row);
		const text = d?.body.trim() ?? null;
		out.push({ key, title: row.title, description: text && text.length > DESCRIPTION_INLINE_MAX ? `${text.slice(0, DESCRIPTION_INLINE_MAX)}\n…(cut: \`yard item show ${key}\` prints all of it)` : text });
	}
	return out;
}

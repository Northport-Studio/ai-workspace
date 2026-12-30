/**
 * A person's copy of a thread (plan W, W27): read, archive, snooze, folder, delete. Acting on a shared thread one has
 * no copy of yet (seen through the project or org) makes the copy first, reason `subscribed`.
 */
import { RequestError } from "@yard/shared";
import type { InboxBulk, Snooze } from "@yard/shared/contract";
import { and, eq, isNull, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { inboxEntry, inboxFolder, inboxThread } from "../../db/schema/index.ts";
import type { EntryRow, ThreadRow } from "./query.ts";
import { cancelScheduledSends } from "./conditions.ts";

export type EntryAction = InboxBulk["action"];
export interface EntryChange {
	action: EntryAction;
	snooze?: Snooze;
	folderId?: string | null;
	status?: ThreadRow["status"];
}

export async function ensureEntry(db: Db, thread: ThreadRow, userId: string): Promise<EntryRow> {
	const [row] = await db.insert(inboxEntry).values({ threadId: thread.id, userId, reason: "subscribed" }).onConflictDoUpdate({ target: [inboxEntry.threadId, inboxEntry.userId], set: { deletedAt: null } }).returning();
	return row!;
}

/** A folder the caller may file into: their own or a shared one of the org. */
export async function checkFolder(db: Db, orgId: string, userId: string, folderId: string | null | undefined): Promise<string | null> {
	if (!folderId) return null;
	const [f] = await db
		.select({ id: inboxFolder.id })
		.from(inboxFolder)
		.where(and(eq(inboxFolder.id, folderId), eq(inboxFolder.orgId, orgId), or(isNull(inboxFolder.userId), eq(inboxFolder.userId, userId))));
	if (!f) throw new RequestError(404, "folder_not_found", "No such folder.");
	return f.id;
}

/** Applies one change to the caller's copy (or, for `status`, to the thread). Returns the new copy. */
export async function changeEntry(db: Db, thread: ThreadRow, userId: string, change: EntryChange, now = new Date()): Promise<{ entry: EntryRow | null; thread: ThreadRow }> {
	if (change.action === "status") {
		if (!change.status) throw new RequestError(400, "status_required", "Give the status.");
		const [t] = await db.update(inboxThread).set({ status: change.status, updatedAt: now }).where(eq(inboxThread.id, thread.id)).returning();
		const [e] = await db.select().from(inboxEntry).where(and(eq(inboxEntry.threadId, thread.id), eq(inboxEntry.userId, userId)));
		return { entry: e && !e.deletedAt ? e : null, thread: t! };
	}
	await ensureEntry(db, thread, userId);
	let set: Partial<EntryRow>;
	switch (change.action) {
		case "read":
			set = { readAt: now };
			break;
		case "unread":
			set = { readAt: null };
			break;
		case "archive":
			set = { archivedAt: now, readAt: now };
			// Replies this person scheduled in the thread are cancelled with it (W29).
			await cancelScheduledSends(db, thread.id, userId, now);
			break;
		case "unarchive":
			set = { archivedAt: null };
			break;
		case "snooze": {
			if (!change.snooze) throw new RequestError(400, "snooze_required", "Give a time or a condition.");
			const until = change.snooze.until ? new Date(change.snooze.until) : null;
			if (until && until <= now) throw new RequestError(400, "snooze_past", "Snooze until a later time.");
			const condition = change.snooze.condition ?? null;
			set = { snoozedUntil: until, snoozeCondition: condition && condition.kind === "reply_from" ? { kind: "reply_from", userId: condition.userId, address: condition.address } : condition };
			break;
		}
		case "unsnooze":
			set = { snoozedUntil: null, snoozeCondition: null };
			break;
		case "folder":
			set = { folderId: await checkFolder(db, thread.orgId, userId, change.folderId) };
			break;
		case "delete":
			set = { deletedAt: now };
			break;
	}
	const [e] = await db
		.update(inboxEntry)
		.set(set)
		.where(and(eq(inboxEntry.threadId, thread.id), eq(inboxEntry.userId, userId)))
		.returning();
	return { entry: e!.deletedAt ? null : e!, thread };
}

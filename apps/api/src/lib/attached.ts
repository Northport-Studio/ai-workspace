/**
 * Things attached by hand to another thing: `entity_link` rows of relation `attached`, whose origin is the thing
 * they are attached to (so detaching never touches what a doc or a message links). The Linked panel's Attach writes
 * them, and so do `core.task.attach|detach` for a ticket's context. Both ends must be ones the person may open.
 */
import { notFound, RequestError } from "@yard/shared";
import { kindOfKey } from "@yard/shared/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { entityLink, feedbackEntry, searchDocument } from "../db/schema/index.ts";
import type { Broker } from "../ws/broker.ts";
import { visibleKeys } from "./links.ts";
import { mirrorAttached } from "./objects.ts";

type LinkRow = typeof entityLink.$inferSelect;

/** One attached thing as the `Attached` component lists it. */
export interface AttachedItem {
	ref: string;
	kind: string;
	label: string;
	addedBy: string | null;
	addedAt: string;
}

interface At {
	workspaceId: string;
	userId: string;
}

/** Where uploads are kept with a short id in front of the name (`uploads/sj69szg7-tags.csv`). */
const UPLOAD_NAME = /^(?:uploads|\.yard\/attachments)\/(?:.*\/)?[0-9a-z]{8}-(.+)$/;

/** The name of a thing nothing else names: a file's name as it was uploaded, else what follows the key's kind. */
export function fallbackLabel(key: string): string {
	const id = key.slice(key.indexOf(":") + 1);
	const kind = key.slice(0, key.indexOf(":"));
	if (kind !== "file" && kind !== "upload") return id;
	return UPLOAD_NAME.exec(id)?.[1] ?? id.split("/").pop() ?? id;
}

/**
 * Attaches each of `things` to `to`, in order; attaching one again keeps one row. Refused whole (404) when the
 * person may not open `to` or any of `things`, so a forged key learns nothing.
 */
export async function attachThings(db: Db, broker: Broker, at: At, to: string, things: string[]): Promise<LinkRow[]> {
	const keys = [...new Set(things)];
	if (keys.includes(to)) throw new RequestError(400, "same_thing", "A thing cannot be attached to itself.");
	const visible = await visibleKeys(db, at.workspaceId, at.userId, [to, ...keys]);
	if (![to, ...keys].every((key) => visible.has(key))) throw notFound("not_found");
	if (!keys.length) return [];
	const rows = await db
		.insert(entityLink)
		.values(keys.map((thing) => ({ workspaceId: at.workspaceId, fromKey: to, fromKind: kindOfKey(to), toKey: thing, toKind: kindOfKey(thing), relation: "attached" as const, originKey: to, createdBy: at.userId })))
		.onConflictDoUpdate({ target: [entityLink.workspaceId, entityLink.fromKey, entityLink.toKey, entityLink.relation, entityLink.originKey], set: { createdBy: at.userId } })
		.returning();
	broker.publish(`ws:${at.workspaceId}`, "link.changed", { keys: [to, ...keys] });
	await mirrorAttached(db, at.workspaceId, to, keys, true, at.userId);
	return rows;
}

/** Detaches `thing` from `to`; false when it was not attached. Only the person who may open both ends may. */
export async function detachThing(db: Db, broker: Broker, at: At, to: string, thing: string): Promise<boolean> {
	const visible = await visibleKeys(db, at.workspaceId, at.userId, [to, thing]);
	if (!visible.has(to) || !visible.has(thing)) throw notFound("not_found");
	const gone = await db
		.delete(entityLink)
		.where(and(eq(entityLink.workspaceId, at.workspaceId), eq(entityLink.fromKey, to), eq(entityLink.toKey, thing), eq(entityLink.relation, "attached")))
		.returning({ id: entityLink.id });
	if (gone.length) broker.publish(`ws:${at.workspaceId}`, "link.changed", { keys: [to, thing] });
	if (gone.length) await mirrorAttached(db, at.workspaceId, to, [thing], false, at.userId);
	return gone.length > 0;
}

/**
 * What is attached to each of `keys`, in the order it was attached, as `userId` may open it. A label is the thing's
 * title in the search index, else its id (a file's path, a link's address).
 */
export async function attachedItems(db: Db, at: At, keys: string[]): Promise<Map<string, AttachedItem[]>> {
	const out = new Map<string, AttachedItem[]>();
	if (!keys.length) return out;
	const rows = await db
		.select()
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, at.workspaceId), inArray(entityLink.fromKey, keys), eq(entityLink.relation, "attached")))
		.orderBy(asc(entityLink.createdAt))
		.limit(2000);
	const things = [...new Set(rows.map((row) => row.toKey))];
	if (!things.length) return out;
	const visible = await visibleKeys(db, at.workspaceId, at.userId, things);
	const shown = rows.filter((row) => visible.has(row.toKey));
	const titled = shown.length
		? await db
				.select({ key: searchDocument.entityKey, title: searchDocument.title })
				.from(searchDocument)
				.where(and(eq(searchDocument.workspaceId, at.workspaceId), inArray(searchDocument.entityKey, [...new Set(shown.map((row) => row.toKey))])))
		: [];
	const titles = new Map(titled.filter((row) => row.title).map((row) => [row.key, row.title]));
	// Feedback is not searched: its entries' own titles.
	const feedback = [...new Set(shown.map((row) => row.toKey))].filter((key) => key.startsWith("feedback:") && !titles.has(key)).map((key) => key.slice("feedback:".length));
	if (feedback.length) {
		const entries = await db
			.select({ id: feedbackEntry.id, title: feedbackEntry.title })
			.from(feedbackEntry)
			.where(and(eq(feedbackEntry.workspaceId, at.workspaceId), inArray(feedbackEntry.id, feedback)));
		for (const entry of entries) if (entry.title) titles.set(`feedback:${entry.id}`, entry.title);
	}
	for (const row of shown) {
		const label = (titles.get(row.toKey) ?? fallbackLabel(row.toKey)).slice(0, 300);
		out.set(row.fromKey, [...(out.get(row.fromKey) ?? []), { ref: row.toKey, kind: row.toKind, label, addedBy: row.createdBy, addedAt: row.createdAt.toISOString() }]);
	}
	return out;
}

/** The text of docs by id, from their search rows (written once a doc's writing pauses); a doc without one is left out. */
export async function docTexts(db: Db, workspaceId: string, docIds: string[]): Promise<Map<string, string>> {
	const ids = [...new Set(docIds)];
	if (!ids.length) return new Map();
	const rows = await db
		.select({ key: searchDocument.entityKey, body: searchDocument.body })
		.from(searchDocument)
		.where(and(eq(searchDocument.workspaceId, workspaceId), inArray(searchDocument.entityKey, ids.map((id) => `doc:${id}`))));
	return new Map(rows.filter((row) => row.body != null).map((row) => [row.key.slice("doc:".length), row.body!]));
}

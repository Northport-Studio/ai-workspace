import { isSubscribableKey, type SubscriptionReason, type UnreadItemDto } from "@yard/shared/contract";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { approvalRule, container, conversation, conversationMessage, entityActivity, entityLink, projectOrgId, searchDocument, subscription } from "../db/schema/index.ts";

/**
 * Unread state of what a person follows: docs, tasks and cycles they made, were mentioned in or subscribed to, and
 * their projects (owned, or contributed to). A thing is unread when its `entity_activity` is newer than the person's
 * `subscription.last_seen_at` and someone else (or an agent) made the change; mentions of them since count apart.
 * Conversations keep their own read state (`conversation_member.last_read_seq`).
 */

/** Records that a thing changed. With a `signature`, writing the same one again changes nothing (returns false). */
export async function noteActivity(db: Db, input: { workspaceId: string; key: string; by?: string | null; signature?: string | null; at?: Date }): Promise<boolean> {
	if (!isSubscribableKey(input.key)) return false;
	const at = input.at ?? new Date();
	const rows = await db
		.insert(entityActivity)
		.values({ workspaceId: input.workspaceId, entityKey: input.key, changedAt: at, changedBy: input.by ?? null, signature: input.signature ?? null })
		.onConflictDoUpdate({
			target: [entityActivity.workspaceId, entityActivity.entityKey],
			set: { changedAt: at, changedBy: input.by ?? null, signature: input.signature ?? null },
			...(input.signature != null ? { setWhere: sql`${entityActivity.signature} is distinct from ${input.signature}` } : {}),
		})
		.returning({ key: entityActivity.entityKey });
	return rows.length > 0;
}

/**
 * Follows a thing for a person (made it, mentioned in it). An existing row is kept as it is: an Unsubscribe holds,
 * and what they saw stays. `seen`: they know it as it is now (they made it).
 */
export async function follow(db: Db, input: { workspaceId: string; userId: string; key: string; reason: SubscriptionReason; seen?: boolean }): Promise<void> {
	if (!isSubscribableKey(input.key)) return;
	await db
		.insert(subscription)
		.values({ userId: input.userId, orgId: projectOrgId(input.workspaceId), workspaceId: input.workspaceId, entityKey: input.key, reason: input.reason, lastSeenAt: input.seen ? new Date() : null })
		.onConflictDoNothing();
}

/** The person's projects in a workspace: ones they made (owner), and ones they wrote in or have an approval rule on (contributor). */
export async function projectsOf(db: Db, workspaceId: string, userId: string): Promise<Map<string, SubscriptionReason>> {
	const out = new Map<string, SubscriptionReason>();
	const live = and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNull(container.closedAt));
	const owned = await db.select({ id: container.id }).from(container).where(and(live, eq(container.createdBy, userId)));
	for (const row of owned) out.set(`project:${row.id}`, "owner");
	const wrote = await db
		.selectDistinct({ id: container.id })
		.from(conversationMessage)
		.innerJoin(conversation, eq(conversation.id, conversationMessage.conversationId))
		.innerJoin(container, eq(container.id, conversation.containerId))
		.where(and(live, eq(conversation.kind, "project"), eq(conversationMessage.userId, userId), isNull(conversationMessage.deletedAt)));
	const ruled = await db
		.selectDistinct({ id: container.id })
		.from(approvalRule)
		.innerJoin(container, eq(container.id, approvalRule.containerId))
		.where(and(live, eq(approvalRule.forUserId, userId), isNull(approvalRule.revokedAt)));
	for (const row of [...wrote, ...ruled]) if (!out.has(`project:${row.id}`)) out.set(`project:${row.id}`, "contributor");
	return out;
}

/** What the person follows in a workspace, and what is new in each for them. Muted (unsubscribed) things are left out. */
export async function unreadFor(db: Db, workspaceId: string, userId: string): Promise<UnreadItemDto[]> {
	const rows = await db.select().from(subscription).where(and(eq(subscription.workspaceId, workspaceId), eq(subscription.userId, userId)));
	const followed = new Map<string, { reason: SubscriptionReason; seen: Date | null }>();
	const muted = new Set<string>();
	for (const row of rows) {
		if (row.muted) muted.add(row.entityKey);
		else followed.set(row.entityKey, { reason: row.reason, seen: row.lastSeenAt });
	}
	for (const [key, reason] of await projectsOf(db, workspaceId, userId)) if (!followed.has(key) && !muted.has(key)) followed.set(key, { reason, seen: null });
	// A project or task that is gone keeps its row until it is cleaned up, but is not listed.
	const projectIds = [...followed.keys()].filter((key) => key.startsWith("project:")).map((key) => key.slice("project:".length));
	if (projectIds.length) {
		const alive = new Set((await db.select({ id: container.id }).from(container).where(and(inArray(container.id, projectIds), isNull(container.deletedAt)))).map((row) => row.id));
		for (const id of projectIds) if (!alive.has(id)) followed.delete(`project:${id}`);
	}
	const keys = [...followed.keys()];
	if (!keys.length) return [];
	const titles = new Map((await db.select({ key: searchDocument.entityKey, title: searchDocument.title }).from(searchDocument).where(and(eq(searchDocument.workspaceId, workspaceId), inArray(searchDocument.entityKey, keys)))).map((row) => [row.key, row.title]));
	const activity = new Map((await db.select().from(entityActivity).where(and(eq(entityActivity.workspaceId, workspaceId), inArray(entityActivity.entityKey, keys)))).map((row) => [row.entityKey, row]));
	const mentionRows = await db
		.select({ from: entityLink.fromKey, at: entityLink.createdAt, by: entityLink.createdBy })
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, workspaceId), eq(entityLink.toKey, `person:${userId}`), inArray(entityLink.fromKey, keys)));
	const mentions = new Map<string, number>();
	for (const row of mentionRows) {
		const seen = followed.get(row.from)?.seen;
		if (row.by === userId || (seen && row.at <= seen)) continue;
		mentions.set(row.from, (mentions.get(row.from) ?? 0) + 1);
	}
	return keys.map((key) => {
		const { reason, seen } = followed.get(key)!;
		const act = activity.get(key);
		const changed = !!act && act.changedBy !== userId && (!seen || act.changedAt > seen);
		const count = mentions.get(key) ?? 0;
		return { key, title: titles.get(key) ?? "", reason, unread: changed || count > 0, mentions: count, changedAt: act?.changedAt.toISOString() ?? null };
	});
}

/**
 * Marks a thing read for the person: only their own row. A project of theirs gets its row on first sight; anything
 * else they do not follow is left alone (opening a doc does not subscribe to it). Returns whether anything changed.
 */
export async function markSeen(db: Db, workspaceId: string, userId: string, key: string): Promise<boolean> {
	const now = new Date();
	const updated = await db
		.update(subscription)
		.set({ lastSeenAt: now })
		.where(and(eq(subscription.userId, userId), eq(subscription.entityKey, key), eq(subscription.workspaceId, workspaceId)))
		.returning({ key: subscription.entityKey });
	if (updated.length) return true;
	if (!key.startsWith("project:")) return false;
	const reason = (await projectsOf(db, workspaceId, userId)).get(key);
	if (!reason) return false;
	await db.insert(subscription).values({ userId, orgId: projectOrgId(workspaceId), workspaceId, entityKey: key, reason, lastSeenAt: now }).onConflictDoUpdate({ target: [subscription.userId, subscription.entityKey], set: { lastSeenAt: now } });
	return true;
}

/** The person's subscription to one thing, as its Linked panel shows it. */
export async function subscriptionOf(db: Db, workspaceId: string, userId: string, key: string): Promise<{ key: string; subscribed: boolean; reason: SubscriptionReason | null }> {
	const [row] = await db.select().from(subscription).where(and(eq(subscription.userId, userId), eq(subscription.entityKey, key), eq(subscription.workspaceId, workspaceId)));
	if (row) return { key, subscribed: !row.muted, reason: row.reason };
	const project = key.startsWith("project:") ? (await projectsOf(db, workspaceId, userId)).get(key) : undefined;
	return { key, subscribed: !!project, reason: project ?? null };
}

/** Subscribe (`on`) or Unsubscribe: an unsubscribe is kept as a muted row, so being mentioned again does not undo it. */
export async function setSubscribed(db: Db, workspaceId: string, userId: string, key: string, on: boolean): Promise<void> {
	await db
		.insert(subscription)
		.values({ userId, orgId: projectOrgId(workspaceId), workspaceId, entityKey: key, reason: "subscribed", lastSeenAt: new Date(), muted: !on })
		.onConflictDoUpdate({ target: [subscription.userId, subscription.entityKey], set: { muted: !on }, setWhere: eq(subscription.workspaceId, workspaceId) });
}

/**
 * A project's state, as news for its people: it settling (waiting for an answer, ready, done, failed) is a change;
 * while it works nothing is new yet, and the same state settling again after work is news again.
 */
export async function noteProjectState(db: Db, row: { id: string; workspaceId: string; status: string; agentState: string }): Promise<boolean> {
	const key = `project:${row.id}`;
	if (row.status === "creating" || row.agentState === "running" || row.agentState === "background") {
		await db.update(entityActivity).set({ signature: "working" }).where(and(eq(entityActivity.workspaceId, row.workspaceId), eq(entityActivity.entityKey, key)));
		return false;
	}
	return noteActivity(db, { workspaceId: row.workspaceId, key, by: null, signature: `${row.status}|${row.agentState}` });
}

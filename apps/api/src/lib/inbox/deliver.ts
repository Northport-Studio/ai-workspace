/**
 * Putting things in inboxes (plan W, W27). `deliver` is what every source calls (agents asking, mentions, reviews,
 * CI, automations, client mail): it finds the open thread with the same `subjectKey` (or makes one), adds the
 * message or event line, and gives each recipient a copy, unread again and out of the archive. `settle` marks what
 * a thread asked for as done by anyone. Each person hears `inbox.entry` on their own topic.
 */
import type { InboxOfferRow, InboxRuleActions } from "../../db/schema/inbox.ts";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { inboxEntry, inboxMessage, inboxThread } from "../../db/schema/index.ts";
import type { Broker } from "../../ws/broker.ts";
import { publishUsers } from "../realtime.ts";
import { threadDto, type EntryRow, type ThreadRow } from "./query.ts";

export interface InboxDeps {
	db: Db;
	broker: Pick<Broker, "publish">;
}

export type Recipient = { userId: string; reason: EntryRow["reason"] };

export interface Delivery {
	orgId: string;
	projectId?: string | null;
	source: ThreadRow["source"];
	sourceRef?: string | null;
	sourceId?: string | null;
	subject: string;
	preview?: string;
	audience?: ThreadRow["audience"];
	recipients: Recipient[];
	offers?: InboxOfferRow[];
	aboutItemId?: string | null;
	ownerId?: string | null;
	/** Dedupe/settle key: a second delivery with the same key goes into the open thread. */
	subjectKey?: string | null;
	/** Join this thread instead of looking one up (mail threading found it). */
	threadId?: string | null;
	status?: ThreadRow["status"];
	labels?: string[];
	replyDueAt?: Date | null;
	message?: Omit<typeof inboxMessage.$inferInsert, "threadId" | "id">;
	/** A rule's actions, already decided (mail). */
	rule?: InboxRuleActions & { folderId?: string | null };
}

const preview = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 240);

export async function deliver(deps: InboxDeps, d: Delivery, now = new Date()): Promise<{ thread: ThreadRow; created: boolean; messageId: string | null }> {
	const { db } = deps;
	const out = await db.transaction(async (tx) => {
		let thread: ThreadRow | undefined;
		if (d.threadId) [thread] = await tx.select().from(inboxThread).where(and(eq(inboxThread.id, d.threadId), eq(inboxThread.orgId, d.orgId)));
		else if (d.subjectKey) [thread] = await tx.select().from(inboxThread).where(and(eq(inboxThread.orgId, d.orgId), eq(inboxThread.subjectKey, d.subjectKey), isNull(inboxThread.settledAt)));
		const created = !thread;
		const text = d.preview ?? d.message?.bodyText ?? "";
		if (!thread) {
			[thread] = await tx
				.insert(inboxThread)
				.values({
					orgId: d.orgId,
					projectId: d.projectId ?? null,
					source: d.source,
					sourceRef: d.sourceRef ?? null,
					sourceId: d.sourceId ?? null,
					subject: d.subject.slice(0, 500),
					preview: preview(text),
					audience: d.audience ?? "person",
					offers: d.offers ?? [],
					aboutItemId: d.aboutItemId ?? null,
					ownerId: d.ownerId ?? null,
					subjectKey: d.subjectKey ?? null,
					status: d.status ?? "new",
					labels: d.labels ?? [],
					replyDueAt: d.replyDueAt ?? null,
					lastActivityAt: now,
				})
				.returning();
		} else {
			[thread] = await tx
				.update(inboxThread)
				.set({ lastActivityAt: now, preview: text ? preview(text) : thread.preview, ...(d.offers && { offers: d.offers }), ...(d.status && { status: d.status }), ...(d.labels?.length && { labels: [...new Set([...thread.labels, ...d.labels])] }), updatedAt: now })
				.where(eq(inboxThread.id, thread.id))
				.returning();
		}
		let messageId: string | null = null;
		if (d.message) {
			const [m] = await tx
				.insert(inboxMessage)
				.values({ ...d.message, threadId: thread!.id })
				.onConflictDoNothing()
				.returning({ id: inboxMessage.id });
			messageId = m?.id ?? null;
		}
		const recipients = d.rule?.skipInbox ? [] : uniqueRecipients(d.recipients);
		for (const r of recipients) {
			await tx
				.insert(inboxEntry)
				.values({ threadId: thread!.id, userId: r.userId, reason: r.reason, readAt: d.rule?.markRead ? now : null, folderId: d.rule?.folderId ?? null })
				.onConflictDoUpdate({ target: [inboxEntry.threadId, inboxEntry.userId], set: { readAt: d.rule?.markRead ? now : null, archivedAt: null, deletedAt: null } });
		}
		return { thread: thread!, created, messageId, recipients };
	});
	announce(deps, out.thread, out.recipients.map((r) => r.userId));
	return { thread: out.thread, created: out.created, messageId: out.messageId };
}

function uniqueRecipients(list: Recipient[]): Recipient[] {
	const seen = new Map<string, Recipient>();
	for (const r of list) if (!seen.has(r.userId)) seen.set(r.userId, r);
	return [...seen.values()];
}

/** Tells each person with a copy that the thread changed (`inbox.entry` with their own copy, `inbox.thread` to the rest). */
export async function announceThread(deps: InboxDeps, thread: ThreadRow, extra: string[] = []): Promise<void> {
	const entries = await deps.db.select({ userId: inboxEntry.userId }).from(inboxEntry).where(eq(inboxEntry.threadId, thread.id));
	announce(deps, thread, [...entries.map((e) => e.userId), ...extra]);
}

function announce(deps: InboxDeps, thread: ThreadRow, userIds: string[]): void {
	publishUsers(deps.broker, userIds, "inbox.entry", { orgId: thread.orgId, threadId: thread.id, entry: threadDto(thread, null) });
}

/** What a thread asked for was done (by anyone): every thread with the key is settled. */
export async function settle(deps: InboxDeps, orgId: string, subjectKey: string, now = new Date()): Promise<number> {
	const rows = await deps.db
		.update(inboxThread)
		.set({ settledAt: now, updatedAt: now })
		.where(and(eq(inboxThread.orgId, orgId), eq(inboxThread.subjectKey, subjectKey), isNull(inboxThread.settledAt)))
		.returning();
	for (const t of rows) await announceThread(deps, t);
	return rows.length;
}

/** A condition a snooze waited for happened: those copies wake (become unread, in the inbox). */
export async function wakeSnoozed(deps: InboxDeps, match: { kind: "item_done"; itemId: string } | { kind: "run_passed"; runId?: string; itemId?: string } | { kind: "reply_from"; threadId: string; userId?: string; address?: string }): Promise<number> {
	const cond =
		match.kind === "reply_from"
			? and(eq(inboxEntry.threadId, match.threadId), sql`${inboxEntry.snoozeCondition}->>'kind' = 'reply_from'`)
			: match.kind === "item_done"
				? sql`${inboxEntry.snoozeCondition}->>'kind' = 'item_done' and ${inboxEntry.snoozeCondition}->>'itemId' = ${match.itemId}`
				: sql`${inboxEntry.snoozeCondition}->>'kind' = 'run_passed' and (${inboxEntry.snoozeCondition}->>'runId' = ${match.runId ?? ""} or ${inboxEntry.snoozeCondition}->>'itemId' = ${match.itemId ?? ""})`;
	const rows = await deps.db.update(inboxEntry).set({ snoozeCondition: null, snoozedUntil: null, readAt: null }).where(cond).returning();
	const threads = rows.length ? await deps.db.select().from(inboxThread).where(inArray(inboxThread.id, [...new Set(rows.map((r) => r.threadId))])) : [];
	for (const t of threads) announce(deps, t, rows.filter((r) => r.threadId === t.id).map((r) => r.userId));
	return rows.length;
}

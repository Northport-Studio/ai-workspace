/**
 * Snooze conditions and scheduled or conditional sends (plan W, W29). Evaluated on the events that can meet them:
 * an item reaching Done (`onItemDone`), a run ending (`onRunEnded`: only a passing run wakes "until tests pass" and
 * sends "send when green"), a reply (`wakeSnoozed` reply_from, in mail ingest), and a minute timer (`tickInbox`) for
 * the time-based ones. A person archiving a thread cancels the replies they scheduled in it (`cancelScheduledSends`).
 */
import { and, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { inboxEntry, inboxMessage, inboxThread } from "../../db/schema/index.ts";
import type { Mailer } from "../email.ts";
import { publishUsers } from "../realtime.ts";
import { type InboxDeps, wakeSnoozed } from "./deliver.ts";
import { sendDueReplies } from "./mail/send.ts";
import { threadDto } from "./query.ts";

export type ConditionDeps = InboxDeps & { mailer?: Pick<Mailer, "send"> };

/** "Until FJB-212 is done". */
export async function onItemDone(deps: InboxDeps, itemId: string): Promise<number> {
	return wakeSnoozed(deps, { kind: "item_done", itemId });
}

/** A run ended: a passing one wakes "until tests pass" snoozes on it (or its item) and sends replies waiting for it. */
export async function onRunEnded(deps: ConditionDeps, run: { id: string; itemId: string | null; status: string }, now = new Date()): Promise<{ woke: number; sent: number }> {
	if (run.status !== "succeeded") return { woke: 0, sent: 0 };
	const woke = await wakeSnoozed(deps, { kind: "run_passed", runId: run.id, ...(run.itemId ? { itemId: run.itemId } : {}) });
	const sent = deps.mailer ? await sendDueReplies({ db: deps.db, mailer: deps.mailer }, now, { runIds: [run.id], itemIds: run.itemId ? [run.itemId] : [] }) : 0;
	return { woke, sent };
}

/** Snoozes whose time has come wake (unread, announced once); then replies whose time has come are sent. */
export async function tickInbox(deps: ConditionDeps, now = new Date()): Promise<{ woke: number; sent: number }> {
	const rows = await deps.db
		.update(inboxEntry)
		.set({ snoozedUntil: null, snoozeCondition: null, readAt: null })
		.where(and(isNotNull(inboxEntry.snoozedUntil), lte(inboxEntry.snoozedUntil, now), isNull(inboxEntry.deletedAt)))
		.returning();
	if (rows.length) {
		const threads = await deps.db.select().from(inboxThread).where(inArray(inboxThread.id, [...new Set(rows.map((r) => r.threadId))]));
		for (const t of threads)
			publishUsers(
				deps.broker,
				rows.filter((r) => r.threadId === t.id).map((r) => r.userId),
				"inbox.entry",
				{ orgId: t.orgId, threadId: t.id, entry: threadDto(t, null) },
			);
	}
	const sent = deps.mailer ? await sendDueReplies({ db: deps.db, mailer: deps.mailer }, now) : 0;
	return { woke: rows.length, sent };
}

/**
 * The thread was archived by `userId`: replies they wrote in it that still wait (a time or a condition) are
 * cancelled; the message stays, marked `event.cancelled`, and is never sent.
 */
export async function cancelScheduledSends(db: Db, threadId: string, userId: string, now = new Date()): Promise<number> {
	const rows = await db
		.update(inboxMessage)
		.set({ event: sql`coalesce(${inboxMessage.event}, '{}'::jsonb) || ${JSON.stringify({ cancelled: true, cancelledAt: now.toISOString() })}::jsonb` })
		.where(and(eq(inboxMessage.threadId, threadId), eq(inboxMessage.kind, "mail_out"), eq(inboxMessage.authorId, userId), isNull(inboxMessage.sentAt), sql`(${inboxMessage.scheduledSendAt} is not null or ${inboxMessage.sendCondition} is not null)`))
		.returning({ id: inboxMessage.id });
	return rows.length;
}

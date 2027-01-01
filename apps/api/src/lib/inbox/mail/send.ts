/**
 * Replies to client mail (plan W, W30), through the instance mailer (`lib/email.ts`, EMAIL_TRANSPORT): From is the
 * instance sender, Reply-To the source address tagged with the thread (`support+inb_…@domain`) so the answer comes
 * back into the same thread, In-Reply-To and References keep the client's mail program threading it. A reply can
 * wait for a time or for a run to pass (`scheduled_send_at`, `send_condition`); `sendDueReplies` sends what is due.
 */
import { newId } from "@yard/shared";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { inboxMessage, inboxSource, inboxThread } from "../../../db/schema/index.ts";
import type { Mailer } from "../../email.ts";
import type { MessageRow, ThreadRow } from "../query.ts";
import { replyAddress } from "./thread.ts";

export interface SendDeps {
	db: Db;
	mailer: Pick<Mailer, "send">;
}

export interface ReplyInput {
	body: string;
	to?: string[];
	cc?: string[];
	at?: Date | null;
	condition?: { kind: "run_passed"; runId?: string; itemId?: string } | null;
	authorId: string;
}

const domainOf = (address: string | null | undefined) => address?.split("@")[1] ?? "yard.local";

/** Writes the reply (and sends it now unless it waits). */
export async function reply(deps: SendDeps, thread: ThreadRow, input: ReplyInput, now = new Date()): Promise<MessageRow> {
	const { db } = deps;
	const source = thread.sourceId ? (await db.select().from(inboxSource).where(eq(inboxSource.id, thread.sourceId)))[0] : undefined;
	const history = await db.select().from(inboxMessage).where(and(eq(inboxMessage.threadId, thread.id), isNotNull(inboxMessage.messageId))).orderBy(desc(inboxMessage.createdAt));
	const lastIn = history.find((m) => m.kind === "mail_in");
	const to = input.to?.length ? input.to : lastIn?.fromAddr ? [lastIn.fromAddr] : [];
	const id = newId("ibm");
	const messageId = `${id}@${domainOf(source?.address)}`;
	const references = [...(lastIn?.references ?? []), ...(lastIn?.messageId ? [lastIn.messageId] : [])].slice(-20);
	const waits = (!!input.at && input.at > now) || !!input.condition;
	const subject = /^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`;
	const [row] = await db
		.insert(inboxMessage)
		.values({
			id,
			threadId: thread.id,
			kind: "mail_out",
			fromAddr: source?.address ?? null,
			toAddrs: to,
			ccAddrs: input.cc ?? [],
			subject,
			messageId,
			inReplyTo: lastIn?.messageId ?? null,
			references,
			bodyText: input.body,
			scheduledSendAt: input.at ?? null,
			sendCondition: input.condition ?? null,
			authorId: input.authorId,
		})
		.returning();
	if (!waits) return await sendNow(deps, thread, row!, source?.address ?? null, now);
	return row!;
}

async function sendNow(deps: SendDeps, thread: Pick<ThreadRow, "id">, message: MessageRow, sourceAddress: string | null, now: Date): Promise<MessageRow> {
	const headers: Record<string, string> = { "Message-ID": `<${message.messageId}>` };
	if (sourceAddress) headers["Reply-To"] = replyAddress(sourceAddress, thread.id);
	if (message.inReplyTo) headers["In-Reply-To"] = `<${message.inReplyTo}>`;
	if (message.references.length) headers.References = message.references.map((r) => `<${r}>`).join(" ");
	if (message.ccAddrs.length) headers.Cc = message.ccAddrs.join(", ");
	for (const to of [...message.toAddrs, ...message.ccAddrs]) await deps.mailer.send({ to, subject: message.subject ?? "", text: message.bodyText, headers, kind: "notify" });
	const [sent] = await deps.db.update(inboxMessage).set({ sentAt: now }).where(eq(inboxMessage.id, message.id)).returning();
	await deps.db.update(inboxThread).set({ lastActivityAt: now, updatedAt: now }).where(eq(inboxThread.id, thread.id));
	return sent!;
}

/** Sends replies whose time has come (`passed` names runs or items whose run passed, for condition sends). */
export async function sendDueReplies(deps: SendDeps, now = new Date(), passed: { runIds?: string[]; itemIds?: string[] } = {}): Promise<number> {
	const due = await deps.db
		.select({ message: inboxMessage, source: inboxSource.address })
		.from(inboxMessage)
		.innerJoin(inboxThread, eq(inboxThread.id, inboxMessage.threadId))
		.leftJoin(inboxSource, eq(inboxSource.id, inboxThread.sourceId))
		// A reply cancelled when its author archived the thread (W29, `event.cancelled`) is never sent.
		.where(and(eq(inboxMessage.kind, "mail_out"), isNull(inboxMessage.sentAt), sql`coalesce(${inboxMessage.event}->>'cancelled', '') <> 'true'`))
		.orderBy(asc(inboxMessage.createdAt))
		.limit(200);
	let n = 0;
	for (const { message, source } of due) {
		const c = message.sendCondition;
		const timeOk = !message.scheduledSendAt || message.scheduledSendAt <= now;
		const condOk = !c || (c.runId && passed.runIds?.includes(c.runId)) || (c.itemId && passed.itemIds?.includes(c.itemId));
		if (!timeOk || !condOk) continue;
		await sendNow(deps, { id: message.threadId }, message, source, now);
		n++;
	}
	return n;
}


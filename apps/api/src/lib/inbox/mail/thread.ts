/**
 * Which thread an inbound mail belongs to (plan W, W30): the reply address names it (`support+inb_…@domain`, what
 * our replies carry in Reply-To), else its In-Reply-To or References name a message already in a thread of the
 * same org. Otherwise it starts a new thread.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { inboxMessage, inboxThread } from "../../../db/schema/index.ts";
import type { ParsedMail } from "./parse.ts";

/** `support+inb_abc@x` → `inb_abc`. */
export function threadTagOf(address: string): string | null {
	const local = address.split("@")[0] ?? "";
	const m = /\+(inb_[0-9a-z]+)$/i.exec(local);
	return m ? m[1]!.toLowerCase() : null;
}

/** `support@x` + thread → `support+inb_abc@x`. */
export function replyAddress(sourceAddress: string, threadId: string): string {
	const [local, domain] = sourceAddress.split("@");
	return `${local!.split("+")[0]}+${threadId}@${domain}`;
}

export async function findThread(db: Db, orgId: string, mail: ParsedMail): Promise<string | null> {
	for (const a of [...mail.to, ...mail.cc]) {
		const tag = threadTagOf(a.address);
		if (!tag) continue;
		const [t] = await db.select({ id: inboxThread.id }).from(inboxThread).where(and(eq(inboxThread.id, tag), eq(inboxThread.orgId, orgId)));
		if (t) return t.id;
	}
	const refs = [mail.inReplyTo, ...mail.references.slice().reverse()].filter((x): x is string => !!x);
	if (!refs.length) return null;
	const rows = await db
		.select({ threadId: inboxMessage.threadId, messageId: inboxMessage.messageId })
		.from(inboxMessage)
		.innerJoin(inboxThread, eq(inboxThread.id, inboxMessage.threadId))
		.where(and(eq(inboxThread.orgId, orgId), inArray(inboxMessage.messageId, refs.slice(0, 50))));
	for (const ref of refs) {
		const hit = rows.find((r) => r.messageId === ref);
		if (hit) return hit.threadId;
	}
	return null;
}

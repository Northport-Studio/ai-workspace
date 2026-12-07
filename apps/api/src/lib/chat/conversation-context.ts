/**
 * A conversation given as context: exactly the messages of its range (`EntityRef.range`, the last 50 when none was
 * chosen), written as one file the agent reads (`conversations/<slug>.md` under the generated context directory).
 * Read as the person who sent the turn: a conversation they are not in is not there for them, so nothing is written
 * and nothing about it is said.
 */
import { DEFAULT_RANGE, RANGE_MAX, rangeWords, selectRange, type ConversationRange, type EntityRef, type Selected } from "@yard/shared/entity";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { conversation, conversationMessage, user } from "../../db/schema/index.ts";
import { conversationDtos, readableConversations } from "../conversations.ts";

/** One message as the file shows it. */
export interface WrittenMessage {
	id: string;
	seq: number;
	threadRootId: string | null;
	createdAt: string;
	deletedAt: string | null;
	author: string;
	body: string;
	attachments: string[];
}

/** A name as a file name: lower case words joined by dashes. */
export const conversationSlug = (name: string): string =>
	name
		.toLowerCase()
		.replace(/^[#@]/, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);

const time = (iso: string): string => iso.slice(0, 16).replace("T", " ");

/** The file: a heading with what was chosen, then each message (author, time, text), thread replies indented under it. */
export function conversationMarkdown(name: string, range: ConversationRange, selected: readonly Selected<WrittenMessage>[]): string {
	const words = rangeWords(range, selected.length);
	const lines = [`# ${name}`, "", `Messages of this conversation given as context: ${words.startsWith("last") ? `the ${words} channel messages, ${selected.length} with their thread replies` : words}. Times are UTC.`, ""];
	if (!selected.length) lines.push("(No messages in this range.)");
	for (const { message, depth } of selected) {
		const indent = depth ? "    " : "";
		const text = message.body.trim() || (message.attachments.length ? "" : "(no text)");
		const files = message.attachments.map((path) => `[file: ${path}]`).join(" ");
		const body = [text, files].filter(Boolean).join("\n");
		const [first = "", ...rest] = body.split("\n");
		lines.push(`${indent}- **${message.author}** · ${time(message.createdAt)}${depth ? " · reply" : ""}: ${first}`);
		for (const line of rest) lines.push(`${indent}  ${line}`);
	}
	return `${lines.join("\n")}\n`;
}

/** The rows a range can pick from: a superset, narrowed by `selectRange`. Replies of the channel messages found come too. */
async function candidates(db: Db, conversationId: string, range: ConversationRange, now: Date): Promise<WrittenMessage[]> {
	const m = conversationMessage;
	const select = { id: m.id, seq: m.seq, threadRootId: m.threadRootId, createdAt: m.createdAt, deletedAt: m.deletedAt, author: user.name, body: m.body, attachments: m.attachments };
	const base = db.select(select).from(m).innerJoin(user, eq(user.id, m.userId));
	const own = eq(m.conversationId, conversationId);
	let rows;
	switch (range.kind) {
		case "recent":
			rows = await base.where(and(own, isNull(m.threadRootId), isNull(m.deletedAt))).orderBy(desc(m.seq)).limit(Math.min(range.count, RANGE_MAX));
			break;
		case "today": {
			const since = range.since ? new Date(range.since) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
			rows = await base.where(and(own, gte(m.createdAt, since))).orderBy(asc(m.seq)).limit(RANGE_MAX * 4);
			break;
		}
		case "dates":
			rows = await base.where(and(own, gte(m.createdAt, new Date(range.from)), lt(m.createdAt, new Date(range.to)))).orderBy(asc(m.seq)).limit(RANGE_MAX * 4);
			break;
		case "from":
		case "thread":
		case "selected": {
			// The messages named (a reply names its thread), then what follows from them.
			const named = range.kind === "selected" ? range.seqs : [range.seq];
			const hits = await db.select({ id: m.id, seq: m.seq, threadRootId: m.threadRootId }).from(m).where(and(own, inArray(m.seq, named)));
			const rootIds = [...new Set(hits.map((hit) => hit.threadRootId ?? hit.id))];
			if (!rootIds.length) return [];
			if (range.kind === "from") {
				const [start] = await db.select({ seq: m.seq }).from(m).where(inArray(m.id, rootIds));
				rows = await base.where(and(own, isNull(m.threadRootId), gte(m.seq, start?.seq ?? range.seq))).orderBy(asc(m.seq)).limit(RANGE_MAX);
			} else rows = await base.where(and(own, or(inArray(m.id, rootIds), inArray(m.seq, named))));
			break;
		}
	}
	const roots = rows.filter((row) => !row.threadRootId).map((row) => row.id);
	const replies = roots.length ? await base.where(and(own, inArray(m.threadRootId, roots))).orderBy(asc(m.seq)) : [];
	const seen = new Set<string>();
	return [...rows, ...replies].flatMap((row) => {
		if (seen.has(row.id)) return [];
		seen.add(row.id);
		return [{ ...row, createdAt: row.createdAt.toISOString(), deletedAt: row.deletedAt?.toISOString() ?? null }];
	});
}

/**
 * The file of a conversation ref, as `userId` may read it in `workspaceId`; null for a conversation that is not there
 * for them (another workspace's, or one they are not in).
 */
export async function conversationContext(db: Db, at: { userId: string; workspaceId: string }, ref: Pick<EntityRef, "id" | "range">, now: Date = new Date()): Promise<{ path: string; text: string } | null> {
	const [row] = await db.select().from(conversation).where(eq(conversation.id, ref.id));
	if (!row || row.workspaceId !== at.workspaceId) return null;
	if (!(await readableConversations(db, at.userId, [row.id])).has(row.id)) return null;
	const [dto] = await conversationDtos(db, [row], at.userId);
	const name = row.kind === "channel" ? `#${row.name ?? "channel"}` : (dto?.name ?? "Conversation");
	const range = ref.range ?? DEFAULT_RANGE;
	const selected = selectRange(await candidates(db, row.id, range, now), range, now);
	return { path: `conversations/${conversationSlug(name) || "conversation"}-${row.id.slice(-6).toLowerCase()}.md`, text: conversationMarkdown(name, range, selected) };
}

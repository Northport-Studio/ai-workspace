/**
 * Messages between people: what a person may read (members only; a project's conversation is open to the
 * workspace), how a conversation and a message look to them, and what posting writes besides the row (links from its
 * references and mentions, the search index with `visible_to` = the members, the events to each member).
 */
import { agentSignature, notFound } from "@yard/shared";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { entityKey, quotedPassagesOf, referencesOfMarkdown } from "@yard/shared/entity";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agent, agentAccount, container, conversation, conversationAgentMember, conversationMember, conversationMessage, conversationReaction, item, projectOrgId, searchDocument, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { entityChanged, entityRemoved } from "./entities/systems.ts";
import { registerLinkGuard, syncLinks } from "./links.ts";
import { proposalsOfMessages } from "./proposals.ts";

import { noteActivity } from "./subscriptions.ts";

export type ConversationRow = typeof conversation.$inferSelect;

/**
 * Open to everyone in its workspace, not only its members: a project's conversation, and an item's (W10, its people
 * thread beside the agent's turns, `visibility: project`).
 */
export const projectWide = (conv: Pick<ConversationRow, "kind">): boolean => conv.kind === "project" || conv.kind === "item";
export type MessageRow = typeof conversationMessage.$inferSelect;

const messageKey = (id: string) => `conversation-message:${id}`;

/**
 * The conversations of `ids` the person may read: theirs, the project conversations of the workspace, and those open
 * beyond their members (`visibility` project / org / client_shared, W34). Callers check the workspace (or org) first.
 */
export async function readableConversations(db: Db, userId: string, ids: string[]): Promise<Set<string>> {
	if (!ids.length) return new Set();
	const rows = await db
		.select({ id: conversation.id, kind: conversation.kind, visibility: conversation.visibility, member: conversationMember.userId })
		.from(conversation)
		.leftJoin(conversationMember, and(eq(conversationMember.conversationId, conversation.id), eq(conversationMember.userId, userId)))
		.where(inArray(conversation.id, ids));
	return new Set(rows.filter((row) => row.kind === "project" || row.visibility !== "members" || row.member).map((row) => row.id));
}

/** A conversation the person may read, or 404 (never 403: a conversation of others does not exist for them). */
export async function readableConversation(db: Db, userId: string, id: string): Promise<ConversationRow> {
	const [row] = await db.select().from(conversation).where(eq(conversation.id, id));
	if (!row || !(await readableConversations(db, userId, [id])).has(id)) throw notFound("conversation_not_found");
	return row;
}

/** Who is in a conversation; for a project conversation, `null` (everyone in the workspace). */
export async function memberIds(db: Db, conv: Pick<ConversationRow, "id" | "kind">): Promise<string[] | null> {
	if (projectWide(conv)) return null;
	const rows = await db.select({ userId: conversationMember.userId }).from(conversationMember).where(eq(conversationMember.conversationId, conv.id));
	return rows.map((row) => row.userId);
}

/** Conversations and their messages are private to their members: links and backlinks show them only to members. */
export function registerConversationGuards(): void {
	registerLinkGuard(["conversation"], async (db, { userId, keys }) => {
		const ok = await readableConversations(db, userId, keys.map((key) => key.slice("conversation:".length)));
		return new Set(keys.filter((key) => ok.has(key.slice("conversation:".length))));
	});
	registerLinkGuard(["conversation-message"], async (db, { userId, keys }) => {
		const ids = keys.map((key) => key.slice("conversation-message:".length));
		if (!ids.length) return new Set();
		const rows = await db.select({ id: conversationMessage.id, conversationId: conversationMessage.conversationId }).from(conversationMessage).where(inArray(conversationMessage.id, ids));
		const ok = await readableConversations(db, userId, [...new Set(rows.map((row) => row.conversationId))]);
		return new Set(rows.filter((row) => ok.has(row.conversationId)).map((row) => messageKey(row.id)));
	});
}

/** The name a person sees: a channel's own, a DM's other people, a project's title. */
async function nameOf(db: Db, conv: ConversationRow, members: { id: string; name: string }[], viewer: string): Promise<string> {
	if (conv.kind === "channel") return conv.name ?? "channel";
	if (conv.kind === "project" && conv.containerId) {
		const [row] = await db.select({ title: container.title }).from(container).where(eq(container.id, conv.containerId));
		return row?.title ?? "Project";
	}
	if (conv.kind === "item" && conv.itemId) {
		const [row] = await db.select({ title: item.title }).from(item).where(eq(item.id, conv.itemId));
		return row?.title ?? "Item";
	}
	const others = members.filter((member) => member.id !== viewer).map((member) => member.name);
	return others.length ? others.join(", ") : (members[0]?.name ?? "Notes to self");
}

/** How the conversations look to `viewer`: names, members, unread counts. */
export async function conversationDtos(db: Db, rows: ConversationRow[], viewer: string): Promise<ConversationDto[]> {
	if (!rows.length) return [];
	const ids = rows.map((row) => row.id);
	const members = await db
		.select({ conversationId: conversationMember.conversationId, id: user.id, name: user.name, lastReadSeq: conversationMember.lastReadSeq, muted: conversationMember.muted })
		.from(conversationMember)
		.innerJoin(user, eq(user.id, conversationMember.userId))
		.where(inArray(conversationMember.conversationId, ids));
	const last = await db
		.select({ conversationId: conversationMessage.conversationId, seq: sql<number>`max(${conversationMessage.seq})`.mapWith(Number), at: sql<string>`max(${conversationMessage.createdAt})` })
		.from(conversationMessage)
		.where(inArray(conversationMessage.conversationId, ids))
		.groupBy(conversationMessage.conversationId);
	const lastOf = new Map(last.map((row) => [row.conversationId, row]));
	const agents = await db
		.select({ conversationId: conversationAgentMember.conversationId, agentAccountId: conversationAgentMember.agentAccountId, agentId: conversationAgentMember.agentId, label: agentAccount.label, provider: agentAccount.provider, agentName: agent.name })
		.from(conversationAgentMember)
		.innerJoin(agentAccount, eq(agentAccount.id, conversationAgentMember.agentAccountId))
		.leftJoin(agent, eq(agent.id, conversationAgentMember.agentId))
		.where(inArray(conversationAgentMember.conversationId, ids));
	return Promise.all(
		rows.map(async (row) => {
			const people = members.filter((member) => member.conversationId === row.id);
			const me = people.find((member) => member.id === viewer);
			const lastSeq = lastOf.get(row.id)?.seq ?? 0;
			const lastReadSeq = me?.lastReadSeq ?? 0;
			const at = lastOf.get(row.id)?.at;
			return {
				id: row.id,
				workspaceId: row.workspaceId,
				kind: row.kind,
				name: await nameOf(db, row, people, viewer),
				containerId: row.containerId,
				members: people.map((member) => ({ id: member.id, name: member.name, image: null })),
				lastSeq,
				lastReadSeq,
				unread: Math.max(0, lastSeq - lastReadSeq),
				muted: me?.muted ?? false,
				lastMessageAt: at ? new Date(at).toISOString() : null,
				createdAt: row.createdAt.toISOString(),
				orgId: row.orgId,
				visibility: row.visibility,
				description: row.description,
				linkedRefs: row.linkedRefs ?? [],
				itemId: row.itemId,
				agents: agents.filter((a) => a.conversationId === row.id).map((a) => ({ agentAccountId: a.agentAccountId, agentId: a.agentId, name: a.agentName ?? a.label, provider: a.provider })),
			};
		}),
	);
}

/** How messages look to `viewer`: author, reactions, reply counts; a deleted message keeps its place, not its text. */
export async function messageDtos(db: Db, rows: MessageRow[], viewer: string): Promise<ConversationMessageDto[]> {
	if (!rows.length) return [];
	const ids = rows.map((row) => row.id);
	const authors = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, [...new Set(rows.map((row) => row.userId))]));
	const reactions = await db.select().from(conversationReaction).where(inArray(conversationReaction.messageId, ids));
	const replies = await db
		.select({ root: conversationMessage.threadRootId, n: sql<number>`count(*)`.mapWith(Number) })
		.from(conversationMessage)
		.where(and(inArray(conversationMessage.threadRootId, ids), isNull(conversationMessage.deletedAt)))
		.groupBy(conversationMessage.threadRootId);
	const nameOf = new Map(authors.map((row) => [row.id, row.name]));
	const repliesOf = new Map(replies.map((row) => [row.root, row.n]));
	const proposals = await proposalsOfMessages(db, rows.filter((row) => row.agentTurnId).map((row) => row.id), viewer);
	return rows.map((row) => {
		const mine = reactions.filter((reaction) => reaction.messageId === row.id);
		const emojis = [...new Set(mine.map((reaction) => reaction.emoji))];
		return {
			id: row.id,
			conversationId: row.conversationId,
			seq: row.seq,
			author: { id: row.userId, name: nameOf.get(row.userId) ?? "Someone", image: null },
			body: row.deletedAt ? "" : row.body,
			attachments: row.deletedAt ? [] : row.attachments,
			threadRootId: row.threadRootId,
			alsoInChannel: row.alsoInChannel,
			replies: repliesOf.get(row.id) ?? 0,
			reactions: emojis.map((emoji) => ({ emoji, count: mine.filter((reaction) => reaction.emoji === emoji).length, mine: mine.some((reaction) => reaction.emoji === emoji && reaction.userId === viewer) })),
			byAgent: !!row.agentTurnId,
			agent: row.agentMeta ? { label: agentSignature(row.agentMeta.provider, nameOf.get(row.userId) ?? "Someone"), provider: row.agentMeta.provider, read: row.agentMeta.read } : null,
			proposal: proposals.get(row.id) ?? null,
			pinnedAt: row.pinnedAt?.toISOString() ?? null,
			editedAt: row.editedAt?.toISOString() ?? null,
			deletedAt: row.deletedAt?.toISOString() ?? null,
			createdAt: row.createdAt.toISOString(),
		};
	});
}

/** A message's links (its references, its mentions, its files) and its search entry, written again after each change. */
export async function messageWritten(db: Db, conv: ConversationRow, row: MessageRow, convName: string): Promise<void> {
	const key = messageKey(row.id);
	if (row.deletedAt) {
		await entityRemoved({ db }, conv.workspaceId, key);
		return;
	}
	// A doc passage quoted just above the doc's reference is what the message discusses: its link keeps the passage.
	const quotes = quotedPassagesOf(row.body);
	const targets = [...referencesOfMarkdown(row.body).map((ref) => ({ key: entityKey(ref), quote: quotes.get(entityKey(ref)) ?? null })), ...row.attachments.map((path) => ({ key: `file:${path}`, relation: "attached" as const }))];
	await syncLinks(db, { workspaceId: conv.workspaceId, originKey: key, fromKey: key, targets, userId: row.userId });
	const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.userId));
	await entityChanged({ db }, { workspaceId: conv.workspaceId, id: key, event: "component.set", search: { title: convName, body: row.body, by: author?.name ?? null, visibleTo: await memberIds(db, conv), updatedAt: row.editedAt ?? row.createdAt } });
}

/** After members change: every message of the conversation is found by the new members only. */
export async function reindexVisibility(db: Db, conv: ConversationRow): Promise<void> {
	const members = await memberIds(db, conv);
	await db
		.update(searchDocument)
		.set({ visibleTo: members })
		.where(and(eq(searchDocument.workspaceId, conv.workspaceId), inArray(searchDocument.entityKey, db.select({ key: sql<string>`'conversation-message:' || ${conversationMessage.id}` }).from(conversationMessage).where(eq(conversationMessage.conversationId, conv.id)))));
}

/** Sends an event to everyone who may read the conversation: each member's own channel, or the workspace's for a project. */
export async function publishToMembers(deps: Pick<AppDeps, "db" | "broker">, conv: ConversationRow, event: "conversation.changed" | "conversation.message" | "conversation.read", payload: (userId: string | null) => unknown): Promise<void> {
	const members = await memberIds(deps.db, conv);
	if (members === null) return void deps.broker.publish(`ws:${conv.workspaceId}`, event, payload(null));
	for (const userId of members) deps.broker.publish(`user:${userId}`, event, payload(userId));
}

/** The next `seq` of a conversation. Two posts at once: the unique index refuses one, and it is retried. */
export async function nextSeq(db: Db, conversationId: string): Promise<number> {
	const [row] = await db.select({ seq: conversationMessage.seq }).from(conversationMessage).where(eq(conversationMessage.conversationId, conversationId)).orderBy(desc(conversationMessage.seq)).limit(1);
	return (row?.seq ?? 0) + 1;
}

/** The message, as each member sees it, to each member (a project's conversation: to the whole workspace). */
export async function announceMessage(deps: Pick<AppDeps, "db" | "broker">, conv: ConversationRow, row: MessageRow): Promise<void> {
	const { db } = deps;
	if (projectWide(conv)) {
		deps.broker.publish(`ws:${conv.workspaceId}`, "conversation.message", (await messageDtos(db, [row], ""))[0]);
		// A message in a project's chat is news on the project for its owner and contributors.
		if (conv.containerId && (await noteActivity(db, { workspaceId: conv.workspaceId, key: `project:${conv.containerId}`, by: row.userId }))) deps.broker.publish(`ws:${conv.workspaceId}`, "unread.changed", { workspaceId: conv.workspaceId, keys: [`project:${conv.containerId}`] });
		return;
	}
	const members = await db.select({ userId: conversationMember.userId }).from(conversationMember).where(eq(conversationMember.conversationId, conv.id));
	for (const { userId } of members) deps.broker.publish(`user:${userId}`, "conversation.message", (await messageDtos(db, [row], userId))[0]);
}

/** Writes a message (its `seq` retried when two land at once), its links and search entry, and tells the members. */
export async function insertMessage(deps: Pick<AppDeps, "db" | "broker">, conv: ConversationRow, values: Omit<typeof conversationMessage.$inferInsert, "conversationId" | "seq">, convName: string): Promise<MessageRow> {
	const { db } = deps;
	let row: MessageRow | undefined;
	for (let attempt = 0; !row; attempt++) {
		try {
			[row] = await db
				.insert(conversationMessage)
				.values({ ...values, conversationId: conv.id, seq: await nextSeq(db, conv.id) })
				.returning();
		} catch (err) {
			if (attempt >= 4) throw err;
		}
	}
	await messageWritten(db, conv, row, convName);
	await announceMessage(deps, conv, row);
	return row;
}

/** The project conversation of a container, made the first time it is asked for. */
export async function projectConversation(db: Db, input: { workspaceId: string; containerId: string; userId: string; onCreated?: (row: ConversationRow) => Promise<void> }): Promise<ConversationRow> {
	const [existing] = await db.select().from(conversation).where(eq(conversation.containerId, input.containerId));
	if (existing) return existing;
	const made = await db.insert(conversation).values({ orgId: projectOrgId(input.workspaceId), workspaceId: input.workspaceId, kind: "project", containerId: input.containerId, createdBy: input.userId }).onConflictDoNothing().returning();
	const [row] = await db.select().from(conversation).where(eq(conversation.containerId, input.containerId));
	if (made.length) await input.onCreated?.(row!);
	return row!;
}

/**
 * An item's people conversation (kind `item`, W10): open to everyone who can see the item's project, made the first
 * time it is asked for. The oldest one wins should two be made at once.
 */
export async function itemConversation(db: Db, input: { orgId: string; projectId: string; itemId: string; userId: string; onCreated?: (row: ConversationRow) => Promise<void> }): Promise<ConversationRow> {
	const find = async () => (await db.select().from(conversation).where(and(eq(conversation.itemId, input.itemId), eq(conversation.kind, "item"))).orderBy(conversation.createdAt, conversation.id).limit(1))[0];
	const existing = await find();
	if (existing) return existing;
	await db.insert(conversation).values({ orgId: input.orgId, workspaceId: input.projectId, kind: "item", visibility: "project", itemId: input.itemId, createdBy: input.userId });
	const row = (await find())!;
	await input.onCreated?.(row);
	return row;
}

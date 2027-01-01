/**
 * Comment threads, as every writer of them shares them: the web's routes (`v1/comments.ts`), the "sent to the agent"
 * record of a chat message (`v1/chats.ts`), and a project's agent working through its diff comments
 * (`yard comments`, `lib/box-cli.ts`). Each change is announced to everyone looking at the workspace
 * (`comment.thread`), so the Changes tab and the canvas update live whoever made it.
 */
import { projectHref, workspaceHref } from "@yard/shared";
import { COMMENT_REACTIONS, type CommentAttachmentDto, type CommentReactionId, type CommentThread, mentionsIn } from "@yard/shared/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import { comment, commentReaction, commentThread, commentThreadMute, container, org, orgMember, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { commentWritten } from "./search-index.ts";
import { notify, settle, subjects } from "./notify.ts";
import { workspaceAccess } from "./workspace-scope.ts";
import { normalizeCommentAnchor } from "@yard/shared/normalize";
import { readStored } from "./normalized.ts";
import { objectOfKey } from "./objects.ts";
import { publishProject } from "./realtime.ts";

export type ThreadRow = typeof commentThread.$inferSelect;

/** Who writes or resolves: a person, or a project's agent in a turn (its workspace agent when it is one, and its name). */
export type CommentActor = { userId: string } | { agent: { id: string | null; name: string } };

const MAX_MENTIONS = 10;

/** The users who muted thread `threadId`: its replies and mentions do not notify them. */
export async function threadMuters(db: AppDeps["db"], threadId: string): Promise<Set<string>> {
	return new Set((await db.select({ id: commentThreadMute.userId }).from(commentThreadMute).where(eq(commentThreadMute.threadId, threadId))).map((r) => r.id));
}

/** The thread as the API answers it: to the reader `me` (their reactions and mute), or to everyone (none: live updates). */
export async function threadDto(deps: Pick<AppDeps, "db">, row: ThreadRow, me: string | null = null): Promise<CommentThread> {
	const { db } = deps;
	const rows = await db.select({ c: comment, author: { id: user.id, name: user.name } }).from(comment).leftJoin(user, eq(user.id, comment.userId)).where(eq(comment.threadId, row.id)).orderBy(asc(comment.createdAt));
	const ids = rows.map((r) => r.c.id);
	const given = ids.length ? await db.select({ commentId: commentReaction.commentId, userId: commentReaction.userId, reaction: commentReaction.reaction }).from(commentReaction).where(inArray(commentReaction.commentId, ids)).orderBy(asc(commentReaction.createdAt)) : [];
	const reactionsOf = (commentId: string) => {
		const out = new Map<string, { id: CommentReactionId; count: number; mine: boolean }>();
		for (const g of given) {
			if (g.commentId !== commentId || !(COMMENT_REACTIONS as readonly string[]).includes(g.reaction)) continue;
			const r = out.get(g.reaction) ?? { id: g.reaction as CommentReactionId, count: 0, mine: false };
			r.count++;
			if (me && g.userId === me) r.mine = true;
			out.set(g.reaction, r);
		}
		return [...out.values()];
	};
	const muted = me ? (await db.select({ id: commentThreadMute.userId }).from(commentThreadMute).where(and(eq(commentThreadMute.threadId, row.id), eq(commentThreadMute.userId, me)))).length > 0 : false;
	const people = [row.resolvedBy, row.sentBy].filter((id): id is string => !!id);
	const named = people.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people)) : [];
	const person = (id: string | null) => named.find((u) => u.id === id) ?? null;
	const resolvedBy = row.resolvedBy ? person(row.resolvedBy) : row.resolvedByAgentName ? { id: row.resolvedByAgentId ?? "agent", name: row.resolvedByAgentName, agent: true } : null;
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		containerId: row.containerId,
		objectId: row.objectId,
		anchor: (readStored(normalizeCommentAnchor, row.anchor) as typeof row.anchor | null | undefined) ?? row.anchor,
		resolved: !!row.resolvedAt,
		resolvedBy,
		createdAt: row.createdAt.toISOString(),
		comments: rows.map(({ c, author }) => ({
			id: c.id,
			author: author?.id ? author : c.agentName ? { id: c.agentId ?? "agent", name: c.agentName } : null,
			body: c.deletedAt ? "" : c.body,
			attachments: c.deletedAt ? [] : c.attachments,
			createdAt: c.createdAt.toISOString(),
			editedAt: c.editedAt?.toISOString() ?? null,
			deleted: !!c.deletedAt,
			reactions: c.deletedAt ? [] : reactionsOf(c.id),
		})),
		sent: row.sentAt ? { at: row.sentAt.toISOString(), by: person(row.sentBy), agent: row.sentAgent ?? "the agent", chatId: row.sentChatId, messageId: row.sentMessageId } : null,
		muted,
	};
}

/** Tells everyone looking at the workspace, and returns the thread as it is now. */
export async function announceThread(deps: Pick<AppDeps, "db" | "broker">, row: ThreadRow): Promise<CommentThread> {
	const dto = await threadDto(deps, row);
	deps.broker.publish(`ws:${row.workspaceId}`, "comment.thread", dto);
	publishProject(deps.broker, row.workspaceId, "comment.thread", { projectId: row.workspaceId, objectId: row.objectId, threadId: row.id, thread: dto });
	return dto;
}

/** Tells the project a thread is gone (both the workspace channel and the project topic). */
export function announceThreadDeleted(deps: Pick<AppDeps, "broker">, row: ThreadRow): void {
	deps.broker.publish(`ws:${row.workspaceId}`, "comment.thread", { id: row.id, deleted: true });
	publishProject(deps.broker, row.workspaceId, "comment.thread", { projectId: row.workspaceId, objectId: row.objectId, threadId: row.id, deleted: true });
}

/**
 * The object a thread is on (DM16), from what it was anchored to: an entity's object, a doc passage's doc, a
 * project's canvas, spec or diff line its item. Null for the workspace canvas (no object yet).
 */
export async function objectOfThread(db: AppDeps["db"], row: Pick<ThreadRow, "workspaceId" | "containerId" | "anchor">): Promise<string | null> {
	const anchor = row.anchor as { kind: string; ref?: string; docId?: string };
	if (anchor.kind === "entity" && anchor.ref) return objectOfKey(db, row.workspaceId, anchor.ref);
	if (anchor.kind === "text" && anchor.docId) return objectOfKey(db, row.workspaceId, `doc:${anchor.docId}`);
	if (row.containerId) return objectOfKey(db, row.workspaceId, `project:${row.containerId}`);
	return null;
}

/**
 * Notifies the people `@`-mentioned in `body` and, for a reply, the others in the thread. `authorName` is who it is
 * from ("Alex Kim", "Claude Code"); `authorId` is never told.
 */
export async function tellAboutComment(deps: AppDeps, at: { orgId: string; workspaceName: string }, row: ThreadRow, author: { id: string | null; name: string }, body: string, isReply: boolean): Promise<void> {
	const { db } = deps;
	const members = await db.select({ id: user.id, name: user.name, email: user.email }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(eq(orgMember.orgId, at.orgId));
	const mentioned = new Set(mentionsIn(body));
	// `@email` names one person. `@first-name` only when exactly one member is called that: "@anna" in an org with
	// two Annas tells neither (write the email then). At most ten people per comment, as Eye of Horus does.
	const first = (m: { name: string }) => m.name.split(/\s+/)[0]!.toLowerCase();
	const unique = (word: string) => members.filter((m) => first(m) === word).length === 1;
	const to = new Set(members.filter((m) => mentioned.has(m.email.toLowerCase()) || (mentioned.has(first(m)) && unique(first(m)))).slice(0, MAX_MENTIONS).map((m) => m.id));
	if (isReply) for (const r of await db.selectDistinct({ id: comment.userId }).from(comment).where(eq(comment.threadId, row.id))) if (r.id) to.add(r.id);
	if (author.id) to.delete(author.id);
	// Who muted the thread is not told, whether answered or mentioned in it.
	if (to.size) for (const id of await threadMuters(db, row.id)) to.delete(id);
	if (to.size === 0) return;
	const [ws] = await db.select({ slug: workspace.slug, orgSlug: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.workspaceId));
	const [ctr] = row.containerId ? await db.select({ slug: container.slug }).from(container).where(eq(container.id, row.containerId)) : [];
	const href = !ws ? "/" : ctr ? projectHref(ws.orgSlug, ws.slug, ctr.slug, { ...(row.anchor.kind === "diff" ? { tab: "changes" } : {}), comment: row.id }) : workspaceHref(ws.orgSlug, ws.slug, { comment: row.id });
	for (const userId of to) {
		// Only people who can still see the workspace are told.
		if (!(await workspaceAccess(db, userId, row.workspaceId))) continue;
		await notify(deps, { userId, workspaceId: row.workspaceId, kind: "needs_input", title: `${author.name} ${mentioned.size && !isReply ? "mentioned you" : "commented"} in ${at.workspaceName}`, body: body.slice(0, 280), href, email: "comments", event: "mentioned", subject: subjects.thread(row.id) }).catch(() => {});
	}
}

/** Adds a comment to a thread; an answer in a resolved thread opens it again. Answers with the thread as it is now (not yet announced). */
export async function addComment(deps: Pick<AppDeps, "db">, row: ThreadRow, by: CommentActor, body: string, attachments: CommentAttachmentDto[] = []): Promise<ThreadRow> {
	const { db } = deps;
	const [added] = await db.insert(comment).values({ threadId: row.id, body, attachments, ...("userId" in by ? { userId: by.userId } : { userId: null, agentId: by.agent.id, agentName: by.agent.name }) }).returning({ id: comment.id });
	await commentWritten(db, { thread: row, commentId: added!.id, body, userId: "userId" in by ? by.userId : null });
	if (!row.resolvedAt) return row;
	const [next] = await db.update(commentThread).set({ resolvedAt: null, resolvedBy: null, resolvedByAgentId: null, resolvedByAgentName: null }).where(eq(commentThread.id, row.id)).returning();
	return next!;
}

/**
 * Resolves a thread (or opens it again), and tells everyone looking. Resolved: the mentions and replies in it no
 * longer ask for anyone (reopening does not bring them back).
 */
export async function setThreadResolved(deps: AppDeps, row: ThreadRow, resolved: boolean, by: CommentActor): Promise<CommentThread> {
	const who = !resolved ? { resolvedBy: null, resolvedByAgentId: null, resolvedByAgentName: null } : "userId" in by ? { resolvedBy: by.userId, resolvedByAgentId: null, resolvedByAgentName: null } : { resolvedBy: null, resolvedByAgentId: by.agent.id, resolvedByAgentName: by.agent.name };
	const [next] = await deps.db
		.update(commentThread)
		.set({ resolvedAt: resolved ? new Date() : null, ...who })
		.where(eq(commentThread.id, row.id))
		.returning();
	if (resolved) await settle(deps, subjects.thread(row.id));
	return announceThread(deps, next!);
}

/**
 * Records that a project's diff threads went to its agent in a chat message ("Send to <agent>"), and tells everyone
 * looking. Threads that are not this project's diff threads are left out (the caller refuses them first).
 */
export async function markThreadsSent(deps: AppDeps, containerId: string, ids: readonly string[], sent: { by: string; agent: string; chatId: string; messageId: string }): Promise<void> {
	if (!ids.length) return;
	const rows = await deps.db
		.update(commentThread)
		.set({ sentAt: new Date(), sentBy: sent.by, sentAgent: sent.agent, sentChatId: sent.chatId, sentMessageId: sent.messageId })
		.where(and(eq(commentThread.containerId, containerId), inArray(commentThread.id, [...ids])))
		.returning();
	for (const row of rows) await announceThread(deps, row);
}

/** A project's diff threads among `ids`: the ones a chat message may say it sends. */
export async function diffThreadsOf(deps: Pick<AppDeps, "db">, containerId: string, ids: readonly string[]): Promise<ThreadRow[]> {
	if (!ids.length) return [];
	const rows = await deps.db.select().from(commentThread).where(and(eq(commentThread.containerId, containerId), inArray(commentThread.id, [...ids])));
	return rows.filter((r) => r.anchor.kind === "diff");
}

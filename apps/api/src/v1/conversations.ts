import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AddMembersBody, AgentProposalDto, ApprovalRuleDto, ChatSummaryDto, DecideProposalBody, EditProposalBody, ShareSummaryBody, ConversationDto, ConversationMessageDto, ConversationMessages, CreateConversationBody, EditMessageBody, InboxDto, MarkReadBody, MessageFiles, messageUploadDir, Ok, PostMessageBody, ReactBody } from "@yard/shared/contract";
import { and, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { agentProposal, approvalRule, chat, chatSummary, container, comment, commentThread, conversation, conversationMember, conversationMessage, conversationReaction, entityLink, searchDocument, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { conversationDtos, itemConversation, messageDtos, messageWritten, nextSeq, projectConversation, projectWide, publishToMembers, readableConversation, registerConversationGuards, reindexVisibility, type ConversationRow, type MessageRow } from "../lib/conversations.ts";
import { entityChanged } from "../lib/entities/systems.ts";
import { visibleKeys } from "../lib/links.ts";
import { summaryPrompt } from "../lib/chat/prompt.ts";
import { askOnce } from "../lib/one-shot.ts";
import { likeContains } from "../lib/search.ts";
import { proposalsOfMessages } from "../lib/proposals.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { itemAccess } from "./items.ts";

const tags = ["conversations"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const PAGE = 50;
/** The most pins one conversation lists. */
const PINS_MAX = 200;

const list = createRoute({ method: "get", path: "/workspaces/{ws}/conversations", tags, summary: "My conversations in a workspace: direct messages, channels and the project conversations I am in, with unread counts", request: { params: WsParam }, responses: { 200: jsonRes(z.array(ConversationDto)), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/conversations", tags, summary: "Start a direct message or a channel; a direct message with the same people is reused", request: { params: WsParam, body: jsonBody(CreateConversationBody) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const get = createRoute({ method: "get", path: "/conversations/{id}", tags, summary: "One conversation (members only)", request: { params: IdParam }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const messages = createRoute({
	method: "get",
	path: "/conversations/{id}/messages",
	tags,
	summary: "Messages of a conversation, newest last: the channel (with thread replies sent to it too), or one thread",
	request: { params: IdParam, query: z.object({ before: z.coerce.number().int().optional(), thread: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).optional() }) },
	responses: { 200: jsonRes(ConversationMessages), ...errorResponses },
});
const pins = createRoute({ method: "get", path: "/conversations/{id}/pins", tags, summary: "Every pinned message of a conversation (its threads too), newest pin first", request: { params: IdParam }, responses: { 200: jsonRes(ConversationMessages), ...errorResponses } });
const searchMessages = createRoute({
	method: "get",
	path: "/conversations/{id}/search",
	tags,
	summary: "Messages of one conversation whose text holds `q` (its threads too), newest first",
	request: { params: IdParam, query: z.object({ q: z.string().trim().min(1).max(200), limit: z.coerce.number().int().min(1).max(100).optional() }) },
	responses: { 200: jsonRes(ConversationMessages), ...errorResponses },
});
const post = createRoute({ method: "post", path: "/conversations/{id}/messages", tags, summary: "Post a message (Markdown with references; files under uploads/messages/<id>/)", request: { params: IdParam, body: jsonBody(PostMessageBody) }, responses: { 200: jsonRes(ConversationMessageDto), ...errorResponses } });
const getMessage = createRoute({ method: "get", path: "/conversation-messages/{id}", tags, summary: "One message (members of its conversation only), with the conversation it is in", request: { params: IdParam }, responses: { 200: jsonRes(ConversationMessageDto), ...errorResponses } });
const edit = createRoute({ method: "patch", path: "/conversation-messages/{id}", tags, summary: "Edit a message (its author) or pin it (any member)", request: { params: IdParam, body: jsonBody(EditMessageBody) }, responses: { 200: jsonRes(ConversationMessageDto), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/conversation-messages/{id}", tags, summary: "Delete a message (its author): it keeps its place, not its text", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const react = createRoute({ method: "post", path: "/conversation-messages/{id}/reactions", tags, summary: "Add my reaction, or take it back", request: { params: IdParam, body: jsonBody(ReactBody) }, responses: { 200: jsonRes(ConversationMessageDto), ...errorResponses } });
const read = createRoute({ method: "post", path: "/conversations/{id}/read", tags, summary: "Mark read up to a message", request: { params: IdParam, body: jsonBody(MarkReadBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const addMembers = createRoute({ method: "post", path: "/conversations/{id}/members", tags, summary: "Add people to a channel", request: { params: IdParam, body: jsonBody(AddMembersBody) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const ofProject = createRoute({ method: "get", path: "/containers/{id}/conversation", tags, summary: "A project's shared conversation, made the first time it is asked for", request: { params: IdParam }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const ProposalParam = z.object({ id: z.string() });
const proposalRes = { 200: jsonRes(AgentProposalDto), ...errorResponses };
const editProposal = createRoute({ method: "patch", path: "/agent-proposals/{id}", tags, summary: "Edit a proposal that waits (the person who asked for it); the card shows what changed", request: { params: ProposalParam, body: jsonBody(EditProposalBody) }, responses: proposalRes });
const confirmProposal = createRoute({ method: "post", path: "/agent-proposals/{id}/confirm", tags, summary: "Start project: make the proposed project, as the person who asked for it", request: { params: ProposalParam }, responses: proposalRes });
const cancelProposal = createRoute({ method: "post", path: "/agent-proposals/{id}/cancel", tags, summary: "Cancel a proposal (the person who asked for it); it stays as a one-line note", request: { params: ProposalParam }, responses: proposalRes });
const decideProposal = createRoute({ method: "post", path: "/agent-proposals/{id}/decide", tags, summary: "Approve or decline a suggested change to my project, maybe with a standing rule", request: { params: ProposalParam, body: jsonBody(DecideProposalBody) }, responses: proposalRes });
const undoProposal = createRoute({ method: "post", path: "/agent-proposals/{id}/undo", tags, summary: "Undo an applied change to my project", request: { params: ProposalParam }, responses: proposalRes });
const listRules = createRoute({ method: "get", path: "/containers/{id}/approval-rules", tags, summary: "My standing approval rules on a project I own", request: { params: IdParam }, responses: { 200: jsonRes(z.array(ApprovalRuleDto)), ...errorResponses } });
const removeRule = createRoute({ method: "delete", path: "/approval-rules/{id}", tags, summary: "Remove one of my approval rules: that person's changes ask again", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const ofItem = createRoute({ method: "get", path: "/items/{id}/conversation", tags, summary: "An item's people conversation (everyone who can see its project), made the first time it is asked for", request: { params: IdParam }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const listSummaries = createRoute({ method: "get", path: "/containers/{id}/summaries", tags, summary: "Summaries people shared of their agent sessions on a project", request: { params: IdParam }, responses: { 200: jsonRes(z.array(ChatSummaryDto)), ...errorResponses } });
const shareSummary = createRoute({ method: "put", path: "/chats/{id}/summary", tags, summary: "Share a summary of my agent session with the project (the session itself stays private)", request: { params: IdParam, body: jsonBody(ShareSummaryBody) }, responses: { 200: jsonRes(ChatSummaryDto), ...errorResponses } });
const unshareSummary = createRoute({ method: "delete", path: "/chats/{id}/summary", tags, summary: "Stop sharing my session's summary", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const draftSummary = createRoute({ method: "post", path: "/chats/{id}/summary/draft", tags, summary: "A draft summary of my agent session, for me to edit before sharing", request: { params: IdParam }, responses: { 200: jsonRes(ShareSummaryBody), ...errorResponses } });
const files = createRoute({ method: "get", path: "/workspaces/{ws}/message-files", tags, summary: "Files sent in the conversations I can read, newest first", request: { params: WsParam }, responses: { 200: jsonRes(MessageFiles), ...errorResponses } });
const inbox = createRoute({
	method: "get",
	path: "/workspaces/{ws}/inbox",
	tags,
	summary: "My Inbox: messages to me, mentions of me, and comments in threads I am in",
	request: { params: WsParam, query: z.object({ filter: z.enum(["all", "messages", "mentions", "comments"]).optional() }) },
	responses: { 200: jsonRes(InboxDto), ...errorResponses },
});

/**
 * Messages between people (`conversation`, `conversation_member`, `conversation_message`). A conversation of others
 * does not exist for a person (404); a project's conversation is open to everyone in the workspace. Events go to each
 * member's own channel.
 */
export function registerConversationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	registerConversationGuards();

	/** A conversation the caller may read, and their access to its workspace (`need`). */
	async function open(c: Context<AppEnv>, id: string, need: "view" | "edit" = "view") {
		const scope = await requireWorkspace(c, (await db.select({ ws: conversation.workspaceId }).from(conversation).where(eq(conversation.id, id)))[0]?.ws ?? "", need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("conversation_not_found");
			throw err;
		});
		const conv = await readableConversation(db, scope.auth.user.id, id);
		return { conv, scope };
	}

	async function openMessage(c: Context<AppEnv>, id: string) {
		const [row] = await db.select().from(conversationMessage).where(eq(conversationMessage.id, id));
		if (!row) throw notFound("message_not_found");
		const opened = await open(c, row.conversationId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("message_not_found");
			throw err;
		});
		return { row, ...opened };
	}

	const dto = async (conv: ConversationRow, viewer: string) => (await conversationDtos(db, [conv], viewer))[0]!;
	const messageDto = async (row: MessageRow, viewer: string) => (await messageDtos(db, [row], viewer))[0]!;
	const nameFor = async (conv: ConversationRow, viewer: string) => (await dto(conv, viewer)).name;

	/** The message, as each member sees it, to each member. */
	async function announce(conv: ConversationRow, row: MessageRow) {
		const members = await db.select({ userId: conversationMember.userId }).from(conversationMember).where(eq(conversationMember.conversationId, conv.id));
		if (projectWide(conv)) {
			deps.broker.publish(`ws:${conv.workspaceId}`, "conversation.message", await messageDto(row, ""));
			return;
		}
		for (const { userId } of members) deps.broker.publish(`user:${userId}`, "conversation.message", await messageDto(row, userId));
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const me = scope.auth.user.id;
		const rows = await db
			.select({ conversation })
			.from(conversation)
			.innerJoin(conversationMember, and(eq(conversationMember.conversationId, conversation.id), eq(conversationMember.userId, me)))
			// DMs are org-level (plan D, DM9): mine show in every workspace of the org.
			.where(and(or(eq(conversation.workspaceId, scope.workspace.id), and(eq(conversation.kind, "dm"), eq(conversation.orgId, scope.workspace.orgId))), isNull(conversation.archivedAt)));
		const dtos = await conversationDtos(db, rows.map((row) => row.conversation), me);
		dtos.sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));
		return c.json(dtos, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const me = scope.auth.user.id;
		const body = c.req.valid("json");
		if (body.kind === "channel" && !body.name) throw new RequestError(400, "name_required", "A channel needs a name.");
		const people = [...new Set([me, ...body.members])];
		for (const userId of people) {
			if (userId !== me && !(await workspaceAccess(db, userId, scope.workspace.id))) throw new RequestError(400, "not_a_member", "Everyone in a conversation must be in the workspace.");
		}
		if (body.kind === "dm") {
			// The same people again: the conversation they already have, in any workspace of the org (DMs are org-level).
			const mine = await db
				.select({ id: conversation.id })
				.from(conversation)
				.innerJoin(conversationMember, eq(conversationMember.conversationId, conversation.id))
				.where(and(eq(conversation.orgId, scope.workspace.orgId), eq(conversation.kind, "dm"), isNull(conversation.archivedAt), eq(conversationMember.userId, me)));
			for (const { id } of mine) {
				const members = await db.select({ userId: conversationMember.userId }).from(conversationMember).where(eq(conversationMember.conversationId, id));
				const set = new Set(members.map((m) => m.userId));
				if (set.size === people.length && people.every((p) => set.has(p))) {
					const [row] = await db.select().from(conversation).where(eq(conversation.id, id));
					return c.json(await dto(row!, me), 200);
				}
			}
		}
		const [row] = await db.insert(conversation).values({ orgId: scope.workspace.orgId, workspaceId: scope.workspace.id, kind: body.kind, name: body.kind === "channel" ? body.name!.replace(/^#/, "") : null, createdBy: me }).returning();
		await db.insert(conversationMember).values(people.map((userId) => ({ conversationId: row!.id, userId })));
		for (const userId of people) deps.broker.publish(`user:${userId}`, "conversation.changed", await dto(row!, userId));
		await entityChanged(deps, { workspaceId: row!.workspaceId, id: `conversation:${row!.id}`, event: "entity.created" });
		return c.json(await dto(row!, me), 200);
	});

	v1.openapi(get, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		return c.json(await dto(conv, scope.auth.user.id), 200);
	});

	v1.openapi(messages, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		const { before, thread, limit = PAGE } = c.req.valid("query");
		const where = [eq(conversationMessage.conversationId, conv.id)];
		if (before) where.push(lt(conversationMessage.seq, before));
		if (thread) where.push(or(eq(conversationMessage.id, thread), eq(conversationMessage.threadRootId, thread))!);
		else where.push(or(isNull(conversationMessage.threadRootId), eq(conversationMessage.alsoInChannel, true))!);
		const rows = await db.select().from(conversationMessage).where(and(...where)).orderBy(desc(conversationMessage.seq)).limit(limit + 1);
		const page = rows.slice(0, limit).reverse();
		return c.json({ messages: await messageDtos(db, page, scope.auth.user.id), more: rows.length > limit }, 200);
	});

	// The pins of the whole conversation, not only the page the browser has: a pin from last year still shows.
	v1.openapi(pins, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		const rows = await db
			.select()
			.from(conversationMessage)
			.where(and(eq(conversationMessage.conversationId, conv.id), isNotNull(conversationMessage.pinnedAt), isNull(conversationMessage.deletedAt)))
			.orderBy(desc(conversationMessage.pinnedAt))
			.limit(PINS_MAX + 1);
		return c.json({ messages: await messageDtos(db, rows.slice(0, PINS_MAX), scope.auth.user.id), more: rows.length > PINS_MAX }, 200);
	});

	// Search in one channel: its messages and thread replies, deleted ones never.
	v1.openapi(searchMessages, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		const { q, limit = 30 } = c.req.valid("query");
		const rows = await db
			.select()
			.from(conversationMessage)
			.where(and(eq(conversationMessage.conversationId, conv.id), isNull(conversationMessage.deletedAt), ilike(conversationMessage.body, likeContains(q))))
			.orderBy(desc(conversationMessage.seq))
			.limit(limit + 1);
		return c.json({ messages: await messageDtos(db, rows.slice(0, limit), scope.auth.user.id), more: rows.length > limit }, 200);
	});

	v1.openapi(post, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		const me = scope.auth.user.id;
		const body = c.req.valid("json");
		const dir = messageUploadDir(conv.id);
		if (body.attachments.some((path) => !path.startsWith(dir) || path.includes(".."))) throw new RequestError(400, "bad_attachment", `Files of this conversation are under ${dir}.`);
		if (body.threadRootId) {
			const [root] = await db.select({ conversationId: conversationMessage.conversationId, threadRootId: conversationMessage.threadRootId }).from(conversationMessage).where(eq(conversationMessage.id, body.threadRootId));
			if (!root || root.conversationId !== conv.id || root.threadRootId) throw new RequestError(400, "bad_thread", "Replies go under a message of this conversation.");
		}
		await deps.limiter.hit(`message:${me}`, { max: 120, windowMs: 60_000 });
		let row: MessageRow | undefined;
		for (let attempt = 0; !row; attempt++) {
			try {
				[row] = await db
					.insert(conversationMessage)
					.values({ conversationId: conv.id, seq: await nextSeq(db, conv.id), userId: me, body: body.body, attachments: body.attachments, threadRootId: body.threadRootId ?? null, alsoInChannel: !!body.threadRootId && body.alsoInChannel })
					.returning();
			} catch (err) {
				if (attempt >= 4) throw err;
			}
		}
		// Writing marks read: the writer has seen everything up to their own message.
		await db
			.insert(conversationMember)
			.values({ conversationId: conv.id, userId: me, lastReadSeq: row.seq })
			.onConflictDoUpdate({ target: [conversationMember.conversationId, conversationMember.userId], set: { lastReadSeq: row.seq } });
		await messageWritten(db, conv, row, await nameFor(conv, me));
		await announce(conv, row);
		// `@claude`: the writer's own agent answers here (it never holds up the post).
		void deps.conversationAgents.onMessage(conv, row, scope.auth.user, body.agentAccountId);
		return c.json(await messageDto(row, me), 200);
	});

	v1.openapi(getMessage, async (c) => {
		const { row, scope } = await openMessage(c, c.req.valid("param").id);
		return c.json(await messageDto(row, scope.auth.user.id), 200);
	});

	v1.openapi(edit, async (c) => {
		const { row, conv, scope } = await openMessage(c, c.req.valid("param").id);
		const me = scope.auth.user.id;
		const body = c.req.valid("json");
		if (row.deletedAt) throw new RequestError(409, "message_deleted", "This message was deleted.");
		if (body.body !== undefined && row.userId !== me) throw new RequestError(403, "forbidden", "Only its author can edit a message.");
		const [updated] = await db
			.update(conversationMessage)
			.set({ ...(body.body !== undefined ? { body: body.body, editedAt: new Date() } : {}), ...(body.pinned !== undefined ? { pinnedAt: body.pinned ? new Date() : null } : {}) })
			.where(eq(conversationMessage.id, row.id))
			.returning();
		if (body.body !== undefined) await messageWritten(db, conv, updated!, await nameFor(conv, me));
		await announce(conv, updated!);
		return c.json(await messageDto(updated!, me), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row, conv, scope } = await openMessage(c, c.req.valid("param").id);
		if (row.userId !== scope.auth.user.id) throw new RequestError(403, "forbidden", "Only its author can delete a message.");
		if (row.deletedAt) return c.json({ ok: true as const }, 200);
		const [updated] = await db.update(conversationMessage).set({ deletedAt: new Date() }).where(eq(conversationMessage.id, row.id)).returning();
		await messageWritten(db, conv, updated!, "");
		deps.broker.publish(`ws:${conv.workspaceId}`, "link.changed", { keys: [`conversation-message:${row.id}`] });
		await announce(conv, updated!);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(react, async (c) => {
		const { row, conv, scope } = await openMessage(c, c.req.valid("param").id);
		const me = scope.auth.user.id;
		const { emoji } = c.req.valid("json");
		const mine = and(eq(conversationReaction.messageId, row.id), eq(conversationReaction.userId, me), eq(conversationReaction.emoji, emoji));
		const [had] = await db.select().from(conversationReaction).where(mine);
		if (had) await db.delete(conversationReaction).where(mine);
		else await db.insert(conversationReaction).values({ messageId: row.id, userId: me, emoji }).onConflictDoNothing();
		await announce(conv, row);
		return c.json(await messageDto(row, me), 200);
	});

	v1.openapi(read, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		const me = scope.auth.user.id;
		const { seq } = c.req.valid("json");
		await db
			.insert(conversationMember)
			.values({ conversationId: conv.id, userId: me, lastReadSeq: seq })
			.onConflictDoUpdate({ target: [conversationMember.conversationId, conversationMember.userId], set: { lastReadSeq: sql`greatest(${conversationMember.lastReadSeq}, ${seq})` } });
		deps.broker.publish(`user:${me}`, "conversation.read", { conversationId: conv.id, seq });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(addMembers, async (c) => {
		const { conv, scope } = await open(c, c.req.valid("param").id);
		if (conv.kind !== "channel") throw new RequestError(409, "not_a_channel", "People are added to channels; start a new direct message instead.");
		const people = [...new Set(c.req.valid("json").members)];
		for (const userId of people) {
			if (!(await workspaceAccess(db, userId, conv.workspaceId))) throw new RequestError(400, "not_a_member", "Everyone in a conversation must be in the workspace.");
		}
		await db
			.insert(conversationMember)
			.values(people.map((userId) => ({ conversationId: conv.id, userId })))
			.onConflictDoNothing();
		await reindexVisibility(db, conv);
		// Its entity is narrowed to its members: the new ones find it in search now.
		await entityChanged(deps, { workspaceId: conv.workspaceId, id: `conversation:${conv.id}`, event: "component.set" });
		await publishToMembers(deps, conv, "conversation.changed", () => ({ conversationId: conv.id }));
		return c.json(await dto(conv, scope.auth.user.id), 200);
	});

	v1.openapi(ofProject, async (c) => {
		const row = await deps.containers.byId(c.req.valid("param").id);
		if (!row) throw notFound("container_not_found");
		const scope = await requireWorkspace(c, row.workspaceId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("container_not_found");
			throw err;
		});
		const conv = await projectConversation(db, { workspaceId: row.workspaceId, containerId: row.id, userId: scope.auth.user.id, onCreated: (made) => entityChanged(deps, { workspaceId: made.workspaceId, id: `conversation:${made.id}`, event: "entity.created" }) });
		return c.json(await dto(conv, scope.auth.user.id), 200);
	});

	v1.openapi(ofItem, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "view");
		const conv = await itemConversation(db, { orgId: row.orgId, projectId: row.projectId, itemId: row.id, userId: auth.user.id, onCreated: (made) => entityChanged(deps, { workspaceId: made.workspaceId, id: `conversation:${made.id}`, event: "entity.created" }) });
		return c.json(await dto(conv, auth.user.id), 200);
	});

	/** A proposal, through its card's conversation: someone not in it gets a 404. */
	async function openProposal(c: Context<AppEnv>, id: string) {
		const [row] = await db.select().from(agentProposal).where(eq(agentProposal.id, id));
		if (!row) throw notFound("proposal_not_found");
		const opened = await open(c, (await db.select({ conversationId: conversationMessage.conversationId }).from(conversationMessage).where(eq(conversationMessage.id, row.messageId)))[0]?.conversationId ?? "").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("proposal_not_found");
			throw err;
		});
		return { row, ...opened };
	}
	const proposalDto = async (messageId: string, viewer: string) => (await proposalsOfMessages(db, [messageId], viewer)).get(messageId)!;
	const onlyAsker = (row: { askedBy: string }, me: string) => {
		if (row.askedBy !== me) throw new RequestError(403, "not_your_proposal", "Only the person who asked for it can do this.");
	};
	const onlyOwner = (row: { decidedByRequired: string | null }, me: string) => {
		if (row.decidedByRequired !== me) throw new RequestError(403, "not_your_project", "Only the project's owner decides on a suggested change.");
	};

	v1.openapi(editProposal, async (c) => {
		const { row, scope } = await openProposal(c, c.req.valid("param").id);
		onlyAsker(row, scope.auth.user.id);
		await deps.conversationAgents.edit(row, c.req.valid("json").payload);
		return c.json(await proposalDto(row.messageId, scope.auth.user.id), 200);
	});

	v1.openapi(confirmProposal, async (c) => {
		const { row, scope } = await openProposal(c, c.req.valid("param").id);
		onlyAsker(row, scope.auth.user.id);
		await deps.limiter.hit(`proposal:${scope.auth.user.id}`, { max: 20, windowMs: 60_000 });
		await deps.conversationAgents.confirm(row, scope.auth.user);
		return c.json(await proposalDto(row.messageId, scope.auth.user.id), 200);
	});

	v1.openapi(cancelProposal, async (c) => {
		const { row, scope } = await openProposal(c, c.req.valid("param").id);
		if (row.askedBy !== scope.auth.user.id) onlyOwner(row, scope.auth.user.id);
		await deps.conversationAgents.cancel(row, scope.auth.user.id);
		return c.json(await proposalDto(row.messageId, scope.auth.user.id), 200);
	});

	v1.openapi(decideProposal, async (c) => {
		const { row, scope } = await openProposal(c, c.req.valid("param").id);
		onlyOwner(row, scope.auth.user.id);
		const body = c.req.valid("json");
		if (body.decision === "decline") await deps.conversationAgents.cancel(row, scope.auth.user.id);
		else await deps.conversationAgents.approve(row, scope.auth.user, body.choice);
		return c.json(await proposalDto(row.messageId, scope.auth.user.id), 200);
	});

	v1.openapi(undoProposal, async (c) => {
		const { row, scope } = await openProposal(c, c.req.valid("param").id);
		onlyOwner(row, scope.auth.user.id);
		await deps.conversationAgents.undo(row, scope.auth.user);
		return c.json(await proposalDto(row.messageId, scope.auth.user.id), 200);
	});

	/** A project the caller can open (404 otherwise), by the row's workspace. */
	async function openProject(c: Context<AppEnv>, id: string) {
		const row = await deps.containers.byId(id);
		if (!row) throw notFound("container_not_found");
		const scope = await requireWorkspace(c, row.workspaceId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("container_not_found");
			throw err;
		});
		return { row, scope };
	}

	v1.openapi(listRules, async (c) => {
		const { row, scope } = await openProject(c, c.req.valid("param").id);
		const me = scope.auth.user.id;
		const rules = await db
			.select({ id: approvalRule.id, containerId: approvalRule.containerId, forUserId: approvalRule.forUserId, name: user.name, scope: approvalRule.scope, threadRootId: approvalRule.threadRootId, createdAt: approvalRule.createdAt })
			.from(approvalRule)
			.innerJoin(user, eq(user.id, approvalRule.forUserId))
			.where(and(eq(approvalRule.containerId, row.id), eq(approvalRule.ownerId, me), isNull(approvalRule.revokedAt)))
			.orderBy(desc(approvalRule.createdAt));
		return c.json(rules.map((r) => ({ id: r.id, containerId: r.containerId, forUser: { id: r.forUserId, name: r.name, image: null }, scope: r.scope, threadRootId: r.threadRootId, createdAt: r.createdAt.toISOString() })), 200);
	});

	v1.openapi(removeRule, async (c) => {
		const [rule] = await db.select().from(approvalRule).where(eq(approvalRule.id, c.req.valid("param").id));
		if (!rule) throw notFound("rule_not_found");
		const { scope } = await openProject(c, rule.containerId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("rule_not_found");
			throw err;
		});
		if (rule.ownerId !== scope.auth.user.id) throw notFound("rule_not_found");
		await db.update(approvalRule).set({ revokedAt: new Date() }).where(eq(approvalRule.id, rule.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(listSummaries, async (c) => {
		const { row, scope } = await openProject(c, c.req.valid("param").id);
		const rows = await db
			.select({ chatId: chatSummary.chatId, containerId: chatSummary.containerId, userId: chatSummary.userId, name: user.name, summary: chatSummary.summary, sharedAt: chatSummary.sharedAt })
			.from(chatSummary)
			.innerJoin(user, eq(user.id, chatSummary.userId))
			.where(eq(chatSummary.containerId, row.id))
			.orderBy(desc(chatSummary.sharedAt));
		return c.json(rows.map((r) => summaryDto(r, scope.auth.user.id)), 200);
	});

	const summaryDto = (r: { chatId: string; containerId: string; userId: string; name: string; summary: string; sharedAt: Date }, me: string) => ({ chatId: r.chatId, containerId: r.containerId, user: { id: r.userId, name: r.name, image: null }, summary: r.summary, sharedAt: r.sharedAt.toISOString(), mine: r.userId === me });

	/** My own chat of a project: sessions stay private, so anyone else's is a 404. */
	async function openOwnChat(c: Context<AppEnv>, id: string) {
		const [row] = await db.select().from(chat).where(eq(chat.id, id));
		if (!row) throw notFound("chat_not_found");
		const scope = await requireWorkspace(c, row.workspaceId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("chat_not_found");
			throw err;
		});
		if (row.userId !== scope.auth.user.id) throw notFound("chat_not_found");
		if (!row.containerId) throw new RequestError(409, "not_a_project_chat", "Only a project's chat can share a summary with the project.");
		return { row, containerId: row.containerId, scope };
	}

	v1.openapi(shareSummary, async (c) => {
		const { row, containerId, scope } = await openOwnChat(c, c.req.valid("param").id);
		const { summary } = c.req.valid("json");
		const [saved] = await db
			.insert(chatSummary)
			.values({ chatId: row.id, containerId, userId: scope.auth.user.id, summary, sharedAt: new Date() })
			.onConflictDoUpdate({ target: chatSummary.chatId, set: { summary, sharedAt: new Date() } })
			.returning();
		return c.json(summaryDto({ ...saved!, name: scope.auth.user.name }, scope.auth.user.id), 200);
	});

	v1.openapi(unshareSummary, async (c) => {
		const { row } = await openOwnChat(c, c.req.valid("param").id);
		await db.delete(chatSummary).where(eq(chatSummary.chatId, row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(draftSummary, async (c) => {
		const { row, scope } = await openOwnChat(c, c.req.valid("param").id);
		const runnerId = requireLive(scope, (id) => deps.links.isOnline(id));
		await deps.limiter.hit(`summary:${scope.auth.user.id}`, { max: 10, windowMs: 60_000 });
		const answer = await askOnce(deps, { runnerId, workspaceId: row.workspaceId, userId: scope.auth.user.id, prompt: summaryPrompt(await deps.chats.transcript(row)), timeoutMs: 180_000 });
		return c.json({ summary: answer.text.trim().slice(0, 20_000) }, 200);
	});

	v1.openapi(files, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const me = scope.auth.user.id;
		const rows = await db
			.select({ message: conversationMessage, name: user.name })
			.from(conversationMessage)
			.innerJoin(conversation, eq(conversation.id, conversationMessage.conversationId))
			.innerJoin(user, eq(user.id, conversationMessage.userId))
			.where(and(eq(conversation.workspaceId, scope.workspace.id), isNull(conversationMessage.deletedAt), sql`jsonb_array_length(${conversationMessage.attachments}) > 0`))
			.orderBy(desc(conversationMessage.createdAt))
			.limit(500);
		const convs = await readable(me, [...new Set(rows.map((row) => row.message.conversationId))]);
		const out: z.infer<typeof MessageFiles>["files"] = [];
		for (const { message, name } of rows) {
			const conv = convs.get(message.conversationId);
			if (!conv) continue;
			for (const path of message.attachments) out.push({ path, conversation: { id: conv.id, kind: conv.kind, name: conv.name }, messageId: message.id, by: { id: message.userId, name, image: null }, at: message.createdAt.toISOString() });
		}
		return c.json({ files: out }, 200);
	});

	v1.openapi(inbox, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const me = scope.auth.user.id;
		const filter = c.req.valid("query").filter ?? "all";
		const items: z.infer<typeof InboxDto>["items"] = [];
		const people = new Map<string, string>();
		const person = async (id: string | null) => {
			if (!id) return null;
			if (!people.has(id)) people.set(id, (await db.select({ name: user.name }).from(user).where(eq(user.id, id)))[0]?.name ?? "Someone");
			return { id, name: people.get(id)!, image: null };
		};

		// Mentions of me: links to `person:<me>` from messages, docs, comments, tasks and calendar entries I may read.
		const mentioned = new Set<string>();
		if (filter === "all" || filter === "mentions") {
			const links = await db
				.select({ origin: entityLink.originKey, from: entityLink.fromKey, quote: entityLink.quote, at: entityLink.createdAt, by: entityLink.createdBy })
				.from(entityLink)
				.where(and(eq(entityLink.workspaceId, scope.workspace.id), eq(entityLink.toKey, `person:${me}`)))
				.orderBy(desc(entityLink.createdAt))
				.limit(PAGE);
			const msgIds = links.filter((l) => l.origin.startsWith("conversation-message:")).map((l) => l.origin.slice("conversation-message:".length));
			const msgs = msgIds.length ? await db.select().from(conversationMessage).where(and(inArray(conversationMessage.id, msgIds), isNull(conversationMessage.deletedAt))) : [];
			const convs = await readable(me, [...new Set(msgs.map((m) => m.conversationId))]);
			for (const msg of msgs) {
				const conv = convs.get(msg.conversationId);
				if (!conv) continue;
				mentioned.add(msg.id);
				items.push({ kind: "mention", ref: `conversation-message:${msg.id}`, place: { key: `conversation:${conv.id}`, title: conv.name }, by: await person(msg.userId), text: msg.body.slice(0, 280), unread: msg.seq > conv.lastReadSeq, at: msg.createdAt.toISOString() });
			}
			// Elsewhere (a doc, a comment, a task, a calendar entry): the place is the thing it was written in, shown
			// only when I may open both it and the origin (a private entry of someone else never shows).
			const others = links.filter((l) => !l.origin.startsWith("conversation-message:") && l.by !== me);
			if (others.length) {
				const visible = await visibleKeys(db, scope.workspace.id, me, others.flatMap((l) => [l.origin, l.from]));
				const shown = others.filter((l) => visible.has(l.origin) && visible.has(l.from));
				const keys = [...new Set(shown.map((l) => l.from))];
				const titles = new Map(keys.length ? (await db.select({ key: searchDocument.entityKey, title: searchDocument.title }).from(searchDocument).where(and(eq(searchDocument.workspaceId, scope.workspace.id), inArray(searchDocument.entityKey, keys)))).map((r) => [r.key, r.title]) : []);
				for (const l of shown) {
					items.push({ kind: "mention", ref: l.origin, place: { key: l.from, title: titles.get(l.from) ?? l.from.slice(0, l.from.indexOf(":")) }, by: await person(l.by), text: l.quote ?? "mentioned you", unread: false, at: l.at.toISOString() });
				}
			}
		}

		// Messages to me: the newest of each of my conversations' messages by others.
		if (filter === "all" || filter === "messages") {
			const mine = await db.select({ id: conversationMember.conversationId }).from(conversationMember).innerJoin(conversation, eq(conversation.id, conversationMember.conversationId)).where(and(eq(conversationMember.userId, me), eq(conversation.workspaceId, scope.workspace.id)));
			const convs = await readable(me, mine.map((m) => m.id));
			if (convs.size) {
				const msgs = await db
					.select()
					.from(conversationMessage)
					.where(and(inArray(conversationMessage.conversationId, [...convs.keys()]), ne(conversationMessage.userId, me), isNull(conversationMessage.deletedAt)))
					.orderBy(desc(conversationMessage.createdAt))
					.limit(PAGE);
				for (const msg of msgs) {
					if (mentioned.has(msg.id)) continue;
					const conv = convs.get(msg.conversationId)!;
					items.push({ kind: "message", ref: `conversation-message:${msg.id}`, place: { key: `conversation:${conv.id}`, title: conv.name }, by: await person(msg.userId), text: msg.body.slice(0, 280), unread: msg.seq > conv.lastReadSeq, at: msg.createdAt.toISOString() });
				}
			}
		}

		// Comments by others in threads I wrote in.
		if (filter === "all" || filter === "comments") {
			const threads = db.select({ id: comment.threadId }).from(comment).where(eq(comment.userId, me));
			const rows = await db
				.select({ id: comment.id, body: comment.body, userId: comment.userId, at: comment.createdAt, anchor: commentThread.anchor })
				.from(comment)
				.innerJoin(commentThread, eq(commentThread.id, comment.threadId))
				.where(and(eq(commentThread.workspaceId, scope.workspace.id), inArray(comment.threadId, threads), or(ne(comment.userId, me), isNull(comment.userId)), gt(comment.createdAt, new Date(Date.now() - 30 * 86_400_000))))
				.orderBy(desc(comment.createdAt))
				.limit(PAGE);
			for (const row of rows) {
				const anchor = row.anchor as { kind: string; ref?: string; label?: string; docId?: string };
				const key = anchor.kind === "entity" && anchor.ref ? anchor.ref : anchor.docId ? `doc:${anchor.docId}` : `comment:${row.id}`;
				items.push({ kind: "comment", ref: `comment:${row.id}`, place: { key, title: anchor.label ?? "a comment thread" }, by: await person(row.userId), text: row.body.slice(0, 280), unread: false, at: row.at.toISOString() });
			}
		}

		items.sort((a, b) => b.at.localeCompare(a.at));
		return c.json({ items: items.slice(0, PAGE) }, 200);
	});

	/** The conversations of `ids` the person may read, as they see them. */
	async function readable(me: string, ids: string[]) {
		if (!ids.length) return new Map<string, Awaited<ReturnType<typeof conversationDtos>>[number]>();
		const rows = await db.select().from(conversation).where(inArray(conversation.id, ids));
		const dtos = await conversationDtos(db, rows, me);
		const members = await db.select({ id: conversationMember.conversationId }).from(conversationMember).where(and(eq(conversationMember.userId, me), inArray(conversationMember.conversationId, ids)));
		const memberOf = new Set(members.map((m) => m.id));
		return new Map(dtos.filter((d) => projectWide(d) || memberOf.has(d.id)).map((d) => [d.id, d]));
	}
}

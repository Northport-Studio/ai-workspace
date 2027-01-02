/**
 * The inbox (plan W, W27): one list of threads per person and org (an agent asking, a mention, a review, a client's
 * mail), each person's copy read / archived / snoozed / filed on its own, and the thread itself (status, owner,
 * reply due, the item it is about) shared by its audience. Seeing a thread: a copy of it, or its audience (the
 * project, the org). Changing the shared thread: not a viewer, and an editor of its project when it is filed in one.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import {
	InboxBulk,
	InboxBulkResult,
	InboxChat,
	InboxFolderTarget,
	InboxItemCreated,
	InboxItemFromThread,
	InboxLinks,
	InboxList,
	InboxMessage,
	InboxOfferAction,
	InboxOfferResult,
	InboxQuery,
	InboxReply,
	InboxThread,
	InboxThreadDetail,
	InboxThreadPatch,
	Snooze,
} from "@yard/shared/contract";
import { and, eq, isNull } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { conversation, conversationMember, inboxEntry, inboxThread, orgMember, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { announceThread } from "../lib/inbox/deliver.ts";
import { changeEntry, type EntryAction, type EntryChange } from "../lib/inbox/entries.ts";
import { reply } from "../lib/inbox/mail/send.ts";
import { takeOffer } from "../lib/inbox/offers.ts";
import { listInbox, messageDto, threadDto, threadMessages, type ThreadRow, visibleThread } from "../lib/inbox/query.ts";
import { assigneeOfNew, createItem } from "../lib/items/write.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["inbox"];
const orgParam = z.object({ org: z.string() });
const threadParam = z.object({ thread: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/inbox", tags, summary: "The caller's inbox in an org", request: { params: orgParam, query: InboxQuery }, responses: { 200: jsonRes(InboxList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/inbox/{thread}", tags, summary: "A thread and its messages", request: { params: threadParam }, responses: { 200: jsonRes(InboxThreadDetail), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/inbox/{thread}", tags, summary: "Change the shared thread (status, owner, reply due, project, item)", request: { params: threadParam, body: jsonBody(InboxThreadPatch) }, responses: { 200: jsonRes(InboxThread), ...errorResponses } });
const bulk = createRoute({ method: "post", path: "/inbox/bulk", tags, summary: "One action on many threads (those the caller cannot see are skipped)", request: { body: jsonBody(InboxBulk) }, responses: { 200: jsonRes(InboxBulkResult), ...errorResponses } });
const offer = createRoute({ method: "post", path: "/inbox/{thread}/offers/{offer}", tags, summary: "Do what the thread offers (approve, answer, confirm, retry)", request: { params: threadParam.extend({ offer: z.string() }), body: jsonBody(InboxOfferAction) }, responses: { 200: jsonRes(InboxOfferResult), ...errorResponses } });
const replyRoute = createRoute({ method: "post", path: "/inbox/{thread}/reply", tags, summary: "Reply to a mail thread (now, at a time, or when a run passes)", request: { params: threadParam, body: jsonBody(InboxReply) }, responses: { 200: jsonRes(InboxMessage), ...errorResponses } });
const toItem = createRoute({ method: "post", path: "/inbox/{thread}/item", tags, summary: "Make an item from the thread", request: { params: threadParam, body: jsonBody(InboxItemFromThread) }, responses: { 200: jsonRes(InboxItemCreated), ...errorResponses } });
const chat = createRoute({ method: "post", path: "/inbox/{thread}/chat", tags, summary: "The thread's internal chat (team and agents; the sender never sees it), made on first use", request: { params: threadParam }, responses: { 200: jsonRes(InboxChat), ...errorResponses } });
const links = createRoute({ method: "post", path: "/inbox/{thread}/links", tags, summary: "Link the thread to items, runs or other objects", request: { params: threadParam, body: jsonBody(InboxLinks) }, responses: { 200: jsonRes(InboxThread), ...errorResponses } });

/** The per-copy actions, one route each: `POST /inbox/{thread}/<action>`. */
const ENTRY_ROUTES: { action: Exclude<EntryAction, "status" | "delete">; summary: string; body?: z.ZodType }[] = [
	{ action: "read", summary: "Mark read" },
	{ action: "unread", summary: "Mark unread" },
	{ action: "archive", summary: "Archive (done with it)" },
	{ action: "unarchive", summary: "Back to the inbox" },
	{ action: "snooze", summary: "Snooze until a time or something happens", body: Snooze },
	{ action: "unsnooze", summary: "Wake now" },
	{ action: "folder", summary: "File into a folder (null: none)", body: InboxFolderTarget },
];

export function registerInboxRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const caller = (c: Context<AppEnv>) => {
		const auth = requireAuth(c);
		return { userId: auth.user.id, key: auth.apiKey };
	};
	/** May change the shared thread. */
	const mayEdit = (v: { orgRole: string; canEditProject: boolean; thread: ThreadRow }) => {
		if (v.orgRole === "viewer" || (v.thread.projectId && !v.canEditProject)) throw new RequestError(403, "forbidden", "You can read this thread but not change it.");
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await listInbox(db, { userId: scope.auth.user.id, key: scope.auth.apiKey }, scope.org.id, c.req.valid("query")), 200);
	});

	v1.openapi(get, async (c) => {
		const v = await visibleThread(db, caller(c), c.req.valid("param").thread);
		return c.json({ thread: threadDto(v.thread, v.entry), messages: await threadMessages(db, v.thread.id) }, 200);
	});

	v1.openapi(patch, async (c) => {
		const who = caller(c);
		const v = await visibleThread(db, who, c.req.valid("param").thread);
		mayEdit(v);
		const body = c.req.valid("json");
		if (body.projectId) {
			const access = await workspaceAccess(db, who.userId, body.projectId, who.key);
			if (!access || access.org.id !== v.thread.orgId) throw notFound("workspace_not_found");
			if (access.role === "viewer") throw new RequestError(403, "forbidden");
		}
		if (body.ownerId) {
			const [m] = await db.select({ u: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, v.thread.orgId), eq(orgMember.userId, body.ownerId)));
			if (!m) throw new RequestError(400, "invalid_owner", "The owner must be a member of the organization.");
		}
		const [next] = await db
			.update(inboxThread)
			.set({
				...(body.status !== undefined && { status: body.status }),
				...(body.ownerId !== undefined && { ownerId: body.ownerId }),
				...(body.replyDueAt !== undefined && { replyDueAt: body.replyDueAt ? new Date(body.replyDueAt) : null }),
				...(body.aboutItemId !== undefined && { aboutItemId: body.aboutItemId }),
				...(body.projectId !== undefined && { projectId: body.projectId }),
				...(body.labels !== undefined && { labels: [...new Set(body.labels)] }),
				updatedAt: new Date(),
			})
			.where(eq(inboxThread.id, v.thread.id))
			.returning();
		await announceThread(deps, next!, body.ownerId ? [body.ownerId] : []);
		return c.json(threadDto(next!, v.entry), 200);
	});

	for (const r of ENTRY_ROUTES) {
		const route = createRoute({
			method: "post",
			path: `/inbox/{thread}/${r.action}`,
			tags,
			summary: r.summary,
			request: { params: threadParam, ...(r.body ? { body: jsonBody(r.body) } : {}) },
			responses: { 200: jsonRes(InboxThread), ...errorResponses },
		});
		v1.openapi(route, async (c) => {
			const who = caller(c);
			const v = await visibleThread(db, who, c.req.param("thread"));
			const body = r.body ? ((await c.req.json()) as Record<string, unknown>) : {};
			const change: EntryChange = { action: r.action, ...(r.action === "snooze" && { snooze: Snooze.parse(body) }), ...(r.action === "folder" && { folderId: (body.folderId as string | null) ?? null }) };
			const out = await changeEntry(db, v.thread, who.userId, change);
			return c.json(threadDto(out.thread, out.entry), 200);
		});
	}

	v1.openapi(bulk, async (c) => {
		const who = caller(c);
		const body = c.req.valid("json");
		const skipped: string[] = [];
		let changed = 0;
		for (const id of [...new Set(body.threadIds)]) {
			try {
				const v = await visibleThread(db, who, id);
				if (body.action === "status") mayEdit(v);
				await changeEntry(db, v.thread, who.userId, { action: body.action, snooze: body.snooze, folderId: body.folderId, status: body.status });
				changed++;
			} catch (err) {
				// Not visible, not allowed, or a bad value for this one: skipped, the rest go on.
				if (err instanceof RequestError && err.status === 400 && (err.code === "snooze_required" || err.code === "status_required" || err.code === "snooze_past")) throw err;
				if (err instanceof RequestError) skipped.push(id);
				else throw err;
			}
		}
		return c.json({ changed, skipped }, 200);
	});

	v1.openapi(offer, async (c) => {
		const who = caller(c);
		const { thread, offer: offerId } = c.req.valid("param");
		const v = await visibleThread(db, who, thread);
		mayEdit(v);
		const out = await takeOffer(deps, v.thread, offerId, who.userId, c.req.valid("json").answer);
		return c.json({ thread: threadDto(out.thread, v.entry), offer: out.offer }, 200);
	});

	v1.openapi(replyRoute, async (c) => {
		const who = caller(c);
		const v = await visibleThread(db, who, c.req.valid("param").thread);
		mayEdit(v);
		if (v.thread.source !== "mail") throw new RequestError(409, "not_mail", "Only mail threads take replies by mail.");
		const body = c.req.valid("json");
		if (!body.to?.length && !(await threadMessages(db, v.thread.id)).some((m) => m.kind === "mail_in" && m.fromAddr)) throw new RequestError(400, "no_recipient", "Nobody to send it to: give `to`.");
		const message = await reply(deps, v.thread, { body: body.body, to: body.to, cc: body.cc, at: body.schedule?.at ? new Date(body.schedule.at) : null, condition: body.schedule?.condition ?? null, authorId: who.userId });

		const [next] = await db
			.update(inboxThread)
			.set({ status: body.status ?? "waiting_client", updatedAt: new Date() })
			.where(eq(inboxThread.id, v.thread.id))
			.returning();
		await announceThread(deps, next!);
		return c.json(messageDto(message), 200);
	});

	v1.openapi(toItem, async (c) => {
		const who = caller(c);
		const v = await visibleThread(db, who, c.req.valid("param").thread);
		const body = c.req.valid("json");
		const projectId = body.projectId ?? v.thread.projectId;
		if (!projectId) throw new RequestError(400, "project_required", "Say which project the item goes in.");
		const access = await workspaceAccess(db, who.userId, projectId, who.key);
		if (!access || access.org.id !== v.thread.orgId) throw notFound("workspace_not_found");
		if (access.role === "viewer" || v.orgRole === "viewer") throw new RequestError(403, "forbidden");
		const messages = await threadMessages(db, v.thread.id);
		const first = messages.find((m) => m.kind === "mail_in") ?? messages[0];
		const { row, key } = await createItem(deps, { orgId: v.thread.orgId, projectId }, { title: body.title ?? v.thread.subject.slice(0, 300), body: first?.bodyText.slice(0, 20_000) ?? v.thread.preview, createdBy: who.userId, ...assigneeOfNew(requireAuth(c)) });
		const [next] = await db
			.update(inboxThread)
			.set({ aboutItemId: row.id, projectId, links: [...new Set([...v.thread.links, `item:${row.id}`])], updatedAt: new Date() })
			.where(eq(inboxThread.id, v.thread.id))
			.returning();
		await announceThread(deps, next!);
		return c.json({ itemId: row.id, key, thread: threadDto(next!, v.entry) }, 200);
	});

	v1.openapi(chat, async (c) => {
		const who = caller(c);
		const v = await visibleThread(db, who, c.req.valid("param").thread);
		const join = async (conversationId: string) => {
			await db.insert(conversationMember).values({ conversationId, userId: who.userId }).onConflictDoNothing();
			return c.json({ conversationId, threadId: v.thread.id }, 200);
		};
		if (v.thread.conversationId) return join(v.thread.conversationId);
		mayEdit(v);
		let projectId = v.thread.projectId;
		if (!projectId) {
			for (const p of await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, v.thread.orgId), isNull(project.archivedAt))).orderBy(project.createdAt)) {
				if (await workspaceAccess(db, who.userId, p.id, who.key)) {
					projectId = p.id;
					break;
				}
			}
			if (!projectId) throw new RequestError(409, "no_project", "Conversations live in a project for now: make one first.");
		}
		const [row] = await db
			.insert(conversation)
			.values({ orgId: v.thread.orgId, workspaceId: projectId, kind: "inbox", visibility: v.thread.audience === "org" ? "org" : v.thread.audience === "project" ? "project" : "members", inboxThreadId: v.thread.id, linkedRefs: v.thread.aboutItemId ? [`item:${v.thread.aboutItemId}`] : [], createdBy: who.userId })
			.returning();
		const holders = await db.select({ userId: inboxEntry.userId }).from(inboxEntry).where(and(eq(inboxEntry.threadId, v.thread.id), isNull(inboxEntry.deletedAt)));
		const people = [...new Set([who.userId, ...holders.map((h) => h.userId)])];
		await db.insert(conversationMember).values(people.map((userId) => ({ conversationId: row!.id, userId }))).onConflictDoNothing();
		const [next] = await db.update(inboxThread).set({ conversationId: row!.id, updatedAt: new Date() }).where(and(eq(inboxThread.id, v.thread.id), isNull(inboxThread.conversationId))).returning();
		if (!next) {
			// Someone made it at the same moment: use theirs.
			await db.delete(conversation).where(eq(conversation.id, row!.id));
			const [cur] = await db.select({ id: inboxThread.conversationId }).from(inboxThread).where(eq(inboxThread.id, v.thread.id));
			return join(cur!.id!);
		}
		await announceThread(deps, next);
		return c.json({ conversationId: row!.id, threadId: v.thread.id }, 200);
	});

	v1.openapi(links, async (c) => {
		const who = caller(c);
		const v = await visibleThread(db, who, c.req.valid("param").thread);
		mayEdit(v);
		const body = c.req.valid("json");
		const remove = new Set(body.remove);
		const next = [...new Set([...v.thread.links, ...body.add])].filter((l) => !remove.has(l)).slice(0, 200);
		const [row] = await db.update(inboxThread).set({ links: next, updatedAt: new Date() }).where(eq(inboxThread.id, v.thread.id)).returning();
		await announceThread(deps, row!);
		return c.json(threadDto(row!, v.entry), 200);
	});
}

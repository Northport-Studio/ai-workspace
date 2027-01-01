import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { CommentReactBody, CommentThread, CommentThreadMuteBody, EditCommentBody, OBJECT_ANCHOR_KINDS, Ok, ReplyBody, StartObjectThreadBody, StartThreadBody } from "@yard/shared/contract";
import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentReaction, commentThread, commentThreadMute, container, object, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { addComment, announceThread, announceThreadDeleted, objectOfThread, setThreadResolved, tellAboutComment, threadDto, type ThreadRow } from "../lib/comments.ts";
import { visibleKeys } from "../lib/links.ts";
import { itemObjects } from "../lib/objects.ts";
import { commentRemoved, commentWritten } from "../lib/search-index.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace, type WorkspaceScope } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["comments"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const Thread = jsonRes(CommentThread);

const list = createRoute({ method: "get", path: "/workspaces/{ws}/comments", tags, summary: "Comment threads on the workspace canvas, or on a project's canvas and spec", request: { params: WsParam, query: z.object({ container: z.string().optional(), ref: z.string().max(600).optional().openapi({ description: "Only the threads on this entity key (`task:tsk_…`, `doc:doc_…`)" }) }) }, responses: { 200: jsonRes(z.object({ threads: z.array(CommentThread) })), ...errorResponses } });
const start = createRoute({ method: "post", path: "/workspaces/{ws}/comments", tags, summary: "Start a comment thread on a block or a passage", request: { params: WsParam, body: jsonBody(StartThreadBody) }, responses: { 200: Thread, ...errorResponses } });
const reply = createRoute({ method: "post", path: "/comment-threads/{id}/comments", tags, summary: "Answer in a comment thread", request: { params: IdParam, body: jsonBody(ReplyBody) }, responses: { 200: Thread, ...errorResponses } });
const resolve = createRoute({ method: "post", path: "/comment-threads/{id}/resolve", tags, summary: "Mark a thread resolved", request: { params: IdParam }, responses: { 200: Thread, ...errorResponses } });
const reopen = createRoute({ method: "post", path: "/comment-threads/{id}/reopen", tags, summary: "Open a resolved thread again", request: { params: IdParam }, responses: { 200: Thread, ...errorResponses } });
const edit = createRoute({ method: "patch", path: "/comments/{id}", tags, summary: "Change your own comment", request: { params: IdParam, body: jsonBody(EditCommentBody) }, responses: { 200: Thread, ...errorResponses } });
const objectList = createRoute({ method: "get", path: "/objects/{id}/comments", tags, summary: "Comment threads on an object (an item, a doc, a prototype, a file, a run, a message)", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ threads: z.array(CommentThread), objectId: z.string().optional().openapi({ description: "The object's id (the one asked, or the object of the item asked)" }), projectId: z.string().nullable().optional().openapi({ description: "The project the object is of: where its comments' uploads go" }) })), ...errorResponses } });
const objectStart = createRoute({ method: "post", path: "/objects/{id}/comments", tags, summary: "Start a comment thread on an object, or a place in it (a region, a frame, lines, a moment)", request: { params: IdParam, body: jsonBody(StartObjectThreadBody) }, responses: { 200: Thread, ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/comments/{id}", tags, summary: "Delete your comment (workspace owners: any comment)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const react = createRoute({ method: "post", path: "/comments/{id}/reactions", tags, summary: "Give a reaction to a comment, or take yours back", request: { params: IdParam, body: jsonBody(CommentReactBody) }, responses: { 200: Thread, ...errorResponses } });
const mute = createRoute({ method: "put", path: "/comment-threads/{id}/mute", tags, summary: "Mute a thread for yourself (its replies and mentions stop notifying you), or unmute it", request: { params: IdParam, body: jsonBody(CommentThreadMuteBody) }, responses: { 200: Thread, ...errorResponses } });


/**
 * Comments on canvas blocks and on passages of specs and notes. Anyone who
 * can see the workspace reads them; people who can edit it write them.
 * Everyone looking at the workspace sees changes live (`comment.thread`);
 * people mentioned with `@name` and the others in a thread are notified.
 */
export function registerCommentRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	const { broker } = deps;
	/** The thread as reader `me` sees it (their reactions and mute). */
	const dtoFor = (me: string) => (row: ThreadRow) => threadDto(deps, row, me);

	/**
	 * The thread, and the caller's standing in its workspace (404 when they have none). A project's thread is
	 * authorised from the project's row: its workspace is the one asked, and a thread whose project is gone is gone.
	 */
	const threadFor = async (c: Parameters<typeof requireAuth>[0], id: string, need: "view" | "edit") => {
		const [row] = await db.select().from(commentThread).where(eq(commentThread.id, id));
		if (!row) throw notFound("not_found");
		let workspaceId = row.workspaceId;
		if (row.containerId) {
			const [ctr] = await db.select({ workspaceId: container.workspaceId }).from(container).where(eq(container.id, row.containerId));
			if (!ctr || ctr.workspaceId !== row.workspaceId) throw notFound("not_found");
			workspaceId = ctr.workspaceId;
		}
		const scope = await requireWorkspace(c, workspaceId, need);
		return { row, scope };
	};

	/** Tells everyone looking at the workspace, and returns the thread as it is now, as reader `me` sees it. */
	const announce = async (row: ThreadRow, me: string) => {
		await announceThread(deps, row);
		return threadDto(deps, row, me);
	};

	/** Notifies people `@`-mentioned in `body` and, for a reply, the others in the thread. */
	const tell = async (scope: WorkspaceScope, row: ThreadRow, authorId: string, body: string, isReply: boolean) => {
		const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, authorId));
		await tellAboutComment(deps, { orgId: scope.org.id, workspaceName: scope.workspace.name }, row, { id: authorId, name: author?.name ?? "Someone" }, body, isReply);
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const { container: slug, ref } = c.req.valid("query");
		if (ref) {
			// A private thing's threads are as private as it is.
			if (!(await visibleKeys(db, scope.workspace.id, scope.auth.user.id, [ref])).has(ref)) return c.json({ threads: [] }, 200);
			const onRef = await db
				.select()
				.from(commentThread)
				.where(and(eq(commentThread.workspaceId, scope.workspace.id), sql`(${commentThread.anchor}->>'kind' = 'entity' and ${commentThread.anchor}->>'ref' = ${ref}) or (${commentThread.anchor}->>'kind' = 'text' and 'doc:' || (${commentThread.anchor}->>'docId') = ${ref})`))
				.orderBy(desc(commentThread.createdAt))
				.limit(500);
			return c.json({ threads: await Promise.all(onRef.map(dtoFor(scope.auth.user.id))) }, 200);
		}
		let containerId: string | null = null;
		if (slug) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, slug)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		const rows = await db
			.select()
			.from(commentThread)
			.where(
				and(
					eq(commentThread.workspaceId, scope.workspace.id),
					containerId ? eq(commentThread.containerId, containerId) : isNull(commentThread.containerId),
					// Threads on a place in an object (DM16) are listed by `/objects/{id}/comments`, not on a canvas.
					notInArray(sql<string>`${commentThread.anchor}->>'kind'`, [...OBJECT_ANCHOR_KINDS]),
				),
			)
			.orderBy(desc(commentThread.createdAt))
			.limit(500);
		return c.json({ threads: await Promise.all(rows.map(dtoFor(scope.auth.user.id))) }, 200);
	});

	/**
	 * An object of a project, authorised from its row (none, or a project the caller cannot open: 404). An item's id
	 * (`itm_…`) stands for the item's object, made if new, so a page that holds the item need not look it up first.
	 */
	const objectFor = async (c: Parameters<typeof requireAuth>[0], id: string, need: "view" | "edit") => {
		requireAuth(c);
		const objectId = id.startsWith("itm_") ? (await itemObjects(db, [id])).get(id) : id;
		if (!objectId) throw notFound("object_not_found");
		const [row] = await db.select().from(object).where(eq(object.id, objectId));
		if (!row || row.deletedAt) throw notFound("object_not_found");
		if (!row.projectId) throw new RequestError(400, "not_commentable", "Only things of a project take comments.");
		return { row, scope: await requireWorkspace(c, row.projectId, need) };
	};

	v1.openapi(objectList, async (c) => {
		const { row, scope } = await objectFor(c, c.req.valid("param").id, "view");
		const rows = await db.select().from(commentThread).where(eq(commentThread.objectId, row.id)).orderBy(desc(commentThread.createdAt)).limit(500);
		return c.json({ threads: await Promise.all(rows.map(dtoFor(scope.auth.user.id))), objectId: row.id, projectId: row.projectId }, 200);
	});

	v1.openapi(objectStart, async (c) => {
		const { row: obj, scope } = await objectFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		const [row] = await db.insert(commentThread).values({ workspaceId: scope.workspace.id, containerId: null, objectId: obj.id, anchor: body.anchor, createdBy: scope.auth.user.id }).returning();
		const [first] = await db.insert(comment).values({ threadId: row!.id, userId: scope.auth.user.id, body: body.body, attachments: body.attachments }).returning({ id: comment.id });
		await commentWritten(db, { thread: row!, commentId: first!.id, body: body.body, userId: scope.auth.user.id });
		await tell(scope, row!, scope.auth.user.id, body.body, false);
		return c.json(await announce(row!, scope.auth.user.id), 200);
	});

	v1.openapi(start, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		let containerId: string | null = null;
		// A line of a diff is in one project's worktree: the thread is that project's.
		if ((OBJECT_ANCHOR_KINDS as readonly string[]).includes(body.anchor.kind)) throw new RequestError(400, "object_anchor", "Comment on a place in an object with POST /v1/objects/{id}/comments.");
		if (body.anchor.kind === "diff" && !body.container) throw new RequestError(400, "container_required", "A comment on a diff needs its project.");
		if (body.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, body.container)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		const objectId = await objectOfThread(db, { workspaceId: scope.workspace.id, containerId, anchor: body.anchor });
		const [row] = await db.insert(commentThread).values({ workspaceId: scope.workspace.id, containerId, objectId, anchor: body.anchor, createdBy: scope.auth.user.id }).returning();
		const [first] = await db.insert(comment).values({ threadId: row!.id, userId: scope.auth.user.id, body: body.body, attachments: body.attachments }).returning({ id: comment.id });
		await commentWritten(db, { thread: row!, commentId: first!.id, body: body.body, userId: scope.auth.user.id });
		await tell(scope, row!, scope.auth.user.id, body.body, false);
		return c.json(await announce(row!, scope.auth.user.id), 200);
	});

	v1.openapi(reply, async (c) => {
		const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
		const { body, attachments } = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		// Answering a resolved thread opens it again.
		const next = await addComment(deps, row, { userId: scope.auth.user.id }, body, attachments);
		await tell(scope, next, scope.auth.user.id, body, true);
		return c.json(await announce(next, scope.auth.user.id), 200);
	});

	for (const [route, resolved] of [[resolve, true], [reopen, false]] as const) {
		v1.openapi(route, async (c) => {
			const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
			await setThreadResolved(deps, row, resolved, { userId: scope.auth.user.id });
			const [next] = await db.select().from(commentThread).where(eq(commentThread.id, row.id));
			return c.json(await threadDto(deps, next ?? row, scope.auth.user.id), 200);
		});
	}

	const ownComment = async (c: Parameters<typeof requireAuth>[0], id: string) => {
		const auth = requireAuth(c);
		const [found] = await db.select({ c: comment, t: commentThread }).from(comment).innerJoin(commentThread, eq(commentThread.id, comment.threadId)).where(eq(comment.id, id));
		if (!found || found.c.deletedAt) throw notFound("not_found");
		const scope = await requireWorkspace(c, found.t.workspaceId, "view");
		return { found, scope, mine: found.c.userId === auth.user.id };
	};

	v1.openapi(edit, async (c) => {
		const { found, scope, mine } = await ownComment(c, c.req.valid("param").id);
		if (!mine || !canEditWorkspace(scope.role)) throw new RequestError(403, "forbidden", "Only its author can change a comment.");
		await db.update(comment).set({ body: c.req.valid("json").body, editedAt: new Date() }).where(eq(comment.id, found.c.id));
		await commentWritten(db, { thread: found.t, commentId: found.c.id, body: c.req.valid("json").body, userId: scope.auth.user.id });
		return c.json(await announce(found.t, scope.auth.user.id), 200);
	});

	v1.openapi(remove, async (c) => {
		const { found, scope, mine } = await ownComment(c, c.req.valid("param").id);
		if (!(mine && canEditWorkspace(scope.role)) && scope.role !== "owner") throw new RequestError(403, "forbidden", "Only its author or a workspace owner can delete a comment.");
		await db.update(comment).set({ deletedAt: new Date() }).where(eq(comment.id, found.c.id));
		await commentRemoved(db, found.t.workspaceId, found.c.id);
		// A thread with nothing left in it goes.
		const left = await db.select({ id: comment.id }).from(comment).where(and(eq(comment.threadId, found.t.id), isNull(comment.deletedAt)));
		if (left.length === 0) {
			await db.delete(commentThread).where(eq(commentThread.id, found.t.id));
			announceThreadDeleted({ broker }, found.t);
		} else await announceThread(deps, found.t);
		return c.json({ ok: true as const }, 200);
	});

	/** Reacting is writing: people who can edit the workspace (or the thread's project) do it. */
	v1.openapi(react, async (c) => {
		requireAuth(c);
		const [found] = await db.select({ id: comment.id, threadId: comment.threadId, deletedAt: comment.deletedAt }).from(comment).where(eq(comment.id, c.req.valid("param").id));
		if (!found || found.deletedAt) throw notFound("not_found");
		const { row, scope } = await threadFor(c, found.threadId, "edit");
		const me = scope.auth.user.id;
		const { reaction } = c.req.valid("json");
		await deps.limiter.hit(`comment-react:${me}`, { max: 300, windowMs: 10 * 60_000 });
		const mine = and(eq(commentReaction.commentId, found.id), eq(commentReaction.userId, me), eq(commentReaction.reaction, reaction));
		const [had] = await db.select({ id: commentReaction.commentId }).from(commentReaction).where(mine);
		if (had) await db.delete(commentReaction).where(mine);
		else await db.insert(commentReaction).values({ commentId: found.id, userId: me, reaction }).onConflictDoNothing();
		return c.json(await announce(row, me), 200);
	});

	/** Muting is the reader's own: anyone who can read the thread mutes it for themselves. */
	v1.openapi(mute, async (c) => {
		const { row, scope } = await threadFor(c, c.req.valid("param").id, "view");
		const me = scope.auth.user.id;
		if (c.req.valid("json").muted) await db.insert(commentThreadMute).values({ threadId: row.id, userId: me }).onConflictDoNothing();
		else await db.delete(commentThreadMute).where(and(eq(commentThreadMute.threadId, row.id), eq(commentThreadMute.userId, me)));
		return c.json(await threadDto(deps, row, me), 200);
	});
}

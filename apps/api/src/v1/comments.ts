import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { CommentThread, EditCommentBody, Ok, ReplyBody, StartThreadBody } from "@yard/shared/contract";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentThread, container, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { addComment, announceThread, setThreadResolved, tellAboutComment, threadDto, type ThreadRow } from "../lib/comments.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { pageStanding, projectPageStanding } from "../lib/pages/access.ts";
import { requireWorkspace, type WorkspaceScope } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["comments"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const Thread = jsonRes(CommentThread);

const list = createRoute({ method: "get", path: "/workspaces/{ws}/comments", tags, summary: "Comment threads on the workspace canvas, or on a project's canvas and spec", request: { params: WsParam, query: z.object({ container: z.string().optional() }) }, responses: { 200: jsonRes(z.object({ threads: z.array(CommentThread) })), ...errorResponses } });
const start = createRoute({ method: "post", path: "/workspaces/{ws}/comments", tags, summary: "Start a comment thread on a block or a passage", request: { params: WsParam, body: jsonBody(StartThreadBody) }, responses: { 200: Thread, ...errorResponses } });
const reply = createRoute({ method: "post", path: "/comment-threads/{id}/comments", tags, summary: "Answer in a comment thread", request: { params: IdParam, body: jsonBody(ReplyBody) }, responses: { 200: Thread, ...errorResponses } });
const resolve = createRoute({ method: "post", path: "/comment-threads/{id}/resolve", tags, summary: "Mark a thread resolved", request: { params: IdParam }, responses: { 200: Thread, ...errorResponses } });
const reopen = createRoute({ method: "post", path: "/comment-threads/{id}/reopen", tags, summary: "Open a resolved thread again", request: { params: IdParam }, responses: { 200: Thread, ...errorResponses } });
const edit = createRoute({ method: "patch", path: "/comments/{id}", tags, summary: "Change your own comment", request: { params: IdParam, body: jsonBody(EditCommentBody) }, responses: { 200: Thread, ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/comments/{id}", tags, summary: "Delete your comment (workspace owners: any comment)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });


/**
 * Comments on canvas blocks and on passages of specs and notes. Anyone who
 * can see the workspace reads them; people who can edit it write them.
 * Everyone looking at the workspace sees changes live (`comment.thread`);
 * people mentioned with `@name` and the others in a thread are notified.
 */
export function registerCommentRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	const { broker } = deps;
	const toDto = (row: ThreadRow) => threadDto(deps, row);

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
		// On a page, whoever may open it comments on it: anyone who can see the workspace, and the people it was shared with.
		if (row.anchor.kind === "page" && row.containerId) {
			const auth = requireAuth(c);
			const page = await deps.pages.row(row.containerId, row.anchor.path);
			const standing = page ? await pageStanding(db, auth.user.id, page) : await projectPageStanding(db, auth.user.id, workspaceId);
			if (!standing) throw notFound("not_found");
			const [ws] = await db.select({ orgId: workspace.orgId, name: workspace.name }).from(workspace).where(eq(workspace.id, workspaceId));
			return { row, userId: auth.user.id, at: { orgId: ws!.orgId, workspaceName: ws!.name } };
		}
		const scope = await requireWorkspace(c, workspaceId, need);
		return { row, userId: scope.auth.user.id, at: { orgId: scope.org.id, workspaceName: scope.workspace.name } };
	};

	/** Tells everyone looking at the workspace, and returns the thread as it is now. */
	const announce = (row: ThreadRow) => announceThread(deps, row);

	/** Notifies people `@`-mentioned in `body` and, for a reply, the others in the thread. */
	const tell = async (at: { orgId: string; workspaceName: string }, row: ThreadRow, authorId: string, body: string, isReply: boolean) => {
		const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, authorId));
		await tellAboutComment(deps, at, row, { id: authorId, name: author?.name ?? "Someone" }, body, isReply);
	};
	const atOf = (scope: WorkspaceScope) => ({ orgId: scope.org.id, workspaceName: scope.workspace.name });

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const slug = c.req.valid("query").container;
		let containerId: string | null = null;
		if (slug) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, slug)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		const rows = await db
			.select()
			.from(commentThread)
			.where(and(eq(commentThread.workspaceId, scope.workspace.id), containerId ? eq(commentThread.containerId, containerId) : isNull(commentThread.containerId)))
			.orderBy(desc(commentThread.createdAt))
			.limit(500);
		return c.json({ threads: await Promise.all(rows.map(toDto)) }, 200);
	});

	v1.openapi(start, async (c) => {
		const body = c.req.valid("json");
		// A page is commented on by anyone who can see its workspace, viewers included.
		const scope = await requireWorkspace(c, c.req.valid("param").ws, body.anchor.kind === "page" ? "view" : "edit");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		let containerId: string | null = null;
		// A line of a diff is in one project's worktree: the thread is that project's.
		if ((body.anchor.kind === "diff" || body.anchor.kind === "page") && !body.container) throw new RequestError(400, "container_required", "A comment on a diff or a page needs its project.");
		if (body.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, body.container)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		const [row] = await db.insert(commentThread).values({ workspaceId: scope.workspace.id, containerId, anchor: body.anchor, createdBy: scope.auth.user.id }).returning();
		await db.insert(comment).values({ threadId: row!.id, userId: scope.auth.user.id, body: body.body, attachments: body.attachments });
		await tell(atOf(scope), row!, scope.auth.user.id, body.body, false);
		return c.json(await announce(row!), 200);
	});

	v1.openapi(reply, async (c) => {
		const { row, userId, at } = await threadFor(c, c.req.valid("param").id, "edit");
		const { body, attachments } = c.req.valid("json");
		await deps.limiter.hit(`comment:${userId}`, { max: 120, windowMs: 10 * 60_000 });
		// Answering a resolved thread opens it again.
		const next = await addComment(deps, row, { userId }, body, attachments);
		await tell(at, next, userId, body, true);
		return c.json(await announce(next), 200);
	});

	for (const [route, resolved] of [[resolve, true], [reopen, false]] as const) {
		v1.openapi(route, async (c) => {
			const { row, userId } = await threadFor(c, c.req.valid("param").id, "edit");
			return c.json(await setThreadResolved(deps, row, resolved, { userId }), 200);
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
		return c.json(await announce(found.t), 200);
	});

	v1.openapi(remove, async (c) => {
		const { found, scope, mine } = await ownComment(c, c.req.valid("param").id);
		if (!(mine && canEditWorkspace(scope.role)) && scope.role !== "owner") throw new RequestError(403, "forbidden", "Only its author or a workspace owner can delete a comment.");
		await db.update(comment).set({ deletedAt: new Date() }).where(eq(comment.id, found.c.id));
		// A thread with nothing left in it goes.
		const left = await db.select({ id: comment.id }).from(comment).where(and(eq(comment.threadId, found.t.id), isNull(comment.deletedAt)));
		if (left.length === 0) {
			await db.delete(commentThread).where(eq(commentThread.id, found.t.id));
			broker.publish(`ws:${found.t.workspaceId}`, "comment.thread", { id: found.t.id, deleted: true });
		} else await announce(found.t);
		return c.json({ ok: true as const }, 200);
	});
}

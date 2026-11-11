import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, projectHref, RequestError, workspaceHref } from "@yard/shared";
import { CommentThread, EditCommentBody, mentionsIn, Ok, ReplyBody, StartThreadBody } from "@yard/shared/contract";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentThread, container, org, orgMember, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify, settle, subjects } from "../lib/notify.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace, workspaceAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";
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

type ThreadRow = typeof commentThread.$inferSelect;

const MAX_MENTIONS = 10;

/**
 * Comments on canvas blocks and on passages of specs and notes. Anyone who
 * can see the workspace reads them; people who can edit it write them.
 * Everyone looking at the workspace sees changes live (`comment.thread`);
 * people mentioned with `@name` and the others in a thread are notified.
 */
export function registerCommentRoutes(v1: App, deps: AppDeps): void {
	const { db, broker } = deps;

	const toDto = async (row: ThreadRow): Promise<z.infer<typeof CommentThread>> => {
		const rows = await db.select({ c: comment, author: { id: user.id, name: user.name } }).from(comment).leftJoin(user, eq(user.id, comment.userId)).where(eq(comment.threadId, row.id)).orderBy(asc(comment.createdAt));
		const [resolver] = row.resolvedBy ? await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, row.resolvedBy)) : [];
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			containerId: row.containerId,
			anchor: row.anchor,
			resolved: !!row.resolvedAt,
			resolvedBy: resolver ?? null,
			createdAt: row.createdAt.toISOString(),
			comments: rows.map(({ c, author }) => ({ id: c.id, author: author?.id ? author : c.agentId ? { id: c.agentId, name: c.agentName ?? "Agent" } : null, body: c.deletedAt ? "" : c.body, attachments: c.deletedAt ? [] : c.attachments, createdAt: c.createdAt.toISOString(), editedAt: c.editedAt?.toISOString() ?? null, deleted: !!c.deletedAt })),
		};
	};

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

	/** Tells everyone looking at the workspace, and returns the thread as it is now. */
	const announce = async (row: ThreadRow) => {
		const dto = await toDto(row);
		broker.publish(`ws:${row.workspaceId}`, "comment.thread", dto);
		return dto;
	};

	/** Notifies people `@`-mentioned in `body` and, for a reply, the others in the thread. */
	const tell = async (scope: WorkspaceScope, row: ThreadRow, authorId: string, body: string, isReply: boolean) => {
		const members = await db.select({ id: user.id, name: user.name, email: user.email }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(eq(orgMember.orgId, scope.org.id));
		const mentioned = new Set(mentionsIn(body));
		// `@email` names one person. `@first-name` only when exactly one member is called that: "@anna" in an org with
		// two Annas tells neither (write the email then). At most ten people per comment, as Eye of Horus does.
		const first = (m: { name: string }) => m.name.split(/\s+/)[0]!.toLowerCase();
		const unique = (word: string) => members.filter((m) => first(m) === word).length === 1;
		const to = new Set(members.filter((m) => mentioned.has(m.email.toLowerCase()) || (mentioned.has(first(m)) && unique(first(m)))).slice(0, MAX_MENTIONS).map((m) => m.id));
		if (isReply) for (const r of await db.selectDistinct({ id: comment.userId }).from(comment).where(eq(comment.threadId, row.id))) if (r.id) to.add(r.id);
		to.delete(authorId);
		if (to.size === 0) return;
		const [ws] = await db.select({ slug: workspace.slug, orgSlug: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select({ slug: container.slug }).from(container).where(eq(container.id, row.containerId)) : [];
		const href = !ws ? "/" : ctr ? projectHref(ws.orgSlug, ws.slug, ctr.slug, { ...(row.anchor.kind === "diff" ? { tab: "changes" } : {}), comment: row.id }) : workspaceHref(ws.orgSlug, ws.slug, { comment: row.id });
		const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, authorId));
		for (const userId of to) {
			// Only people who can still see the workspace are told.
			if (!(await workspaceAccess(db, userId, row.workspaceId))) continue;
			await notify(deps, { userId, workspaceId: row.workspaceId, kind: "needs_input", title: `${author?.name ?? "Someone"} ${mentioned.size && !isReply ? "mentioned you" : "commented"} in ${scope.workspace.name}`, body: body.slice(0, 280), href, email: "comments", subject: subjects.thread(row.id) }).catch(() => {});
		}
	};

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
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		let containerId: string | null = null;
		// A line of a diff is in one project's worktree: the thread is that project's.
		if (body.anchor.kind === "diff" && !body.container) throw new RequestError(400, "container_required", "A comment on a diff needs its project.");
		if (body.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, body.container)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		const [row] = await db.insert(commentThread).values({ workspaceId: scope.workspace.id, containerId, anchor: body.anchor, createdBy: scope.auth.user.id }).returning();
		await db.insert(comment).values({ threadId: row!.id, userId: scope.auth.user.id, body: body.body, attachments: body.attachments });
		await tell(scope, row!, scope.auth.user.id, body.body, false);
		return c.json(await announce(row!), 200);
	});

	v1.openapi(reply, async (c) => {
		const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
		const { body, attachments } = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		await db.insert(comment).values({ threadId: row.id, userId: scope.auth.user.id, body, attachments });
		// Answering a resolved thread opens it again.
		const [next] = row.resolvedAt ? await db.update(commentThread).set({ resolvedAt: null, resolvedBy: null }).where(eq(commentThread.id, row.id)).returning() : [row];
		await tell(scope, next!, scope.auth.user.id, body, true);
		return c.json(await announce(next!), 200);
	});

	for (const [route, resolved] of [[resolve, true], [reopen, false]] as const) {
		v1.openapi(route, async (c) => {
			const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
			const [next] = await db.update(commentThread).set(resolved ? { resolvedAt: new Date(), resolvedBy: scope.auth.user.id } : { resolvedAt: null, resolvedBy: null }).where(eq(commentThread.id, row.id)).returning();
			// Resolved: the mentions and replies in it no longer ask for anyone (reopening does not bring them back).
			if (resolved) await settle(deps, subjects.thread(row.id));
			return c.json(await announce(next!), 200);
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

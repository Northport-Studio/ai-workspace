import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, newId, notFound, RequestError } from "@yard/shared";
import { CommentThread, EditCommentBody, mentionsIn, Ok, ReplyBody, StartThreadBody } from "@yard/shared/contract";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentThread, container, org, orgMember, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify } from "../lib/notify.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace, workspaceAccess, type WorkspaceScope } from "../lib/workspace-scope.ts";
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
	const { db, broker, links } = deps;

	/** Whether a workspace's org keeps content private: its comments' text is then on the runner. */
	const isPrivate = async (workspaceId: string) => {
		const [row] = await db.select({ on: org.privateContent }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, workspaceId));
		return row?.on === true;
	};

	/**
	 * What a new comment (or a new version of one) says, as the API may hold it: its text, or, in a private workspace,
	 * nothing. There the browser gave the text to the runner (`ref`), the runner files it under this comment's id and
	 * answers only the `@` words in it, for telling people.
	 */
	const written = async (scope: WorkspaceScope, input: { body?: string; ref?: string }, ids: { commentId: string; threadId: string }) => {
		if (!(await isPrivate(scope.workspace.id))) {
			if (!input.body) throw new RequestError(400, "invalid_request", "Write the comment.");
			return { body: input.body, mentions: mentionsIn(input.body), excerpt: input.body.slice(0, 280) };
		}
		if (input.body || !input.ref) throw new RequestError(409, "private_runner", "This workspace keeps its comments on its runner: write them from a browser that can reach it.");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const { mentions } = await links.call(runnerId, "comment.claim", { workspaceId: scope.workspace.id, ref: input.ref, ...ids });
		return { body: "", mentions, excerpt: "" };
	};

	const toDto = async (row: ThreadRow): Promise<z.infer<typeof CommentThread>> => {
		const onRunner = await isPrivate(row.workspaceId);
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
			comments: rows.map(({ c, author }) => ({ id: c.id, author: author?.id ? author : null, body: c.deletedAt ? "" : c.body, createdAt: c.createdAt.toISOString(), editedAt: c.editedAt?.toISOString() ?? null, deleted: !!c.deletedAt, ...(onRunner ? { onRunner: true } : {}) })),
		};
	};

	/** The thread, and the caller's standing in its workspace (404 when they have none). */
	const threadFor = async (c: Parameters<typeof requireAuth>[0], id: string, need: "view" | "edit") => {
		const [row] = await db.select().from(commentThread).where(eq(commentThread.id, id));
		if (!row) throw notFound("not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need);
		return { row, scope };
	};

	/** Tells everyone looking at the workspace, and returns the thread as it is now. */
	const announce = async (row: ThreadRow) => {
		const dto = await toDto(row);
		broker.publish(`ws:${row.workspaceId}`, "comment.thread", dto);
		return dto;
	};

	/**
	 * Notifies people `@`-mentioned and, for a reply, the others in the thread. `excerpt` is what the notification
	 * quotes: empty in a private workspace, where it says only who commented where.
	 */
	const tell = async (scope: WorkspaceScope, row: ThreadRow, authorId: string, said: { mentions: string[]; excerpt: string }, isReply: boolean) => {
		const members = await db.select({ id: user.id, name: user.name, email: user.email }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(eq(orgMember.orgId, scope.org.id));
		const mentioned = new Set(said.mentions);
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
		const href = ws ? `/${ws.orgSlug}/w/${ws.slug}${ctr ? `/c/${ctr.slug}` : ""}?comment=${row.id}` : "/";
		const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, authorId));
		for (const userId of to) {
			// Only people who can still see the workspace are told.
			if (!(await workspaceAccess(db, userId, row.workspaceId))) continue;
			await notify(deps, { userId, workspaceId: row.workspaceId, kind: "needs_input", title: `${author?.name ?? "Someone"} ${mentioned.size && !isReply ? "mentioned you" : "commented"} in ${scope.workspace.name}`, body: said.excerpt, href, email: "comments" }).catch(() => {});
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
		if (body.container) {
			const [ctr] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, body.container)));
			if (!ctr) throw notFound("container_not_found");
			containerId = ctr.id;
		}
		// A private workspace's passage is quoted on the runner, with the comment.
		const anchor = body.ref && body.anchor.kind === "text" ? { ...body.anchor, quote: "" } : body.anchor;
		const [row] = await db.insert(commentThread).values({ workspaceId: scope.workspace.id, containerId, anchor, createdBy: scope.auth.user.id }).returning();
		const commentId = newId("cmt");
		let said: Awaited<ReturnType<typeof written>>;
		try {
			said = await written(scope, body, { commentId, threadId: row!.id });
		} catch (err) {
			await db.delete(commentThread).where(eq(commentThread.id, row!.id));
			throw err;
		}
		await db.insert(comment).values({ id: commentId, threadId: row!.id, userId: scope.auth.user.id, body: said.body });
		await tell(scope, row!, scope.auth.user.id, said, false);
		return c.json(await announce(row!), 200);
	});

	v1.openapi(reply, async (c) => {
		const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
		const input = c.req.valid("json");
		await deps.limiter.hit(`comment:${scope.auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		const commentId = newId("cmt");
		const said = await written(scope, input, { commentId, threadId: row.id });
		await db.insert(comment).values({ id: commentId, threadId: row.id, userId: scope.auth.user.id, body: said.body });
		// Answering a resolved thread opens it again.
		const [next] = row.resolvedAt ? await db.update(commentThread).set({ resolvedAt: null, resolvedBy: null }).where(eq(commentThread.id, row.id)).returning() : [row];
		await tell(scope, next!, scope.auth.user.id, said, true);
		return c.json(await announce(next!), 200);
	});

	for (const [route, resolved] of [[resolve, true], [reopen, false]] as const) {
		v1.openapi(route, async (c) => {
			const { row, scope } = await threadFor(c, c.req.valid("param").id, "edit");
			const [next] = await db.update(commentThread).set(resolved ? { resolvedAt: new Date(), resolvedBy: scope.auth.user.id } : { resolvedAt: null, resolvedBy: null }).where(eq(commentThread.id, row.id)).returning();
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
		const said = await written(scope, c.req.valid("json"), { commentId: found.c.id, threadId: found.t.id });
		await db.update(comment).set({ body: said.body, editedAt: new Date() }).where(eq(comment.id, found.c.id));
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

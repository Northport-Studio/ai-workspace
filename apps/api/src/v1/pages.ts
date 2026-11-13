import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { CommentThread, OpenPageBody, PageList, PageOpen, PagePathQuery, PageShare, PageVersions, RestorePageBody, SharedPage, SharePageBody, StartPageThreadBody } from "@yard/shared/contract";
import { and, desc, eq, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentThread } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { announceThread, threadDto } from "../lib/comments.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { linkPageStanding } from "../lib/pages/access.ts";

import { requireAuth } from "../middleware/auth.ts";

const tags = ["pages"];
const IdParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/containers/{id}/pages", tags, summary: "A project's pages (.html and .md under pages/): titles, latest versions, comments and who can open them", request: { params: IdParam }, responses: { 200: jsonRes(PageList), ...errorResponses } });
const versions = createRoute({ method: "get", path: "/containers/{id}/pages/versions", tags, summary: "Every version of a page, newest first", request: { params: IdParam, query: PagePathQuery }, responses: { 200: jsonRes(PageVersions), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/containers/{id}/pages/restore", tags, summary: "Put a version of a page back as its newest one", request: { params: IdParam, body: jsonBody(RestorePageBody) }, responses: { 200: jsonRes(PageVersions), ...errorResponses } });
const open = createRoute({ method: "post", path: "/containers/{id}/pages/open", tags, summary: "A signed address that shows a page (at a version) on the project's pages host", request: { params: IdParam, body: jsonBody(OpenPageBody) }, responses: { 200: jsonRes(PageOpen), ...errorResponses } });
const shareState = createRoute({ method: "get", path: "/containers/{id}/pages/share", tags, summary: "How a page is shared: its link, who can open it, which version", request: { params: IdParam, query: PagePathQuery }, responses: { 200: jsonRes(PageShare), ...errorResponses } });
const share = createRoute({ method: "put", path: "/containers/{id}/pages/share", tags, summary: "Share a page behind Yard's sign-in, or keep it to the project", request: { params: IdParam, body: jsonBody(SharePageBody) }, responses: { 200: jsonRes(PageShare), ...errorResponses } });
const shared = createRoute({ method: "get", path: "/pages/{id}", tags, summary: "A page reached by its private link", request: { params: IdParam }, responses: { 200: jsonRes(SharedPage), ...errorResponses } });
const openShared = createRoute({ method: "post", path: "/pages/{id}/open", tags, summary: "A signed address that shows a page reached by its link, at the version the link shows", request: { params: IdParam }, responses: { 200: jsonRes(PageOpen), ...errorResponses } });
const sharedComments = createRoute({ method: "get", path: "/pages/{id}/comments", tags, summary: "The comment threads on a page reached by its link", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ threads: z.array(CommentThread) })), ...errorResponses } });
const startShared = createRoute({ method: "post", path: "/pages/{id}/comments", tags, summary: "Comment on a place of a page reached by its link", request: { params: IdParam, body: jsonBody(StartPageThreadBody) }, responses: { 200: jsonRes(CommentThread), ...errorResponses } });

/**
 * A project's pages (docs/public/features/pages.md). In the project, anyone who can see it reads them and editors
 * restore and share them; by a page's link, whoever it was shared with opens it and comments on it, and nothing else.
 */
export function registerPageRoutes(v1: App, deps: AppDeps): void {
	const { db, pages } = deps;

	v1.openapi(list, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		const result = await pages.list(row);
		return c.json({ ...result, hostEnabled: deps.pageHost.enabled }, 200);
	});

	v1.openapi(versions, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json({ versions: await pages.versions(row, c.req.valid("query").path) }, 200);
	});

	v1.openapi(restore, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		const { path, sha } = c.req.valid("json");
		return c.json({ versions: await pages.restore(row, path, sha, { id: scope.auth.user.id, name: scope.auth.user.name }) }, 200);
	});

	v1.openapi(open, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		const { path, sha } = c.req.valid("json");
		const { url, redirect, expiresAt } = await deps.pageHost.openForProject(requireAuth(c).user.id, row, path, sha ?? null);
		return c.json({ url, redirect, expiresAt }, 200);
	});

	v1.openapi(shareState, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "view");
		const canEdit = (scope.role === "owner" || scope.role === "editor") && !scope.seatLimited;
		return c.json(await pages.shareState(row, c.req.valid("query").path, canEdit), 200);
	});

	v1.openapi(share, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		return c.json(await pages.share(row, scope.auth.user.id, c.req.valid("json")), 200);
	});

	/** A page by its link, and the visitor's standing on it; 404 when the link opens nothing for them. */
	const byLink = async (c: Parameters<typeof requireAuth>[0], id: string) => {
		const auth = requireAuth(c);
		const row = await pages.byId(id);
		if (!row) throw notFound("not_found");
		const project = await deps.containers.byId(row.containerId);
		if (!project || project.deletedAt || project.workspaceId !== row.workspaceId) throw notFound("not_found");
		const standing = await linkPageStanding(db, auth.user.id, row);
		if (!standing) throw notFound("not_found");
		return { auth, row, project, standing };
	};

	v1.openapi(shared, async (c) => {
		const { row, project, standing } = await byLink(c, c.req.valid("param").id);
		return c.json(await pages.shared(row, project, standing), 200);
	});

	v1.openapi(openShared, async (c) => {
		const { auth, row, project } = await byLink(c, c.req.valid("param").id);
		const { url, redirect, expiresAt } = await deps.pageHost.openForLink(auth.user.id, project, row);
		return c.json({ url, redirect, expiresAt }, 200);
	});

	v1.openapi(sharedComments, async (c) => {
		const { row, project } = await byLink(c, c.req.valid("param").id);
		const threads = await db
			.select()
			.from(commentThread)
			.where(and(eq(commentThread.containerId, project.id), sql`${commentThread.anchor}->>'kind' = 'page'`, sql`${commentThread.anchor}->>'path' = ${row.path}`))
			.orderBy(desc(commentThread.createdAt))
			.limit(500);
		return c.json({ threads: await Promise.all(threads.map((t) => threadDto(deps, t))) }, 200);
	});

	v1.openapi(startShared, async (c) => {
		const { auth, row, project } = await byLink(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		await deps.limiter.hit(`comment:${auth.user.id}`, { max: 120, windowMs: 10 * 60_000 });
		const anchor = { kind: "page" as const, path: row.path, sha: body.sha, x: body.x, y: body.y, ...(body.selector ? { selector: body.selector } : {}), ...(body.quote ? { quote: body.quote } : {}) };
		const [thread] = await db.insert(commentThread).values({ workspaceId: project.workspaceId, containerId: project.id, anchor, createdBy: auth.user.id }).returning();
		await db.insert(comment).values({ threadId: thread!.id, userId: auth.user.id, body: body.body, attachments: body.attachments });
		return c.json(await announceThread(deps, thread!), 200);
	});
}

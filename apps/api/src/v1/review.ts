import { createRoute, z } from "@hono/zod-openapi";
import { Ok, ReviewChecklist, ReviewReadBody, ReviewState } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";

const tags = ["review"];
const IdParam = z.object({ id: z.string() });
const ChangeParam = IdParam.extend({ changeId: z.string().min(1).max(600) });
const RepoQuery = z.object({ repo: z.string().max(100).optional() });

const get = createRoute({
	method: "get",
	path: "/containers/{id}/review",
	tags,
	summary: "The review digest of a project's repository at its current head, with this user's read ticks that still hold. A head with no digest starts one on the runner and answers `pending`: poll until `ready`",
	request: { params: IdParam, query: RepoQuery },
	responses: { 200: jsonRes(ReviewState), ...errorResponses },
});
const markRead = createRoute({
	method: "put",
	path: "/containers/{id}/review/read/{changeId}",
	tags,
	summary: "Tick a change as read by this user. The tick holds while the change keeps this content hash: a later commit that changes it clears it",
	request: { params: ChangeParam, query: RepoQuery, body: jsonBody(ReviewReadBody) },
	responses: { 200: jsonRes(Ok), ...errorResponses },
});
const clearRead = createRoute({ method: "delete", path: "/containers/{id}/review/read/{changeId}", tags, summary: "Take this user's tick off a change", request: { params: ChangeParam, query: RepoQuery }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const checklist = createRoute({
	method: "get",
	path: "/containers/{id}/review/checklist",
	tags,
	summary: "The digest's Before you deploy items as a Markdown checklist (409 `digest_not_ready` before the first digest)",
	request: { params: IdParam, query: RepoQuery },
	responses: { 200: jsonRes(ReviewChecklist), ...errorResponses },
});

export function registerReviewRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(get, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await deps.review.state(scope, row, scope.auth.user.id, c.req.valid("query").repo), 200);
	});

	v1.openapi(markRead, async (c) => {
		const { id, changeId } = c.req.valid("param");
		const { row, scope } = await requireProject(c, id, "view");
		await deps.review.markRead(scope.auth.user.id, row.id, c.req.valid("query").repo, changeId, c.req.valid("json").contentHash);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(clearRead, async (c) => {
		const { id, changeId } = c.req.valid("param");
		const { row, scope } = await requireProject(c, id, "view");
		await deps.review.clearRead(scope.auth.user.id, row.id, c.req.valid("query").repo, changeId);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(checklist, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json({ markdown: await deps.review.checklist(row, c.req.valid("query").repo) }, 200);
	});
}

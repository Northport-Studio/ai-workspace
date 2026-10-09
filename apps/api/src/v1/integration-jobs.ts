import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { IntegrationJob, IntegrationJobList, IntegrationProvider, StartIntegrationJobBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { jobDto } from "../lib/integrations/jobs.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireLive, requireWorkspace, sheetAccess } from "../lib/workspace-scope.ts";

const tags = ["integrations"];
const WsProvider = z.object({ ws: z.string(), provider: IntegrationProvider });
const WsJob = z.object({ ws: z.string(), id: z.string() });

const start = createRoute({
	method: "post",
	path: "/workspaces/{ws}/integrations/{provider}/jobs",
	tags,
	summary: "Generate an image or a video with a connected service; the result is placed on the canvas",
	request: { params: WsProvider, body: jsonBody(StartIntegrationJobBody) },
	responses: { 201: jsonRes(IntegrationJob), ...errorResponses },
});
const one = createRoute({ method: "get", path: "/workspaces/{ws}/integration-jobs/{id}", tags, summary: "One generation job", request: { params: WsJob }, responses: { 200: jsonRes(IntegrationJob), ...errorResponses } });
const list = createRoute({ method: "get", path: "/workspaces/{ws}/integration-jobs", tags, summary: "The workspace's recent generation jobs", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(IntegrationJobList), ...errorResponses } });

/**
 * Generation jobs: a connected service makes an image or a video for a canvas of the workspace. The key is the
 * caller's own, else their organization's; it never leaves the API.
 */
export function registerIntegrationJobRoutes(v1: App, deps: AppDeps): void {
	const { db, integrationJobs, limiter, containers } = deps;

	v1.openapi(start, async (c) => {
		const { ws, provider } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const body = c.req.valid("json");
		const { container: slug, sheet, near, ...input } = body;
		// The canvas it goes on is resolved from rows: a project of this workspace, or a sheet the caller may edit.
		let container: string | null = null;
		if (slug) {
			const row = await containers.bySlug(scope.workspace.id, slug);
			if (!row || row.closedAt) throw new RequestError(404, "project_not_found", "There is no open project by that name here.");
			container = row.slug;
		}
		if (sheet && !container) {
			const found = await sheetAccess(db, scope.auth.user.id, sheet);
			if (!found || found.workspace.id !== scope.workspace.id) throw new RequestError(404, "not_found", "No such sheet.");
			if (found.sheetRole === "viewer") throw new RequestError(403, "forbidden", "You have view-only access to this sheet.");
		}
		await integrationJobs.check(provider, input.type, scope.auth.user.id, scope.org.id);
		requireLive(scope, (id) => deps.links.isOnline(id));
		await limiter.hit(`integration-job:${scope.auth.user.id}`, LIMITS.integrationJob);
		const job = await integrationJobs.create({ userId: scope.auth.user.id, orgId: scope.org.id, workspaceId: scope.workspace.id, container, sheet: container ? null : (sheet ?? null), near }, provider, input);
		return c.json(jobDto(job), 201);
	});

	v1.openapi(one, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "view");
		const job = await integrationJobs.get(scope.workspace.id, id);
		if (!job) throw new RequestError(404, "not_found", "No such job.");
		return c.json(jobDto(job), 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		return c.json({ jobs: (await integrationJobs.list(scope.workspace.id)).map(jobDto) }, 200);
	});
}

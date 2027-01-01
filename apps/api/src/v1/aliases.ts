import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { AliasKind, ResolvedAlias } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { resolveForWeb } from "../lib/aliases.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const resolve = createRoute({
	method: "get",
	path: "/orgs/{org}/resolve",
	tags: ["aliases"],
	summary: "What an old or current identifier names now, and where it opens",
	request: { params: z.object({ org: z.string() }), query: z.object({ kind: AliasKind, value: z.string().min(1).max(500), project: z.string().optional() }) },
	responses: { 200: jsonRes(ResolvedAlias), ...errorResponses },
});

/** Old links keep working (plan D, DM4): a workspace slug, a `T-42`, a merged DM's id. Only inside the caller's org. */
export function registerAliasRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(resolve, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const { kind, value, project } = c.req.valid("query");
		// A project-scoped identifier needs the caller to see that project, and the project to be in this org.
		if (project) {
			const ws = await requireWorkspace(c, project);
			if (ws.workspace.orgId !== scope.org.id) throw notFound("workspace_not_found");
		}
		const found = await resolveForWeb(deps.db, scope.org.id, kind, value, project ?? null);
		if (!found) throw notFound("not_found");
		return c.json(found, 200);
	});
}

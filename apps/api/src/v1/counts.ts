import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { CountsQuery, CountsResponse } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { countsFor } from "../lib/counts.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";

const counts = createRoute({
	method: "get",
	path: "/orgs/{org}/counts",
	tags: ["shell"],
	summary: "The sidebar's counts at a scope (a project key or all): per app and view, 0 for apps not built yet",
	request: { params: z.object({ org: z.string() }), query: CountsQuery },
	responses: { 200: jsonRes(CountsResponse), ...errorResponses },
});

/** The shell's counts (plan F38). Live updates come as `counts` on the org's channel (`lib/counts.ts`). */
export function registerCountRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(counts, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const { scope: at, app } = c.req.valid("query");
		const out = await countsFor(deps.db, { orgId: scope.org.id, userId: scope.auth.user.id, orgRole: scope.role }, at, app);
		// A project the caller cannot open looks like one that does not exist.
		if (!out) throw notFound("project_not_found");
		return c.json({ scope: at, counts: out }, 200);
	});
}

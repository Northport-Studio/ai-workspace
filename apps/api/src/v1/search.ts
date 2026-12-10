/**
 * The old search path, kept for clients built against it (older CLIs): the entity search
 * (`GET /workspaces/{ws}/entities/search`) under another name.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { SearchResults } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { EntitySearchQuery, runEntitySearch } from "./entities.ts";

const search = createRoute({
	method: "get",
	path: "/workspaces/{ws}/search",
	tags: ["search"],
	deprecated: true,
	summary: "Deprecated: use GET /workspaces/{ws}/entities/search, which this answers with",
	request: { params: z.object({ ws: z.string() }), query: EntitySearchQuery },
	responses: { 200: jsonRes(SearchResults), ...errorResponses },
});

export function registerSearchRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(search, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await runEntitySearch(deps, { workspaceId: scope.workspace.id, userId: scope.auth.user.id, query: c.req.valid("query") }), 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { SearchResults } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { registerSearchIndexers } from "../lib/search-index.ts";
import { searchWorkspace } from "../lib/search.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["search"];

const search = createRoute({
	method: "get",
	path: "/workspaces/{ws}/search",
	tags,
	summary: "Find docs, tasks, cycles, messages, comments, projects, files and calendar entries by their words; only what the caller may open",
	request: {
		params: z.object({ ws: z.string() }),
		query: z.object({
			q: z.string().max(200).default(""),
			kinds: z.string().max(400).optional().openapi({ description: "Comma-separated kinds (`doc,task,file`)" }),
			cursor: z.string().max(20).optional(),
			limit: z.coerce.number().int().min(1).max(100).optional(),
		}),
	},
	responses: { 200: jsonRes(SearchResults), ...errorResponses },
});

export function registerSearchRoutes(v1: App, deps: AppDeps): void {
	registerSearchIndexers();
	v1.openapi(search, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const { q, kinds, cursor, limit } = c.req.valid("query");
		await deps.limiter.hit(`search:${scope.auth.user.id}`, { max: 600, windowMs: 60_000 });
		return c.json(await searchWorkspace(deps.db, { workspaceId: scope.workspace.id, userId: scope.auth.user.id, q, kinds: kinds?.split(",").filter(Boolean), cursor, limit }), 200);
	});
}

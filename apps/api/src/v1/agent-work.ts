/**
 * What agents are making or changing in a project, by kind: the "Being made" rows at the top of Automations,
 * Prototypes and Docs. View access; a project the caller cannot open is not found.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { AgentWorkKind, AgentWorkList } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { agentWorkOf } from "../lib/agent-work.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const list = createRoute({
	method: "get",
	path: "/projects/{project}/agent-work",
	tags: ["items"],
	summary: "What agents are making or changing in a project now, of one kind (automation, prototype, doc) or all",
	request: { params: z.object({ project: z.string() }), query: z.object({ kind: AgentWorkKind.optional() }) },
	responses: { 200: jsonRes(AgentWorkList), ...errorResponses },
});

export function registerAgentWorkRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json({ work: await agentWorkOf(deps.db, scope.workspace.id, scope.auth.user.id, c.req.valid("query").kind) }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { AgentAccount, SetAgentCapBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { toAgentAccount } from "../lib/agents.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["agent accounts"];

const setCap = createRoute({
	method: "put",
	path: "/agent-accounts/{id}/cap",
	tags,
	summary: "Set or clear one of the caller's agent accounts' monthly spend cap, and whether its turns pause or fall back to the next account at it",
	request: { params: z.object({ id: z.string() }), body: jsonBody(SetAgentCapBody) },
	responses: { 200: jsonRes(AgentAccount), ...errorResponses },
});

export function registerAgentUsageRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(setCap, async (c) => {
		const auth = requireAuth(c);
		const id = c.req.valid("param").id;
		const row = await deps.agents.setCap(auth.user.id, id, c.req.valid("json"));
		return c.json(toAgentAccount(row, (await deps.agents.linksOf(auth.user.id)).get(row.id) ?? []), 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { ContinueInvestigationBody, ContinueInvestigationResult, CreateInvestigationBody, Investigation, InvestigationList } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireLive, requireSheet, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["investigations"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const create = createRoute({
	method: "post",
	path: "/workspaces/{ws}/investigations",
	tags,
	summary: "Ask a question an agent answers by reading repositories: makes a doc of the workspace for its answer, a record of the investigation and a chat bound to it, and sends the question as the chat's first message",
	description: "Needs edit rights and a live runner, like adding a canvas. The investigation's state (`running`, `finished`, `failed`) follows the chat's turns and arrives as `sheets.changed`; a follow-up is a message in the chat (`POST /v1/chats/{id}/messages`).",
	request: { params: WsParam, body: jsonBody(CreateInvestigationBody) },
	responses: { 200: jsonRes(Investigation), ...errorResponses },
});
const list = createRoute({ method: "get", path: "/workspaces/{ws}/investigations", tags, summary: "The workspace's investigations you may open, newest first, each with its state", request: { params: WsParam }, responses: { 200: jsonRes(InvestigationList), ...errorResponses } });
const go = createRoute({
	method: "post",
	path: "/investigations/{id}/continue",
	tags,
	summary: "Go on from an investigation (`id`: its tab) with every block of its tab as context: start work or write a spec (a project), or build a prototype (a prototype block on the tab, asked through its own chat)",
	request: { params: IdParam, body: jsonBody(ContinueInvestigationBody) },
	responses: { 200: jsonRes(ContinueInvestigationResult), ...errorResponses },
});

/**
 * Investigations: a question, the doc the agent writes its answer into, and the chat bound to the investigation's
 * record. Making one and going on from one take edit rights (on the workspace, on the record) and a live runner; the
 * list shows only those the person may open. Deleting the tab (`DELETE /v1/sheets/{id}`) closes its chat.
 */
export function registerInvestigationRoutes(v1: App, deps: AppDeps): void {
	const { chats, containers, links, limiter } = deps;

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		return c.json(await chats.investigations.create(scope.workspace, runnerId, scope.auth.user, c.req.valid("json")), 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ investigations: await chats.investigations.list(scope.workspace.id, { userId: scope.auth.user.id, role: scope.role }) }, 200);
	});

	v1.openapi(go, async (c) => {
		// A tab the person may not open is not found, like any tab (`sheet_not_found`); so is one that is no investigation.
		const scope = await requireSheet(c, c.req.valid("param").id, "edit");
		if (scope.sheet.kind !== "investigation") throw notFound("investigation_not_found");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		await limiter.hit(body.as === "prototype" ? `chat:${scope.auth.user.id}` : `container:${scope.auth.user.id}`, body.as === "prototype" ? LIMITS.chatSend : LIMITS.containerCreate);
		const result = await chats.investigations.continue(scope.sheet, scope.workspace, runnerId, scope.auth.user, body);
		if (result.kind === "prototype") return c.json(result, 200);
		return c.json({ kind: "project" as const, container: await containers.toDto(result.container) }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { CreateMcpServerBody, McpServer, McpServerList, McpTestResult, Ok, UpdateMcpServerBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { MCP_UNSUPPORTED_AGENTS } from "../lib/integrations/mcp.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["integrations"];
const Id = z.object({ id: z.string() });
const Org = z.object({ org: z.string() });
const OrgId = z.object({ org: z.string(), id: z.string() });

const mine = createRoute({ method: "get", path: "/me/mcp-servers", tags, summary: "MCP servers you added for your agents", responses: { 200: jsonRes(McpServerList), ...errorResponses } });
const addMine = createRoute({ method: "post", path: "/me/mcp-servers", tags, summary: "Add an MCP server for your agents", request: { body: jsonBody(CreateMcpServerBody) }, responses: { 200: jsonRes(McpServer), ...errorResponses } });
const editMine = createRoute({ method: "patch", path: "/me/mcp-servers/{id}", tags, summary: "Change one of your MCP servers", request: { params: Id, body: jsonBody(UpdateMcpServerBody) }, responses: { 200: jsonRes(McpServer), ...errorResponses } });
const removeMine = createRoute({ method: "delete", path: "/me/mcp-servers/{id}", tags, summary: "Remove one of your MCP servers", request: { params: Id }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const orgs = createRoute({ method: "get", path: "/orgs/{org}/mcp-servers", tags, summary: "MCP servers the organization added for its members' agents", request: { params: Org }, responses: { 200: jsonRes(McpServerList), ...errorResponses } });
const addOrg = createRoute({ method: "post", path: "/orgs/{org}/mcp-servers", tags, summary: "Add an MCP server for everyone's agents (org admins)", request: { params: Org, body: jsonBody(CreateMcpServerBody) }, responses: { 200: jsonRes(McpServer), ...errorResponses } });
const editOrg = createRoute({ method: "patch", path: "/orgs/{org}/mcp-servers/{id}", tags, summary: "Change an organization's MCP server (org admins)", request: { params: OrgId, body: jsonBody(UpdateMcpServerBody) }, responses: { 200: jsonRes(McpServer), ...errorResponses } });
const removeOrg = createRoute({ method: "delete", path: "/orgs/{org}/mcp-servers/{id}", tags, summary: "Remove an organization's MCP server (org admins)", request: { params: OrgId }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const test = createRoute({
	method: "post",
	path: "/workspaces/{ws}/mcp-servers/{id}/test",
	tags,
	summary: "List an MCP server's tools once, from inside the workspace's box",
	request: { params: z.object({ ws: z.string(), id: z.string() }) },
	responses: { 200: jsonRes(McpTestResult), ...errorResponses },
});

/**
 * MCP servers for agents: an organization's, used by every member's turns, and a person's own, which win over the
 * organization's of the same name. Secret values are never returned. API keys are refused on all of them.
 */
export function registerMcpServerRoutes(v1: App, deps: AppDeps): void {
	const { mcpServers, limiter } = deps;
	const list = async (scope: "org" | "user", owner: string) => ({ servers: await mcpServers.list(scope, owner), unsupportedAgents: MCP_UNSUPPORTED_AGENTS });

	v1.openapi(mine, async (c) => c.json(await list("user", requireAuth(c).user.id), 200));

	v1.openapi(addMine, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`mcp:${auth.user.id}`, LIMITS.integrationConnect);
		return c.json(await mcpServers.create("user", auth.user.id, auth.user.id, c.req.valid("json")), 200);
	});

	v1.openapi(editMine, async (c) => {
		const auth = requireAuth(c);
		return c.json(await mcpServers.update("user", auth.user.id, c.req.valid("param").id, c.req.valid("json")), 200);
	});

	v1.openapi(removeMine, async (c) => {
		const auth = requireAuth(c);
		await mcpServers.remove("user", auth.user.id, c.req.valid("param").id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(orgs, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await list("org", scope.org.id), 200);
	});

	v1.openapi(addOrg, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		await limiter.hit(`mcp:${scope.auth.user.id}`, LIMITS.integrationConnect);
		return c.json(await mcpServers.create("org", scope.org.id, scope.auth.user.id, c.req.valid("json")), 200);
	});

	v1.openapi(editOrg, async (c) => {
		const { org, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		return c.json(await mcpServers.update("org", scope.org.id, id, c.req.valid("json")), 200);
	});

	v1.openapi(removeOrg, async (c) => {
		const { org, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		await mcpServers.remove("org", scope.org.id, id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(test, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const row = await mcpServers.visible(scope.auth.user.id, scope.org.id, id);
		const runnerId = requireLive(scope, (runner) => deps.links.isOnline(runner));
		await limiter.hit(`mcp-test:${scope.auth.user.id}`, LIMITS.linkPreview);
		return c.json(await deps.links.call(runnerId, "mcp.test", { workspaceId: scope.workspace.id, server: await mcpServers.resolve(row) }, { timeoutMs: 60_000 }), 200);
	});
}

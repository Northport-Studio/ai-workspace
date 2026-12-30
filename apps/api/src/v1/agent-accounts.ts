import { createRoute, z } from "@hono/zod-openapi";
import { AgentAccount, AgentAccountWorkspaceParam, AgentLoginCodeBody, AgentLoginState, AgentLoginTerminal, AgentProvider, CreateAgentAccountBody, Ok, RenameAgentAccountBody, StartAgentLoginBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { toAgentAccount } from "../lib/agents.ts";
import { monthSpend } from "../lib/agent-usage.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireAuth } from "../middleware/auth.ts";
import { workspaceModAgents } from "../lib/mods/agents.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["agent accounts"];
const IdParam = z.object({ id: z.string() });
const CatalogEntry = z.object({ provider: AgentProvider, name: z.string(), mod: z.string().optional().openapi({ description: "The mod that adds this agent (`agents` in its mod.json): it needs no account, its key is the mod's secret" }), login: z.enum(["code", "device", "none"]), experimental: z.boolean().optional(), models: z.array(z.object({ id: z.string(), name: z.string() })), defaultModel: z.string(), efforts: z.array(z.string()) });

const catalog = createRoute({ method: "get", path: "/agent/catalog", tags, request: { query: z.object({ workspace: z.string().optional().openapi({ description: "Also list the agents this workspace's mods add" }) }) }, summary: "Agents that can be connected, with their models: for Codex, the ones its CLI offers the caller's account, once it said. An empty defaultModel: the CLI's own default for the account.", responses: { 200: jsonRes(z.object({ agents: z.array(CatalogEntry) })), ...errorResponses } });
const list = createRoute({ method: "get", path: "/agent-accounts", tags, summary: "The caller's agent accounts", responses: { 200: jsonRes(z.object({ accounts: z.array(AgentAccount) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/agent-accounts", tags, summary: "Add an agent account (then sign it in)", request: { body: jsonBody(CreateAgentAccountBody) }, responses: { 200: jsonRes(AgentAccount), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/agent-accounts/{id}", tags, summary: "Remove an agent account and its stored credentials", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rename = createRoute({ method: "patch", path: "/agent-accounts/{id}", tags, summary: "Rename an agent account", request: { params: IdParam, body: jsonBody(RenameAgentAccountBody) }, responses: { 200: jsonRes(AgentAccount), ...errorResponses } });
const activate = createRoute({ method: "put", path: "/agent-accounts/{id}/active", tags, summary: "Use this account for its agent's turns", request: { params: IdParam }, responses: { 200: jsonRes(AgentAccount), ...errorResponses } });
const link = createRoute({ method: "put", path: "/agent-accounts/{id}/workspaces/{ws}", tags, summary: "Pin this account to a workspace: it runs only there", request: { params: AgentAccountWorkspaceParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const unlink = createRoute({ method: "delete", path: "/agent-accounts/{id}/workspaces/{ws}", tags, summary: "Unpin this account from a workspace", request: { params: AgentAccountWorkspaceParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const loginStart = createRoute({ method: "post", path: "/agent-accounts/{id}/login", tags, summary: "Start signing in (runs the agent's own login on a runner)", request: { params: IdParam, body: jsonBody(StartAgentLoginBody) }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginStatus = createRoute({ method: "get", path: "/agent-accounts/{id}/login", tags, summary: "Where the sign-in stands", request: { params: IdParam }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginCode = createRoute({ method: "post", path: "/agent-accounts/{id}/login/code", tags, summary: "Submit the code the provider showed", request: { params: IdParam, body: jsonBody(AgentLoginCodeBody) }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginTerminal = createRoute({ method: "post", path: "/agent-accounts/{id}/login/terminal", tags, summary: "Open the running sign-in's CLI as a terminal, to drive it by hand (the caller's own sign-in only)", request: { params: IdParam }, responses: { 200: jsonRes(AgentLoginTerminal), ...errorResponses } });
const loginCancel = createRoute({ method: "post", path: "/agent-accounts/{id}/login/cancel", tags, summary: "Abandon the sign-in", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerAgentAccountRoutes(v1: App, deps: AppDeps): void {
	const { agents, env, limiter } = deps;

	v1.openapi(catalog, async (c) => {
		const auth = requireAuth(c);
		// Codex lists what its CLI offers the caller's account, once it said (a ChatGPT plan offers fewer models than an API key).
		const builtin = await agents.catalogFor(auth.user.id, !!env.YARD_ENABLE_FAKE_AGENT);
		const ws = c.req.valid("query").workspace;
		if (!ws) return c.json({ agents: builtin }, 200);
		const scope = await requireWorkspace(c, ws);
		const fromMods = await workspaceModAgents(deps, { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: auth.user.id });
		return c.json({ agents: [...builtin, ...fromMods.map((a) => ({ provider: a.provider, name: a.label, mod: a.mod, login: "none" as const, models: [], defaultModel: "", efforts: [] }))] }, 200);
	});

	v1.openapi(list, async (c) => {
		const auth = requireAuth(c);
		const [rows, links] = await Promise.all([agents.list(auth.user.id), agents.linksOf(auth.user.id)]);
		const spent = await monthSpend(deps.db, rows.map((r) => r.id));
		return c.json({ accounts: rows.map((row) => toAgentAccount(row, links.get(row.id), spent.get(row.id) ?? 0)) }, 200);
	});

	v1.openapi(create, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		if (body.apiKey || body.sealedApiKey) await limiter.hit(`agent-login:${auth.user.id}`, LIMITS.agentLogin);
		return c.json(toAgentAccount(await agents.create(auth.user.id, body.provider, body.label, body.apiKey, body.sealedApiKey)), 200);
	});

	v1.openapi(remove, async (c) => {
		const auth = requireAuth(c);
		await agents.remove(auth.user.id, c.req.valid("param").id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rename, async (c) => {
		const auth = requireAuth(c);
		const { id } = c.req.valid("param");
		const [row, links] = await Promise.all([agents.rename(auth.user.id, id, c.req.valid("json").label), agents.linksOf(auth.user.id)]);
		return c.json(toAgentAccount(row, links.get(row.id)), 200);
	});

	v1.openapi(activate, async (c) => {
		const auth = requireAuth(c);
		// A pinned account cannot be the one in use, so it has no pins to return.
		return c.json(toAgentAccount(await agents.setActive(auth.user.id, c.req.valid("param").id)), 200);
	});

	v1.openapi(link, async (c) => {
		const auth = requireAuth(c);
		const { id, ws } = c.req.valid("param");
		await agents.link(auth.user.id, id, ws, auth.apiKey);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(unlink, async (c) => {
		const auth = requireAuth(c);
		const { id, ws } = c.req.valid("param");
		await agents.unlink(auth.user.id, id, ws);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(loginStart, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`agent-login:${auth.user.id}`, LIMITS.agentLogin);
		const { runnerId, workspaceId } = c.req.valid("json");
		return c.json(await agents.startLogin(auth.user.id, c.req.valid("param").id, { runnerId, workspaceId }), 200);
	});

	v1.openapi(loginStatus, async (c) => {
		const auth = requireAuth(c);
		const account = await agents.owned(auth.user.id, c.req.valid("param").id);
		return c.json(agents.loginState(account.id), 200);
	});

	v1.openapi(loginCode, async (c) => {
		const auth = requireAuth(c);
		return c.json(await agents.submitCode(auth.user.id, c.req.valid("param").id, c.req.valid("json").code), 200);
	});

	v1.openapi(loginTerminal, async (c) => {
		const auth = requireAuth(c);
		return c.json(await agents.openLoginTerminal(auth.user.id, c.req.valid("param").id), 200);
	});

	v1.openapi(loginCancel, async (c) => {
		const auth = requireAuth(c);
		const account = await agents.owned(auth.user.id, c.req.valid("param").id);
		agents.cancelLogin(account.id);
		return c.json({ ok: true as const }, 200);
	});
}

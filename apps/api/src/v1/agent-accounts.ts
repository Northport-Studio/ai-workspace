import { createRoute, z } from "@hono/zod-openapi";
import { AGENT_CATALOG, AgentAccount, AgentLoginCodeBody, AgentLoginState, AgentProvider, CreateAgentAccountBody, Ok, StartAgentLoginBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { toAgentAccount } from "../lib/agents.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["agent accounts"];
const IdParam = z.object({ id: z.string() });
const CatalogEntry = z.object({ provider: AgentProvider, name: z.string(), login: z.enum(["code", "device"]), models: z.array(z.object({ id: z.string(), name: z.string() })), efforts: z.array(z.string()) });

const catalog = createRoute({ method: "get", path: "/agent/catalog", tags, summary: "Agents that can be connected, with their models", responses: { 200: jsonRes(z.object({ agents: z.array(CatalogEntry) })), ...errorResponses } });
const list = createRoute({ method: "get", path: "/agent-accounts", tags, summary: "The caller's agent accounts", responses: { 200: jsonRes(z.object({ accounts: z.array(AgentAccount) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/agent-accounts", tags, summary: "Add an agent account (then sign it in)", request: { body: jsonBody(CreateAgentAccountBody) }, responses: { 200: jsonRes(AgentAccount), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/agent-accounts/{id}", tags, summary: "Remove an agent account and its stored credentials", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const activate = createRoute({ method: "put", path: "/agent-accounts/{id}/active", tags, summary: "Use this account for its agent's turns", request: { params: IdParam }, responses: { 200: jsonRes(AgentAccount), ...errorResponses } });
const loginStart = createRoute({ method: "post", path: "/agent-accounts/{id}/login", tags, summary: "Start signing in (runs the agent's own login on a runner)", request: { params: IdParam, body: jsonBody(StartAgentLoginBody) }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginStatus = createRoute({ method: "get", path: "/agent-accounts/{id}/login", tags, summary: "Where the sign-in stands", request: { params: IdParam }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginCode = createRoute({ method: "post", path: "/agent-accounts/{id}/login/code", tags, summary: "Submit the code the provider showed", request: { params: IdParam, body: jsonBody(AgentLoginCodeBody) }, responses: { 200: jsonRes(AgentLoginState), ...errorResponses } });
const loginCancel = createRoute({ method: "post", path: "/agent-accounts/{id}/login/cancel", tags, summary: "Abandon the sign-in", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerAgentAccountRoutes(v1: App, deps: AppDeps): void {
	const { agents, env, limiter } = deps;

	v1.openapi(catalog, (c) => {
		requireAuth(c);
		return c.json({ agents: AGENT_CATALOG.filter((a) => a.provider !== "fake" || env.YARD_ENABLE_FAKE_AGENT) }, 200);
	});

	v1.openapi(list, async (c) => {
		const auth = requireAuth(c);
		return c.json({ accounts: (await agents.list(auth.user.id)).map(toAgentAccount) }, 200);
	});

	v1.openapi(create, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		if (body.apiKey) await limiter.hit(`agent-login:${auth.user.id}`, LIMITS.agentLogin);
		return c.json(toAgentAccount(await agents.create(auth.user.id, body.provider, body.label, body.apiKey)), 200);
	});

	v1.openapi(remove, async (c) => {
		const auth = requireAuth(c);
		await agents.remove(auth.user.id, c.req.valid("param").id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(activate, async (c) => {
		const auth = requireAuth(c);
		return c.json(toAgentAccount(await agents.setActive(auth.user.id, c.req.valid("param").id)), 200);
	});

	v1.openapi(loginStart, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`agent-login:${auth.user.id}`, LIMITS.agentLogin);
		return c.json(await agents.startLogin(auth.user.id, c.req.valid("param").id, c.req.valid("json").runnerId), 200);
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

	v1.openapi(loginCancel, async (c) => {
		const auth = requireAuth(c);
		const account = await agents.owned(auth.user.id, c.req.valid("param").id);
		agents.cancelLogin(account.id);
		return c.json({ ok: true as const }, 200);
	});
}

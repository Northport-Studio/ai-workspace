import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { BindAccountsBody, BoundAccountList, CreateWorkspaceAgentBody, isModProvider, Ok, OrderBody, UpdateWorkspaceAgentBody, WorkspaceAgent, WorkspaceAgentList } from "@yard/shared/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { positionsOf } from "../db/positions.ts";
import { crewRule, workspace, workspaceAgent } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { agentDto } from "../lib/crew.ts";
import { findModAgent } from "../lib/mods/agents.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["crew"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/agents", tags, summary: "The workspace's agents, for everyone in it: instructions must not hold secrets", request: { params: WsParam }, responses: { 200: jsonRes(WorkspaceAgentList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/agents", tags, summary: "Add an agent to the workspace", request: { params: WsParam, body: jsonBody(CreateWorkspaceAgentBody) }, responses: { 200: jsonRes(WorkspaceAgent), ...errorResponses } });
const order = createRoute({ method: "put", path: "/workspaces/{ws}/agents/order", tags, summary: "Put the workspace's agents in this order", request: { params: WsParam, body: jsonBody(OrderBody) }, responses: { 200: jsonRes(WorkspaceAgentList), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/workspace-agents/{id}", tags, summary: "Change a workspace's agent: its name, model, effort, spec, tags, first tasks, notes, computer, whether it is the lead, or whether it is on. Making it the lead takes that from the one that was", request: { params: IdParam, body: jsonBody(UpdateWorkspaceAgentBody) }, responses: { 200: jsonRes(WorkspaceAgent), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/workspace-agents/{id}", tags, summary: "Remove a workspace's agent, also from every rule. 409 `crew_rule_empty` when a rule has nobody else", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const bound = createRoute({ method: "get", path: "/workspaces/{ws}/agent-accounts", tags, summary: "Your own accounts bound to this workspace, in the order they are tried. Nobody else's are ever listed", request: { params: WsParam }, responses: { 200: jsonRes(BoundAccountList), ...errorResponses } });
const bind = createRoute({
	method: "put",
	path: "/workspaces/{ws}/agent-accounts",
	tags,
	summary: "Bind your own accounts to this workspace, in order and each with the rules it may serve: what is not listed is unbound. Someone else's account is a 404",
	request: { params: WsParam, body: jsonBody(BindAccountsBody) },
	responses: { 200: jsonRes(BoundAccountList), ...errorResponses },
});

/** A workspace's agents. Everyone in the workspace reads them; whoever may edit its settings changes them. Accounts are each person's own. */
export function registerWorkspaceAgentRoutes(v1: App, deps: AppDeps): void {
	const { db, crew, agents } = deps;

	/** An agent, routed by its row: its workspace decides who may change it. */
	const editable = async (c: Parameters<typeof requireWorkspace>[0], id: string) => {
		const [row] = await db.select().from(workspaceAgent).where(eq(workspaceAgent.id, id));
		if (!row) throw new RequestError(404, "workspace_agent_not_found");
		await requireWorkspace(c, row.workspaceId, "own");
		return row;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ agents: (await crew.agents(scope.workspace.id)).map(agentDto) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const body = c.req.valid("json");
		// A mod's agent is added only where its mod is on and may add it.
		if (isModProvider(body.provider) && !(await findModAgent(deps, { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id }, body.provider)))
			throw new RequestError(412, "agent_not_connected", `${body.provider} is not on in this workspace: turn its mod on (and allow its agent) on the mod's page.`);
		const [{ next } = { next: 0 }] = await db.select({ next: sql<number>`coalesce(max(${workspaceAgent.position}) + 1, 0)::int` }).from(workspaceAgent).where(eq(workspaceAgent.workspaceId, scope.workspace.id));
		if (body.lead) await db.update(workspaceAgent).set({ lead: false }).where(and(eq(workspaceAgent.workspaceId, scope.workspace.id), eq(workspaceAgent.lead, true)));
		const [row] = await db.insert(workspaceAgent).values({ ...body, workspaceId: scope.workspace.id, position: next }).returning();
		return c.json(agentDto(row!), 200);
	});

	v1.openapi(order, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const { ids } = c.req.valid("json");
		await crew.requireAgents(scope.workspace.id, ids);
		if (ids.length) await db.update(workspaceAgent).set({ position: positionsOf(workspaceAgent.id, ids) }).where(and(inArray(workspaceAgent.id, ids), eq(workspaceAgent.workspaceId, scope.workspace.id)));
		return c.json({ agents: (await crew.agents(scope.workspace.id)).map(agentDto) }, 200);
	});

	v1.openapi(update, async (c) => {
		const row = await editable(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		// One lead per workspace: making this one the lead takes it from the one that was.
		if (body.lead) await db.update(workspaceAgent).set({ lead: false }).where(and(eq(workspaceAgent.workspaceId, row.workspaceId), eq(workspaceAgent.lead, true)));
		const [updated] = Object.keys(body).length ? await db.update(workspaceAgent).set(body).where(eq(workspaceAgent.id, row.id)).returning() : [row];
		return c.json(agentDto(updated!), 200);
	});

	v1.openapi(remove, async (c) => {
		const row = await editable(c, c.req.valid("param").id);
		const rules = await db.select().from(crewRule).where(eq(crewRule.workspaceId, row.workspaceId));
		const emptied = rules.find((r) => r.agentIds.length === 1 && r.agentIds[0] === row.id);
		if (emptied) throw new RequestError(409, "crew_rule_empty", `The rule “${emptied.name}” has nobody else. Give it another agent first.`);
		await db.transaction(async (tx) => {
			for (const r of rules) if (r.agentIds.includes(row.id)) await tx.update(crewRule).set({ agentIds: r.agentIds.filter((id) => id !== row.id) }).where(eq(crewRule.id, r.id));
			await tx.delete(workspaceAgent).where(eq(workspaceAgent.id, row.id));
			// The reviewer it was: nobody reviews until someone picks another.
			await tx.update(workspace).set({ reviewerAgentId: null }).where(and(eq(workspace.id, row.workspaceId), eq(workspace.reviewerAgentId, row.id)));
		});
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(bound, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ accounts: await agents.bound(scope.auth.user.id, scope.workspace.id) }, 200);
	});

	v1.openapi(bind, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ accounts: await agents.bind(scope.auth.user.id, scope.workspace.id, c.req.valid("json").accounts) }, 200);
	});
}

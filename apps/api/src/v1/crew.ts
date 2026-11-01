import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { CreateCrewRuleBody, CrewOverview, CrewRule, CrewRuleOverrideBody, Ok, OrderBody, UpdateCrewRuleBody, UpdateCrewSettingsBody } from "@yard/shared/contract";
import { and, eq, ne, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { container, crewRule, crewRuleOverride, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { ruleDto } from "../lib/crew.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["crew"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const OverrideParam = z.object({ id: z.string(), rule: z.string() });

const overview = createRoute({ method: "get", path: "/workspaces/{ws}/crew", tags, summary: "The workspace's rules and crew settings, for everyone in it", request: { params: WsParam }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const settings = createRoute({ method: "patch", path: "/workspaces/{ws}/crew", tags, summary: "Change the crew settings: what happens when nobody is left, whether agents may message each other, the turn limit and the delegation limits", request: { params: WsParam, body: jsonBody(UpdateCrewSettingsBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const createRule = createRoute({ method: "post", path: "/workspaces/{ws}/crew/rules", tags, summary: "Add a rule", request: { params: WsParam, body: jsonBody(CreateCrewRuleBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const orderRules = createRoute({ method: "put", path: "/workspaces/{ws}/crew/rules/order", tags, summary: "Put the rules in this order", request: { params: WsParam, body: jsonBody(OrderBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const updateRule = createRoute({ method: "patch", path: "/crew-rules/{id}", tags, summary: "Change a rule. Making it the default takes that from the rule that was", request: { params: IdParam, body: jsonBody(UpdateCrewRuleBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const removeRule = createRoute({ method: "delete", path: "/crew-rules/{id}", tags, summary: "Remove a rule. 409 `crew_rule_default` for the default one", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const projectCrew = createRoute({ method: "get", path: "/containers/{id}/crew", tags, summary: "A project's rules: the workspace's, with what the project changed (`changed`)", request: { params: IdParam }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const setOverride = createRoute({ method: "put", path: "/containers/{id}/crew/{rule}", tags, summary: "Change a rule for this project", request: { params: OverrideParam, body: jsonBody(CrewRuleOverrideBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const resetOverride = createRoute({ method: "delete", path: "/containers/{id}/crew/{rule}", tags, summary: "Reset a rule to the workspace's for this project", request: { params: OverrideParam }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });

/** Rules and crew settings. Whoever may edit a workspace's settings changes them, everyone in it reads them, and no box op can reach them: agents cannot change rules. */
export function registerCrewRoutes(v1: App, deps: AppDeps): void {
	const { db, crew } = deps;

	const ruleOf = async (c: Parameters<typeof requireWorkspace>[0], id: string) => {
		const [row] = await db.select().from(crewRule).where(eq(crewRule.id, id));
		if (!row) throw new RequestError(404, "crew_rule_not_found");
		await requireWorkspace(c, row.workspaceId, "own");
		return row;
	};
	const projectOf = async (c: Parameters<typeof requireWorkspace>[0], id: string, need?: "edit") => {
		const [row] = await db.select().from(container).where(eq(container.id, id));
		if (!row || row.deletedAt) throw new RequestError(404, "container_not_found");
		await requireWorkspace(c, row.workspaceId, need);
		return row;
	};
	/** Another workspace's rule, named on this project's route, reads as not there. */
	const projectRule = async (workspaceId: string, containerId: string, ruleId: string) => {
		const found = (await crew.rules(workspaceId, containerId)).find((r) => r.id === ruleId);
		if (!found) throw new RequestError(404, "crew_rule_not_found");
		return found;
	};
	/** One default rule per workspace. */
	const dropOtherDefaults = (workspaceId: string, keep: string) => db.update(crewRule).set({ isDefault: false }).where(and(eq(crewRule.workspaceId, workspaceId), ne(crewRule.id, keep)));

	v1.openapi(overview, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(settings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const body = c.req.valid("json");
		if (Object.keys(body).length) await db.update(workspace).set(body).where(eq(workspace.id, scope.workspace.id));
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(createRule, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const body = c.req.valid("json");
		await crew.requireAgents(scope.workspace.id, body.agentIds);
		const [{ next } = { next: 0 }] = await db.select({ next: sql<number>`coalesce(max(${crewRule.position}) + 1, 0)::int` }).from(crewRule).where(eq(crewRule.workspaceId, scope.workspace.id));
		const [row] = await db.insert(crewRule).values({ ...body, workspaceId: scope.workspace.id, position: next }).returning();
		if (row!.isDefault) await dropOtherDefaults(scope.workspace.id, row!.id);
		return c.json(ruleDto(row!), 200);
	});

	v1.openapi(orderRules, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		for (const [position, id] of c.req.valid("json").ids.entries()) await db.update(crewRule).set({ position }).where(and(eq(crewRule.id, id), eq(crewRule.workspaceId, scope.workspace.id)));
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(updateRule, async (c) => {
		const row = await ruleOf(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		if (body.agentIds) await crew.requireAgents(row.workspaceId, body.agentIds);
		if (body.isDefault === false && row.isDefault) throw new RequestError(409, "crew_rule_default", "Make another rule the default instead.");
		const [updated] = Object.keys(body).length ? await db.update(crewRule).set(body).where(eq(crewRule.id, row.id)).returning() : [row];
		if (body.isDefault) await dropOtherDefaults(row.workspaceId, row.id);
		return c.json(ruleDto(updated!), 200);
	});

	v1.openapi(removeRule, async (c) => {
		const row = await ruleOf(c, c.req.valid("param").id);
		if (row.isDefault) throw new RequestError(409, "crew_rule_default", "Make another rule the default first.");
		await db.delete(crewRule).where(eq(crewRule.id, row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(projectCrew, async (c) => {
		const row = await projectOf(c, c.req.valid("param").id);
		return c.json(await crew.overview(row.workspaceId, row.id), 200);
	});

	v1.openapi(setOverride, async (c) => {
		const { id, rule } = c.req.valid("param");
		const row = await projectOf(c, id, "edit");
		await projectRule(row.workspaceId, row.id, rule);
		const body = c.req.valid("json");
		if (body.agentIds) await crew.requireAgents(row.workspaceId, body.agentIds);
		const values = { agentIds: body.agentIds ?? null, mode: body.mode ?? null, instructions: body.instructions ?? null };
		await db.insert(crewRuleOverride).values({ containerId: row.id, ruleId: rule, ...values }).onConflictDoUpdate({ target: [crewRuleOverride.containerId, crewRuleOverride.ruleId], set: values });
		return c.json(ruleDto(await projectRule(row.workspaceId, row.id, rule)), 200);
	});

	v1.openapi(resetOverride, async (c) => {
		const { id, rule } = c.req.valid("param");
		const row = await projectOf(c, id, "edit");
		await projectRule(row.workspaceId, row.id, rule);
		await db.delete(crewRuleOverride).where(and(eq(crewRuleOverride.containerId, row.id), eq(crewRuleOverride.ruleId, rule)));
		return c.json(ruleDto(await projectRule(row.workspaceId, row.id, rule)), 200);
	});
}

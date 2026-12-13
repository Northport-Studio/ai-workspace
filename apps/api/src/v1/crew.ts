import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AskSecondOpinionBody, ChatChildren, ChooseHeldBody, CreateCrewRuleBody, CrewOverview, SecondOpinionFollowUpBody, SecondOpinionResult, SendSecondOpinionBody, StartStepsBody, StartStepsResult, CrewRule, CrewRuleOverrideBody, Ok, OrderBody, PutCrewKindBody, UpdateCrewRuleBody, CrewSkill, UpdateCrewSettingsBody } from "@yard/shared/contract";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { positionsOf } from "../db/positions.ts";
import { container, crewRule, crewRuleOverride, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { ruleDto } from "../lib/crew.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["crew"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const OpinionParam = z.object({ id: z.string(), child: z.string() });
const OverrideParam = z.object({ id: z.string(), rule: z.string() });

const overview = createRoute({ method: "get", path: "/workspaces/{ws}/crew", tags, summary: "The workspace's rules and crew settings, for everyone in it", request: { params: WsParam }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const settings = createRoute({ method: "patch", path: "/workspaces/{ws}/crew", tags, summary: "Change the crew settings: what happens when nobody is left, whether agents may message each other, the turn limit and the delegation limits", request: { params: WsParam, body: jsonBody(UpdateCrewSettingsBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const createRule = createRoute({ method: "post", path: "/workspaces/{ws}/crew/rules", tags, summary: "Add a rule", request: { params: WsParam, body: jsonBody(CreateCrewRuleBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const orderRules = createRoute({ method: "put", path: "/workspaces/{ws}/crew/rules/order", tags, summary: "Put the rules in this order", request: { params: WsParam, body: jsonBody(OrderBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const KindParam = z.object({ ws: z.string(), key: CrewSkill });
const putKind = createRoute({ method: "put", path: "/workspaces/{ws}/crew/kinds/{key}", tags, summary: "Add a kind of work or change one: its name, what it is for, and who does it in order, each on a model", request: { params: KindParam, body: jsonBody(PutCrewKindBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const orderKinds = createRoute({ method: "put", path: "/workspaces/{ws}/crew/kind-order", tags, summary: "Put the kinds of work in this order (`ids` are their keys)", request: { params: WsParam, body: jsonBody(OrderBody) }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const deleteKind = createRoute({ method: "delete", path: "/workspaces/{ws}/crew/kinds/{key}", tags, summary: "Remove a kind of work the workspace added. A built-in one goes back to its name, hint and an empty list", request: { params: KindParam }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const updateRule = createRoute({ method: "patch", path: "/crew-rules/{id}", tags, summary: "Change a rule. Making it the default takes that from the rule that was", request: { params: IdParam, body: jsonBody(UpdateCrewRuleBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const removeRule = createRoute({ method: "delete", path: "/crew-rules/{id}", tags, summary: "Remove a rule. 409 `crew_rule_default` for the default one", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const projectCrew = createRoute({ method: "get", path: "/containers/{id}/crew", tags, summary: "A project's rules: the workspace's, with what the project changed (`changed`)", request: { params: IdParam }, responses: { 200: jsonRes(CrewOverview), ...errorResponses } });
const setOverride = createRoute({ method: "put", path: "/containers/{id}/crew/{rule}", tags, summary: "Change a rule for this project", request: { params: OverrideParam, body: jsonBody(CrewRuleOverrideBody) }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });
const resetOverride = createRoute({ method: "delete", path: "/containers/{id}/crew/{rule}", tags, summary: "Reset a rule to the workspace's for this project", request: { params: OverrideParam }, responses: { 200: jsonRes(CrewRule), ...errorResponses } });

const children = createRoute({ method: "get", path: "/chats/{id}/children", tags, summary: "A chat's child threads and second opinions. Each stops with `POST /v1/chats/{child}/cancel`", request: { params: IdParam }, responses: { 200: jsonRes(ChatChildren), ...errorResponses } });
const askOpinion = createRoute({ method: "post", path: "/chats/{id}/second-opinions", tags, summary: "Ask another agent, in a child chat. The chat's own agent sees nothing of it until it is sent", request: { params: IdParam, body: jsonBody(AskSecondOpinionBody) }, responses: { 200: jsonRes(SecondOpinionResult), ...errorResponses } });
const sendOpinion = createRoute({ method: "post", path: "/chats/{id}/second-opinions/{child}/send", tags, summary: "Send the answer to the chat's own agent. 409 `no_answer_yet`, `already_sent`", request: { params: OpinionParam, body: jsonBody(SendSecondOpinionBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const followUpOpinion = createRoute({ method: "post", path: "/chats/{id}/second-opinions/{child}/follow-up", tags, summary: "Ask the second opinion's agent a follow-up", request: { params: OpinionParam, body: jsonBody(SecondOpinionFollowUpBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const dismissOpinion = createRoute({ method: "post", path: "/chats/{id}/second-opinions/{child}/dismiss", tags, summary: "Stop and close a second opinion without sending it", request: { params: OpinionParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const startSteps = createRoute({ method: "post", path: "/chats/{id}/steps/start", tags, summary: "Run a message's proposed steps as child threads through the resolver, in order and side by side, up to the workspace's children at once", request: { params: IdParam, body: jsonBody(StartStepsBody) }, responses: { 200: jsonRes(StartStepsResult), ...errorResponses } });
const chooseHeld = createRoute({ method: "post", path: "/chats/{id}/held/choose", tags, summary: "Nobody was left on the list and the workspace asks: this agent takes the chat's waiting messages", request: { params: IdParam, body: jsonBody(ChooseHeldBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Rules and crew settings. Whoever may edit a workspace's settings changes them, everyone in it reads them, and no box op can reach them: agents cannot change rules. */
export function registerCrewRoutes(v1: App, deps: AppDeps): void {
	const { db, crew, chats, delegation } = deps;

	/** A chat, for its owner only: its turns and children run on their account. Anyone else's reads as not there. */
	const ownChat = async (c: Parameters<typeof requireWorkspace>[0], id: string) => {
		const row = await chats.byId(id);
		if (!row) throw new RequestError(404, "chat_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, "edit").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed.");
		if (row.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can continue it.");
		return { row, scope };
	};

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
		const found = (await crew.rules(workspaceId, containerId, { withRemoved: true })).find((r) => r.id === ruleId);
		if (!found) throw new RequestError(404, "crew_rule_not_found");
		return found;
	};
	/** One default rule per workspace. */
	const dropOtherDefaults = (workspaceId: string, keep: string) => db.update(crewRule).set({ isDefault: false }).where(and(eq(crewRule.workspaceId, workspaceId), ne(crewRule.id, keep)));

	v1.openapi(children, async (c) => {
		const row = await chats.byId(c.req.valid("param").id);
		if (!row) throw new RequestError(404, "chat_not_found");
		await requireWorkspace(c, row.workspaceId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		return c.json({ children: await chats.childSummaries(row.id) }, 200);
	});

	v1.openapi(askOpinion, async (c) => {
		const { row, scope } = await ownChat(c, c.req.valid("param").id);
		const made = await delegation.askSecondOpinion(row, scope.auth.user, c.req.valid("json"));
		return c.json({ chat: await chats.state(made) }, 200);
	});

	v1.openapi(sendOpinion, async (c) => {
		const { id, child } = c.req.valid("param");
		const { row, scope } = await ownChat(c, id);
		await delegation.sendSecondOpinion(row, scope.auth.user, child, c.req.valid("json").note);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(followUpOpinion, async (c) => {
		const { id, child } = c.req.valid("param");
		const { row, scope } = await ownChat(c, id);
		await delegation.followUpSecondOpinion(row, scope.auth.user, child, c.req.valid("json").text);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(dismissOpinion, async (c) => {
		const { id, child } = c.req.valid("param");
		const { row } = await ownChat(c, id);
		await delegation.dismissSecondOpinion(row, child);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(startSteps, async (c) => {
		const { row, scope } = await ownChat(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		return c.json({ steps: await delegation.startSteps(row, scope.auth.user, scope.workspace, body.messageId, body.steps) }, 200);
	});

	v1.openapi(chooseHeld, async (c) => {
		const { row } = await ownChat(c, c.req.valid("param").id);
		const { agentId } = c.req.valid("json");
		await crew.requireAgents(row.workspaceId, [agentId]);
		await chats.chooseForHeld(row, agentId);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(overview, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(settings, async (c) => {
		const body = c.req.valid("json");
		// "Ask before" and "Who reviews" are the editors' to change; the limits and the end of a list are the owners'.
		const ownersOnly = Object.keys(body).some((key) => key !== "askBefore" && key !== "reviewerAgentId");
		const scope = await requireWorkspace(c, c.req.valid("param").ws, ownersOnly ? "own" : "edit");
		if (body.reviewerAgentId) await crew.requireAgents(scope.workspace.id, [body.reviewerAgentId]);
		if (Object.keys(body).length) await db.update(workspace).set(body).where(eq(workspace.id, scope.workspace.id));
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(createRule, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const body = c.req.valid("json");
		await crew.requireAgents(scope.workspace.id, body.agentIds);
		if (body.skill) await crew.kind(scope.workspace.id, body.skill);
		const [{ next } = { next: 0 }] = await db.select({ next: sql<number>`coalesce(max(${crewRule.position}) + 1, 0)::int` }).from(crewRule).where(eq(crewRule.workspaceId, scope.workspace.id));
		const [row] = await db.insert(crewRule).values({ ...body, workspaceId: scope.workspace.id, position: next }).returning();
		if (row!.isDefault) await dropOtherDefaults(scope.workspace.id, row!.id);
		return c.json(ruleDto(row!), 200);
	});

	v1.openapi(orderRules, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const { ids } = c.req.valid("json");
		if (ids.length) await db.update(crewRule).set({ position: positionsOf(crewRule.id, ids) }).where(and(inArray(crewRule.id, ids), eq(crewRule.workspaceId, scope.workspace.id)));
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(putKind, async (c) => {
		const { ws, key } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "own");
		await crew.putKind(scope.workspace.id, key, c.req.valid("json"));
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(orderKinds, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		await crew.orderKinds(scope.workspace.id, c.req.valid("json").ids);
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(deleteKind, async (c) => {
		const { ws, key } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "own");
		await crew.deleteKind(scope.workspace.id, key);
		return c.json(await crew.overview(scope.workspace.id), 200);
	});

	v1.openapi(updateRule, async (c) => {
		const row = await ruleOf(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		if (body.agentIds) await crew.requireAgents(row.workspaceId, body.agentIds);
		if (body.skill) await crew.kind(row.workspaceId, body.skill);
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
		const body = c.req.valid("json");
		if (body.agentIds) await crew.requireAgents(row.workspaceId, body.agentIds);
		const found = await projectRule(row.workspaceId, row.id, rule);
		if (body.removed && found.isDefault) throw new RequestError(409, "crew_rule_default", "The default rule takes the work no other rule does: it cannot be deleted.");
		// Only what the body names changes: a rename keeps the project's agents, and a reorder keeps its name.
		const values = {
			...("agentIds" in body ? { agentIds: body.agentIds ?? null } : {}),
			...("mode" in body ? { mode: body.mode ?? null } : {}),
			...("instructions" in body ? { instructions: body.instructions ?? null } : {}),
			...("name" in body ? { name: body.name?.trim() || null } : {}),
			...("removed" in body ? { removed: !!body.removed } : {}),
		};
		await db
			.insert(crewRuleOverride)
			.values({ containerId: row.id, ruleId: rule, ...values })
			.onConflictDoUpdate({ target: [crewRuleOverride.containerId, crewRuleOverride.ruleId], set: Object.keys(values).length ? values : { removed: sql`${crewRuleOverride.removed}` } });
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

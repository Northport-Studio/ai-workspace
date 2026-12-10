import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { CreateFlowBody, Flow, FlowList, FlowRunDetail, FlowRunList, ImportFlowBody, ImportFlowResult, Ok, PatchFlowBody, RunFlowBody, StepResult, TestStepBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "@yard/api/app.ts";
import { flow, flowRun } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { requireFeatureAt } from "@yard/api/lib/features.ts";
import { importFlow } from "@yard/api/lib/monitors/import/index.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { registerMonitorSourceRoutes } from "./monitors-sources.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { clientIp } from "@yard/api/middleware/auth.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["monitors"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/flows", tags, summary: "The workspace's flows, each with its last runs for a sparkline", request: { params: WsParam }, responses: { 200: jsonRes(FlowList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/monitors/flows", tags, summary: "Create a flow (multi-step HTTP check)", request: { params: WsParam, body: jsonBody(CreateFlowBody) }, responses: { 200: jsonRes(Flow), ...errorResponses } });
const importRoute = createRoute({ method: "post", path: "/workspaces/{ws}/monitors/flows/import", tags, summary: "Turn a curl command, a Postman collection or an OpenAPI document into flow steps (nothing is saved)", request: { params: WsParam, body: jsonBody(ImportFlowBody) }, responses: { 200: jsonRes(ImportFlowResult), ...errorResponses } });
const get = createRoute({ method: "get", path: "/monitors/flows/{id}", tags, summary: "A flow with its steps and last run", request: { params: IdParam }, responses: { 200: jsonRes(Flow), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/monitors/flows/{id}", tags, summary: "Change a flow: steps, schedule, environment, alerts", request: { params: IdParam, body: jsonBody(PatchFlowBody) }, responses: { 200: jsonRes(Flow), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/monitors/flows/{id}", tags, summary: "Delete a flow and its run history", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const runNow = createRoute({ method: "post", path: "/monitors/flows/{id}/run", tags, summary: "Run a flow now on the workspace's runner; answers when it finished. Works for a live flow (counted like a scheduled run, the schedule stays as it was), a paused one and a draft with no missing value (409 `missing_values` otherwise; a draft's run never alerts)", request: { params: IdParam, body: jsonBody(RunFlowBody) }, responses: { 200: jsonRes(FlowRunDetail), ...errorResponses } });
const testStep = createRoute({ method: "post", path: "/monitors/flows/{id}/test-step", tags, summary: "Run one step on its own (after the steps before it), without saving anything", request: { params: IdParam, body: jsonBody(TestStepBody) }, responses: { 200: jsonRes(StepResult), ...errorResponses } });
const turnOn = createRoute({ method: "post", path: "/monitors/flows/{id}/turn-on", tags, summary: "Turn a draft flow on: it is live, active and scheduled from now. 409 `missing_values` while its environment lacks a value it uses", request: { params: IdParam }, responses: { 200: jsonRes(Flow), ...errorResponses } });
const runs = createRoute({ method: "get", path: "/monitors/flows/{id}/runs", tags, summary: "A flow's runs, newest first", request: { params: IdParam, query: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), before: z.string().optional() }) }, responses: { 200: jsonRes(FlowRunList), ...errorResponses } });
const runDetail = createRoute({ method: "get", path: "/monitors/runs/{id}", tags, summary: "One run with every step's result", request: { params: IdParam }, responses: { 200: jsonRes(FlowRunDetail), ...errorResponses } });

/** Public: a flow's webhook URL runs it. The token is the credential. */
const hook = createRoute({ method: "post", path: "/hooks/flows/{token}", tags, summary: "Run a flow from outside (CI, a deploy): the token in its webhook URL is the credential", request: { params: z.object({ token: z.string().min(16).max(128) }) }, responses: { 202: jsonRes(z.object({ id: z.string(), flowId: z.string(), status: z.literal("running") }).meta({ id: "FlowHookAccepted" })), ...errorResponses } });

/** Webhook triggers per token, so a leaked URL cannot be turned into a flood of runs. */
const HOOK_LIMIT = { max: 30, windowMs: 60_000 };

export default function registerMonitorFlowRoutes(v1: App, deps: AppDeps): void {
	const flows = () => deps.monitors.flows;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ flows: await flows().list(scope.workspace.id, canEditWorkspace(scope.role)) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await flows().create({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await flows().detail(row, true), 200);
	});

	v1.openapi(importRoute, async (c) => {
		await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		return c.json(importFlow(body.format, body.source, body.name), 200);
	});

	v1.openapi(get, async (c) => {
		const { row, canEdit } = await requireMonitorRow(c, flow, c.req.valid("param").id, "view", "flow_not_found");
		return c.json(await flows().detail(row, canEdit), 200);
	});

	v1.openapi(patch, async (c) => {
		const { row } = await requireMonitorRow(c, flow, c.req.valid("param").id, "edit", "flow_not_found");
		const updated = await flows().update(row, c.req.valid("json"));
		return c.json(await flows().detail(updated, true), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await requireMonitorRow(c, flow, c.req.valid("param").id, "edit", "flow_not_found");
		await flows().remove(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(runNow, async (c) => {
		const { row, scope } = await requireMonitorRow(c, flow, c.req.valid("param").id, "edit", "flow_not_found");
		if (!row.steps.length) throw new RequestError(400, "no_steps", "Add a step before running the flow.");
		await flows().assertReady(row, "run it");
		const body = c.req.valid("json");
		const run = await flows().run(row, { trigger: scope.auth.apiKey ? "agent" : "manual", userId: scope.auth.user.id, environmentId: body.environmentId });
		if (!run) throw new RequestError(409, "run_conflict", "That run was already started.");
		return c.json(await flows().runDetail(run), 200);
	});

	v1.openapi(testStep, async (c) => {
		const { row } = await requireMonitorRow(c, flow, c.req.valid("param").id, "edit", "flow_not_found");
		const body = c.req.valid("json");
		return c.json(await flows().testStep(row, { step: body.step, index: body.index, withPrevious: body.withPrevious, environmentId: body.environmentId }), 200);
	});

	v1.openapi(turnOn, async (c) => {
		const { row } = await requireMonitorRow(c, flow, c.req.valid("param").id, "edit", "flow_not_found");
		return c.json(await flows().detail(await flows().turnOn(row), true), 200);
	});

	v1.openapi(runs, async (c) => {
		const { row } = await requireMonitorRow(c, flow, c.req.valid("param").id, "view", "flow_not_found");
		const q = c.req.valid("query");
		return c.json(await flows().runs(row.id, q.limit, q.before), 200);
	});

	v1.openapi(runDetail, async (c) => {
		const { row } = await requireMonitorRow(c, flowRun, c.req.valid("param").id, "view", "run_not_found");
		return c.json(await flows().runDetail(row), 200);
	});

	registerMonitorSourceRoutes(v1, deps, { kind: "flow", table: flow, path: "/monitors/flows/{id}", missing: "flow_not_found" });

	v1.openapi(hook, async (c) => {
		const { token } = c.req.valid("param");
		await deps.limiter.hit(`flow-hook:${token.slice(0, 16)}`, HOOK_LIMIT);
		await deps.limiter.hit(`flow-hook-ip:${clientIp(c)}`, { max: 120, windowMs: 60_000 });
		const [row] = await deps.db.select().from(flow).where(eq(flow.webhookToken, token));
		// A draft has no webhook URL: its token answers like one that does not exist.
		if (!row?.liveAt) throw notFound("flow_not_found");
		// With Health checks off in its workspace the URL is not there.
		await requireFeatureAt(c, "health", row);
		if (!row.steps.length) throw new RequestError(400, "no_steps", "This flow has no steps.");
		// Answer as soon as the run started; it goes on (its result shows in the app and alerts as usual).
		const started = await new Promise<string>((resolve, reject) => {
			flows()
				.run(row, { trigger: "webhook", onStarted: resolve })
				.then((run) => run ?? reject(new RequestError(409, "run_conflict", "That run was already started.")))
				.catch(reject);
		});
		return c.json({ id: started, flowId: row.id, status: "running" as const }, 202);
	});
}

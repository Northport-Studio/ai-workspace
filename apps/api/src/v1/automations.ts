/**
 * Automations (A54, DM20; A55, A56, A62): the index of a project's `.flow` bundles, read with what is not indexed yet
 * (actions, health-check flows and cron monitors keep running until cut-over: dual read), their runs on the merged
 * engine, their triggers, and the project's health checks and heartbeats. Reading needs view access to the project,
 * running, stopping, enabling and importing edit access; an automation or run in a project the caller cannot open is
 * not found. The webhook (`/hooks/automations/<token>`) is public: its token is the credential.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import {
	AutomationDetail,
	AutomationList,
	AutomationRun,
	AutomationRunList,
	AutomationSummary,
	AutomationToolList,
	automationToolName,
	AutomationTriggers,
	CreateAutomationBody,
	HealthOverview,
	ImportAutomationsBody,
	ImportAutomationsResult,
	inputsJsonSchema,
	MoveAutomationBody,
	RunAutomationBody,
	SaveFlowBody,
	SaveFlowResult,
	SetAutomationEnabledBody,
} from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { automation, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { writePendingBundles } from "../lib/automations/bundles.ts";
import { automationDetail, createAutomation, saveFlow } from "../lib/automations/edit.ts";
import { healthOverview } from "../lib/automations/health.ts";
import { importedFlow, saveImported } from "../lib/automations/import.ts";
import { flowRunnable, syncDiskFlows } from "../lib/automations/disk.ts";
import { automationById, automationSummary, listAutomations, summaryOf } from "../lib/automations/index.ts";
import { runById, runsOf, runView, startAutomationRun, stopAutomationRun } from "../lib/automations/run.ts";
import { fireWebhook, syncTriggers, triggersView } from "../lib/automations/triggers.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["automations"];
/** How long the list waits for the project's computer to say what is in its folders. */
const DISK_WAIT_MS = 1_200;
const projectParam = { params: z.object({ project: z.string() }) };
const idParam = { params: z.object({ id: z.string() }) };
const runParam = { params: z.object({ run: z.string() }) };

const list = createRoute({ method: "get", path: "/projects/{project}/automations", tags, summary: "A project's automations (indexed and not yet indexed)", request: projectParam, responses: { 200: jsonRes(AutomationList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/automations/{id}", tags, summary: "One indexed automation and its flow, by its id or the id it was migrated from", request: idParam, responses: { 200: jsonRes(AutomationDetail), ...errorResponses } });
const create = createRoute({ method: "post", path: "/projects/{project}/automations", tags, summary: "Make an automation from the flow editor; its bundle is written when the project's computer can", request: { ...projectParam, body: jsonBody(CreateAutomationBody) }, responses: { 200: jsonRes(SaveFlowResult), ...errorResponses } });
const saveFlowRoute = createRoute({ method: "put", path: "/automations/{id}/flow", tags, summary: "Save a new version of an automation's flow from the editor (409 flow_changed over a newer one)", request: { ...idParam, body: jsonBody(SaveFlowBody) }, responses: { 200: jsonRes(SaveFlowResult), ...errorResponses } });
const writeBundles = createRoute({
	method: "post",
	path: "/projects/{project}/automations/write-bundles",
	tags,
	summary: "Write the project's pending .flow bundles on its computer now",
	request: projectParam,
	responses: { 200: jsonRes(z.object({ written: z.number().int(), pending: z.number().int() })), ...errorResponses },
});
const health = createRoute({
	method: "get",
	path: "/projects/{project}/automations/health",
	tags,
	summary: "The project's health checks and heartbeats, and what a status page made of them shows",
	request: projectParam,
	responses: { 200: jsonRes(HealthOverview), ...errorResponses },
});
const importRoute = createRoute({
	method: "post",
	path: "/projects/{project}/automations/import",
	tags,
	summary: "Make a health check from a curl command, a Postman collection or an OpenAPI document",
	request: { ...projectParam, body: jsonBody(ImportAutomationsBody) },
	responses: { 200: jsonRes(ImportAutomationsResult), ...errorResponses },
});
const run = createRoute({ method: "post", path: "/automations/{id}/run", tags, summary: "Run an automation on the merged engine (a test run notifies only you)", request: { ...idParam, body: jsonBody(RunAutomationBody) }, responses: { 200: jsonRes(AutomationRun), ...errorResponses } });
const runs = createRoute({ method: "get", path: "/automations/{id}/runs", tags, summary: "An automation's last runs on the merged engine", request: idParam, responses: { 200: jsonRes(AutomationRunList), ...errorResponses } });
const enable = createRoute({ method: "post", path: "/automations/{id}/enabled", tags, summary: "Turn an automation's triggers on or off", request: { ...idParam, body: jsonBody(SetAutomationEnabledBody) }, responses: { 200: jsonRes(AutomationSummary), ...errorResponses } });
const triggers = createRoute({ method: "get", path: "/automations/{id}/triggers", tags, summary: "An automation's triggers, webhook and ping URLs and next run", request: idParam, responses: { 200: jsonRes(AutomationTriggers), ...errorResponses } });
const getRun = createRoute({ method: "get", path: "/automation-runs/{run}", tags, summary: "One run and its steps", request: runParam, responses: { 200: jsonRes(AutomationRun), ...errorResponses } });
const stopRun = createRoute({ method: "post", path: "/automation-runs/{run}/stop", tags, summary: "Stop a run: what is left is skipped", request: runParam, responses: { 200: jsonRes(AutomationRun), ...errorResponses } });
const resumeRun = createRoute({ method: "post", path: "/automation-runs/{run}/resume", tags, summary: "Approve what a waiting run waits for; it goes on from there", request: runParam, responses: { 200: jsonRes(AutomationRun), ...errorResponses } });
const tools = createRoute({
	method: "get",
	path: "/projects/{project}/automations/tools",
	tags,
	summary: "The project's automations offered as agent tools (their button's agentTool), with their inputs as JSON Schema",
	request: projectParam,
	responses: { 200: jsonRes(AutomationToolList), ...errorResponses },
});
const move = createRoute({
	method: "post",
	path: "/automations/{id}/move",
	tags,
	summary: "Pin an automation to another of the org's runners, or back to the project's own computer",
	request: { ...idParam, body: jsonBody(MoveAutomationBody) },
	responses: { 200: jsonRes(AutomationSummary), ...errorResponses },
});
const hook = createRoute({
	method: "post",
	path: "/hooks/automations/{token}",
	tags,
	summary: "Start an automation from its webhook (the token is the credential; the JSON body is the trigger)",
	request: { params: z.object({ token: z.string() }) },
	responses: { 202: jsonRes(z.object({ runId: z.string() })), ...errorResponses },
});

export function registerAutomationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The indexed row an id names, after checking the caller may open its project (else 404). */
	const automationFor = async (c: Parameters<typeof requireWorkspace>[0], id: string, need: "view" | "edit" = "view") => {
		requireAuth(c);
		const row = await automationById(db, id);
		if (!row?.projectId) throw notFound("automation_not_found");
		// Authorize with the caller, route with the row: a project the caller cannot open answers 404.
		const scope = await requireWorkspace(c, row.projectId, need);
		return { row, scope };
	};
	const runFor = async (c: Parameters<typeof requireWorkspace>[0], id: string, need: "view" | "edit" = "view") => {
		requireAuth(c);
		const r = await runById(deps, id);
		if (!r) throw notFound("run_not_found");
		await requireWorkspace(c, r.projectId, need);
		return r;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		// What is on the computer comes too, when it answers in time; else the page hears of it (`fs.changed`).
		await Promise.race([syncDiskFlows(deps, scope.workspace.id), Bun.sleep(DISK_WAIT_MS)]);
		return c.json({ automations: await listAutomations(db, scope.workspace.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await automationFor(c, c.req.valid("param").id);
		return c.json(await automationDetail(deps, row), 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		return c.json(await createAutomation(deps, scope.workspace.id, c.req.valid("json").flow, scope.auth.user.id), 200);
	});

	v1.openapi(saveFlowRoute, async (c) => {
		const { row, scope } = await automationFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		return c.json(await saveFlow(deps, row, body.flow, scope.auth.user.id, body.baseVersion), 200);
	});

	v1.openapi(writeBundles, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		return c.json(await writePendingBundles(deps, scope.workspace.id), 200);
	});

	v1.openapi(health, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json(await healthOverview(deps, scope.workspace.id), 200);
	});

	v1.openapi(importRoute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const body = c.req.valid("json");
		const { flow, warnings } = importedFlow(body);
		if (body.dryRun) return c.json({ flow, warnings, automation: null }, 200);
		const row = await saveImported(deps, scope.workspace.id, flow, scope.auth.user.id);
		return c.json({ flow: row.spec, warnings, automation: automationSummary(row) }, 200);
	});

	v1.openapi(run, async (c) => {
		const { row, scope } = await automationFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const { run: started, done } = await startAutomationRun(deps, row, { trigger: { type: "manual" }, inputs: body.inputs, test: body.test, fromStep: body.fromStep, userId: scope.auth.user.id });
		void done.catch((err) => console.error(JSON.stringify({ tag: "automation_run_failed", run: started.id, error: String(err) })));
		return c.json(runView(started), 200);
	});

	v1.openapi(runs, async (c) => {
		const { row } = await automationFor(c, c.req.valid("param").id);
		return c.json({ runs: (await runsOf(deps, row.objectId)).map(runView) }, 200);
	});

	v1.openapi(enable, async (c) => {
		const { row } = await automationFor(c, c.req.valid("param").id, "edit");
		const { enabled } = c.req.valid("json");
		if (enabled && !flowRunnable(row)) throw new RequestError(409, "flow_invalid", `Its flow.yaml has a problem, so it cannot be turned on: ${(row.bundleError ?? "it has no steps").split("\n")[0]}`);
		const { needs } = enabled ? await summaryOf(db, row) : { needs: [] };
		if (needs.length) throw new RequestError(409, "missing_secret", `${needs.join(", ")} ${needs.length === 1 ? "has" : "have"} no value yet: set ${needs.length === 1 ? "it" : "them"} on the automation, then turn it on.`);
		// Turning a draft on is the person's yes to it: from here its saved flow is what runs, whatever its folder gets.
		const [saved] = await db.update(automation).set({ enabled, ...(enabled ? { draft: false } : {}) }).where(eq(automation.objectId, row.objectId)).returning();
		return c.json(await summaryOf(db, await syncTriggers(deps, saved!)), 200);
	});

	v1.openapi(tools, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		const list = (await listAutomations(db, scope.workspace.id)).filter((a) => a.indexed && a.enabled && !a.draft && a.button?.agentTool);
		return c.json(
			{
				tools: list.map((a) => ({
					automationId: a.id,
					slug: a.slug,
					name: automationToolName(a),
					description: a.button?.toolDescription || a.description || a.title,
					inputSchema: inputsJsonSchema(a.inputs),
				})),
			},
			200,
		);
	});

	v1.openapi(move, async (c) => {
		const { row, scope } = await automationFor(c, c.req.valid("param").id, "edit");
		const { runnerId } = c.req.valid("json");
		if (runnerId) {
			// The runner must be the same org's; another org's is answered as not there.
			const [r] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.id, runnerId), eq(runner.orgId, scope.workspace.orgId)));
			if (!r) throw new RequestError(400, "runner_not_found", "That runner is not one of this organization's.");
		}
		const [saved] = await db.update(automation).set({ runsOn: runnerId }).where(eq(automation.objectId, row.objectId)).returning();
		return c.json(automationSummary(saved!, saved!.lastHealth), 200);
	});

	v1.openapi(triggers, async (c) => {
		// The URLs carry the tokens: edit access, as the old flows' webhook URL.
		const { row } = await automationFor(c, c.req.valid("param").id, "edit");
		return c.json(triggersView(deps, await syncTriggers(deps, row)), 200);
	});

	v1.openapi(getRun, async (c) => c.json(runView(await runFor(c, c.req.valid("param").run)), 200));

	v1.openapi(stopRun, async (c) => {
		const r = await runFor(c, c.req.valid("param").run, "edit");
		return c.json(runView(await stopAutomationRun(deps, r)), 200);
	});

	v1.openapi(resumeRun, async (c) => {
		const r = await runFor(c, c.req.valid("param").run, "edit");
		if (r.status !== "waiting") throw new RequestError(409, "run_not_waiting", "This run is not waiting for anything.");
		const row = await automationById(db, r.objectId);
		if (!row) throw notFound("automation_not_found");
		const { run: resumed, done } = await startAutomationRun(deps, row, { trigger: r.trigger as { type: "manual" }, test: r.test, userId: requireAuth(c).user.id, resume: r });
		void done.catch((err) => console.error(JSON.stringify({ tag: "automation_run_failed", run: resumed.id, error: String(err) })));
		return c.json(runView(resumed), 200);
	});

	v1.openapi(hook, async (c) => {
		let body: unknown = {};
		if ((c.req.header("content-type") ?? "").includes("json")) {
			const text = await c.req.text();
			if (text.length > 256 * 1024) throw new RequestError(413, "too_large", "The body is over 256 KB.");
			try {
				body = text ? JSON.parse(text) : {};
			} catch {
				throw new RequestError(400, "invalid_body", "The body is not JSON.");
			}
		}
		return c.json(await fireWebhook(deps, c.req.valid("param").token, body), 202);
	});
}

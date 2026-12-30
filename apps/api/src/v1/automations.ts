/**
 * Automations (A54, DM20): the index of a project's `.flow` bundles, read with what is not indexed yet (actions,
 * health-check flows and cron monitors keep running until cut-over: dual read). Reading needs view access to the
 * project; an automation in a project the caller cannot open is not found.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { AutomationDetail, AutomationList } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { automationById, automationSummary, listAutomations } from "../lib/automations/index.ts";
import { writePendingBundles } from "../lib/automations/bundles.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["automations"];

const list = createRoute({ method: "get", path: "/projects/{project}/automations", tags, summary: "A project's automations (indexed and not yet indexed)", request: { params: z.object({ project: z.string() }) }, responses: { 200: jsonRes(AutomationList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/automations/{id}", tags, summary: "One indexed automation and its flow, by its id or the id it was migrated from", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(AutomationDetail), ...errorResponses } });
const writeBundles = createRoute({
	method: "post",
	path: "/projects/{project}/automations/write-bundles",
	tags,
	summary: "Write the project's pending .flow bundles on its computer now",
	request: { params: z.object({ project: z.string() }) },
	responses: { 200: jsonRes(z.object({ written: z.number().int(), pending: z.number().int() })), ...errorResponses },
});

export function registerAutomationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json({ automations: await listAutomations(db, scope.workspace.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		requireAuth(c);
		const row = await automationById(db, c.req.valid("param").id);
		if (!row?.projectId) throw notFound("automation_not_found");
		// Authorize with the caller, route with the row: a project the caller cannot open answers 404.
		await requireWorkspace(c, row.projectId);
		return c.json({ ...automationSummary(row), flow: row.spec }, 200);
	});

	v1.openapi(writeBundles, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		return c.json(await writePendingBundles(deps, scope.workspace.id), 200);
	});
}

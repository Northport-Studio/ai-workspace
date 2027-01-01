import { createRoute, z } from "@hono/zod-openapi";
import {
	CreateMaintenanceBody,
	CreateStatusComponentBody,
	CreateStatusPageBody,
	MaintenanceList,
	MaintenanceWindow,
	Ok,
	PatchMaintenanceBody,
	PatchStatusComponentBody,
	PatchStatusPageBody,
	StatusComponent,
	StatusPage,
	StatusPageList,
	StatusSubscriberList,
} from "@yard/shared/contract";
import { desc, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { statusSubscriber } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireComponent, requireMaintenance, requirePage, requireSubscriber } from "../lib/status/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

/**
 * Status pages of a project (docs/public/features/status-pages.md): the page, its components (made of the project's
 * automations with a `health` block, heartbeats, and until cut-over its old flows and cron monitors), maintenance
 * windows and subscribers. Viewers read; editors write. Part of Automations (A63): moved here from the health-checks
 * mod, so turning that mod off no longer takes the pages away. The public pages are `status-public.ts`.
 */

const tags = ["status"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/status-pages", tags, summary: "The workspace's status pages, with their components' state", request: { params: WsParam }, responses: { 200: jsonRes(StatusPageList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/status-pages", tags, summary: "Create a status page (unpublished until you publish it)", request: { params: WsParam, body: jsonBody(CreateStatusPageBody) }, responses: { 200: jsonRes(StatusPage), ...errorResponses } });
const get = createRoute({ method: "get", path: "/status-pages/{id}", tags, summary: "One status page with its components", request: { params: IdParam }, responses: { 200: jsonRes(StatusPage), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/status-pages/{id}", tags, summary: "Change a page: title, address, published, subscriptions, auto-incidents", request: { params: IdParam, body: jsonBody(PatchStatusPageBody) }, responses: { 200: jsonRes(StatusPage), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/status-pages/{id}", tags, summary: "Delete a page with its incidents, maintenance and subscribers", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const addComponent = createRoute({ method: "post", path: "/status-pages/{id}/components", tags, summary: "Add a component made of flows and cron monitors of the page's workspace", request: { params: IdParam, body: jsonBody(CreateStatusComponentBody) }, responses: { 200: jsonRes(StatusComponent), ...errorResponses } });
const patchComponent = createRoute({ method: "patch", path: "/status-components/{id}", tags, summary: "Change a component", request: { params: IdParam, body: jsonBody(PatchStatusComponentBody) }, responses: { 200: jsonRes(StatusComponent), ...errorResponses } });
const removeComponent = createRoute({ method: "delete", path: "/status-components/{id}", tags, summary: "Remove a component from its page", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const listMaintenance = createRoute({ method: "get", path: "/status-pages/{id}/maintenance", tags, summary: "A page's maintenance windows, newest first", request: { params: IdParam }, responses: { 200: jsonRes(MaintenanceList), ...errorResponses } });
const createMaintenance = createRoute({ method: "post", path: "/status-pages/{id}/maintenance", tags, summary: "Schedule maintenance; subscribers hear when it starts and ends", request: { params: IdParam, body: jsonBody(CreateMaintenanceBody) }, responses: { 200: jsonRes(MaintenanceWindow), ...errorResponses } });
const patchMaintenance = createRoute({ method: "patch", path: "/maintenance/{id}", tags, summary: "Change a maintenance window", request: { params: IdParam, body: jsonBody(PatchMaintenanceBody) }, responses: { 200: jsonRes(MaintenanceWindow), ...errorResponses } });
const removeMaintenance = createRoute({ method: "delete", path: "/maintenance/{id}", tags, summary: "Delete a maintenance window", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const listSubscribers = createRoute({ method: "get", path: "/status-pages/{id}/subscribers", tags, summary: "A page's email subscribers (confirmed or waiting)", request: { params: IdParam }, responses: { 200: jsonRes(StatusSubscriberList), ...errorResponses } });
const removeSubscriber = createRoute({ method: "delete", path: "/status-subscribers/{id}", tags, summary: "Remove a subscriber", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerStatusPageRoutes(v1: App, deps: AppDeps): void {
	const status = () => deps.status;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ pages: await status().listPages(scope.workspace.id) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await status().createPage({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await status().pageDto(row), 200);
	});

	v1.openapi(get, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id);
		return c.json(await status().pageDto(page), 200);
	});

	v1.openapi(patch, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id, "edit");
		return c.json(await status().pageDto(await status().updatePage(page, c.req.valid("json"))), 200);
	});

	v1.openapi(remove, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id, "edit");
		await status().deletePage(page);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(addComponent, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id, "edit");
		const row = await status().createComponent(page, c.req.valid("json"));
		const states = await status().componentStates(page, [row]);
		return c.json(status().componentDto(row, states.get(row.id) ?? "unknown"), 200);
	});

	v1.openapi(patchComponent, async (c) => {
		const { component, page } = await requireComponent(c, c.req.valid("param").id, "edit");
		const row = await status().updateComponent(component, page, c.req.valid("json"));
		const states = await status().componentStates(page, [row]);
		return c.json(status().componentDto(row, states.get(row.id) ?? "unknown"), 200);
	});

	v1.openapi(removeComponent, async (c) => {
		const { component } = await requireComponent(c, c.req.valid("param").id, "edit");
		await status().deleteComponent(component);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(listMaintenance, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id);
		return c.json({ maintenance: await status().listMaintenance(page.id) }, 200);
	});

	v1.openapi(createMaintenance, async (c) => {
		const { page, scope } = await requirePage(c, c.req.valid("param").id, "edit");
		return c.json(status().maintenanceDto(await status().createMaintenance(page, c.req.valid("json"), scope.auth.user.id)), 200);
	});

	v1.openapi(patchMaintenance, async (c) => {
		const { maintenance, page } = await requireMaintenance(c, c.req.valid("param").id, "edit");
		return c.json(status().maintenanceDto(await status().updateMaintenance(maintenance, page, c.req.valid("json"))), 200);
	});

	v1.openapi(removeMaintenance, async (c) => {
		const { maintenance } = await requireMaintenance(c, c.req.valid("param").id, "edit");
		await status().deleteMaintenance(maintenance);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(listSubscribers, async (c) => {
		const { page } = await requirePage(c, c.req.valid("param").id);
		const rows = await deps.db.select().from(statusSubscriber).where(eq(statusSubscriber.pageId, page.id)).orderBy(desc(statusSubscriber.createdAt)).limit(1000);
		return c.json({ subscribers: rows.map((s) => ({ id: s.id, email: s.email, confirmed: !!s.confirmedAt, confirmedAt: s.confirmedAt?.toISOString() ?? null, createdAt: s.createdAt.toISOString() })) }, 200);
	});

	v1.openapi(removeSubscriber, async (c) => {
		const { subscriber } = await requireSubscriber(c, c.req.valid("param").id, "edit");
		await deps.db.delete(statusSubscriber).where(eq(statusSubscriber.id, subscriber.id));
		return c.json({ ok: true as const }, 200);
	});
}

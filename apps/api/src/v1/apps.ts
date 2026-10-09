import { createRoute, z } from "@hono/zod-openapi";
import { AppActionBody, AppLogs, DbQueryBody, DbRows, DbTable, HostedTicket, HostedTicketBody, ProjectApps } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["apps"];
const IdParam = z.object({ id: z.string() });
const AppParam = IdParam.extend({ repo: z.string(), name: z.string() });

const list = createRoute({ method: "get", path: "/containers/{id}/apps", tags, summary: "A project's apps: their config after the layers are merged, and their instances on the runner that hosts them", request: { params: IdParam }, responses: { 200: jsonRes(ProjectApps), ...errorResponses } });
const one = (action: "start" | "stop" | "restart" | "reset", summary: string) =>
	createRoute({ method: "post", path: `/containers/{id}/apps/{repo}/{name}/${action}`, tags, summary, request: { params: AppParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(ProjectApps), ...errorResponses } });
const all = (action: "start" | "stop" | "reset", summary: string) =>
	createRoute({ method: "post", path: `/containers/{id}/apps/${action}`, tags, summary, request: { params: IdParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(ProjectApps), ...errorResponses } });
const logs = createRoute({
	method: "get",
	path: "/containers/{id}/apps/{repo}/{name}/logs",
	tags,
	summary: "The backlog of an app's build and run log (live lines follow as app.log events)",
	request: { params: AppParam, query: z.object({ since: z.coerce.number().int().min(0).optional(), tail: z.coerce.number().int().min(1).max(2000).optional() }) },
	responses: { 200: jsonRes(AppLogs), ...errorResponses },
});
const tables = createRoute({ method: "get", path: "/containers/{id}/apps/{repo}/{name}/db/tables", tags, summary: "Tables of a database app", request: { params: AppParam }, responses: { 200: jsonRes(z.object({ tables: z.array(DbTable) })), ...errorResponses } });
const rows = createRoute({
	method: "get",
	path: "/containers/{id}/apps/{repo}/{name}/db/rows",
	tags,
	summary: "A page of rows of one table of a database app",
	request: { params: AppParam, query: z.object({ table: z.string().min(1).max(200), offset: z.coerce.number().int().min(0).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }) },
	responses: { 200: jsonRes(DbRows), ...errorResponses },
});
const query = createRoute({ method: "post", path: "/containers/{id}/apps/{repo}/{name}/db/query", tags, summary: "A read-only query on a database app (writes are refused)", request: { params: AppParam, body: jsonBody(DbQueryBody) }, responses: { 200: jsonRes(DbRows), ...errorResponses } });
const ticket = createRoute({
	method: "post",
	path: "/hosted/auth/ticket",
	tags,
	summary: "A short-lived ticket that opens one team app's host for the caller, if they can see its project",
	request: { body: jsonBody(HostedTicketBody) },
	responses: { 200: jsonRes(HostedTicket), ...errorResponses },
});

/** A project's apps on a runner with hosting (docs/hosting.md): lifecycle, logs, the data browser, and tickets for team apps. */
export function registerAppRoutes(v1: App, deps: AppDeps): void {
	const { apps } = deps;

	v1.openapi(list, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await apps.view(row), 200);
	});

	for (const action of ["start", "stop", "restart", "reset"] as const) {
		const summary = { start: "Start an app (and what it depends on)", stop: "Stop an app; its data stays", restart: "Restart an app; it is rebuilt only when the source changed", reset: "Remove an app's container, image and logs, and its data unless keepData" }[action];
		v1.openapi(one(action, summary), async (c) => {
			const { id, repo, name } = c.req.valid("param");
			const { row, scope } = await requireProject(c, id, "edit");
			const body = c.req.valid("json");
			const target = { repo, name };
			if (action === "stop") return c.json(await apps.stop(row, target), 200);
			if (action === "reset") return c.json((await apps.reset(row, target, { keepData: !!body.keepData }))!, 200);
			return c.json(await apps.start(row, target, scope.auth.user, { restart: action === "restart" }), 200);
		});
	}

	for (const action of ["start", "stop", "reset"] as const) {
		const summary = { start: "Start every app of the project, in dependency order", stop: "Stop every app of the project", reset: "Reset every app of the project" }[action];
		v1.openapi(all(action, summary), async (c) => {
			const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
			const body = c.req.valid("json");
			if (action === "stop") return c.json(await apps.stop(row, null), 200);
			if (action === "reset") return c.json((await apps.reset(row, null, { keepData: !!body.keepData }))!, 200);
			return c.json(await apps.start(row, null, scope.auth.user), 200);
		});
	}

	v1.openapi(logs, async (c) => {
		const { id, repo, name } = c.req.valid("param");
		const { row } = await requireProject(c, id, "view");
		const q = c.req.valid("query");
		return c.json(await apps.logs(row, { repo, name }, q.since ?? 0, q.tail ?? 500), 200);
	});

	v1.openapi(tables, async (c) => {
		const { id, repo, name } = c.req.valid("param");
		const { row } = await requireProject(c, id, "edit");
		return c.json(await apps.dbTables(row, { repo, name }), 200);
	});

	v1.openapi(rows, async (c) => {
		const { id, repo, name } = c.req.valid("param");
		const { row } = await requireProject(c, id, "edit");
		const q = c.req.valid("query");
		return c.json(await apps.dbRows(row, { repo, name }, q.table, q.offset ?? 0, q.limit ?? 50), 200);
	});

	v1.openapi(query, async (c) => {
		const { id, repo, name } = c.req.valid("param");
		const { row } = await requireProject(c, id, "edit");
		return c.json(await apps.dbQuery(row, { repo, name }, c.req.valid("json").sql), 200);
	});

	v1.openapi(ticket, async (c) => {
		const auth = requireAuth(c);
		return c.json(await apps.mintTicket(auth.user.id, c.req.valid("json").url), 200);
	});
}

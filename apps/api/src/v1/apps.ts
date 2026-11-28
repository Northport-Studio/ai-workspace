import { createRoute, z } from "@hono/zod-openapi";
import { newId } from "@yard/shared";
import { AppActionBody, AppLogs, DbQueryBody, DbRows, DbTable, HostedTicket, HostedTicketBody, ProjectApps, Terminal, WorkspaceApps, WorkspaceAppsRunning } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["apps"];
const IdParam = z.object({ id: z.string() });
const AppParam = IdParam.extend({ repo: z.string(), name: z.string() });

const list = createRoute({ method: "get", path: "/containers/{id}/apps", tags, summary: "A project's apps: their config after the layers are merged, and their instances on the runner that hosts them", request: { params: IdParam }, responses: { 200: jsonRes(ProjectApps), ...errorResponses } });
const one = (action: "start" | "stop" | "restart" | "reset" | "rotate-link", summary: string) =>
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
// A workspace's own apps mirror the project ones. `view`, `running`, `start`, `stop` and `reset` are one segment after
// `apps`, an action on one app three: neither meets the config routes (`…/apps/{repo}/{name}`, two).
const WsParam = z.object({ ws: z.string() });
const WsAppParam = WsParam.extend({ repo: z.string(), name: z.string() });
const wsView = createRoute({
	method: "get",
	path: "/workspaces/{ws}/apps/view",
	tags,
	summary: "A workspace's own apps (run from its copy of each repository, on the base branch) with their instances, and the previews of its open projects",
	request: { params: WsParam },
	responses: { 200: jsonRes(WorkspaceApps), ...errorResponses },
});
const wsRunning = createRoute({ method: "get", path: "/workspaces/{ws}/apps/running", tags, summary: "How many of the workspace's own apps run right now", request: { params: WsParam }, responses: { 200: jsonRes(WorkspaceAppsRunning), ...errorResponses } });
const wsOne = (action: "start" | "stop" | "restart" | "reset" | "rotate-link", summary: string) =>
	createRoute({ method: "post", path: `/workspaces/{ws}/apps/{repo}/{name}/${action}`, tags, summary, request: { params: WsAppParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(WorkspaceApps), ...errorResponses } });
const wsAll = (action: "start" | "stop" | "reset", summary: string) =>
	createRoute({ method: "post", path: `/workspaces/{ws}/apps/${action}`, tags, summary, request: { params: WsParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(WorkspaceApps), ...errorResponses } });
const wsLogs = createRoute({
	method: "get",
	path: "/workspaces/{ws}/apps/{repo}/{name}/logs",
	tags,
	summary: "The backlog of a workspace app's build and run log; ask again with since for what came after",
	request: { params: WsAppParam, query: z.object({ since: z.coerce.number().int().min(0).optional(), tail: z.coerce.number().int().min(1).max(2000).optional() }) },
	responses: { 200: jsonRes(AppLogs), ...errorResponses },
});
const terminalSummary = "Open a shell in the app's container (it must be running); the terminal then attaches over the usual terminal socket";
const terminal = createRoute({ method: "post", path: "/containers/{id}/apps/{repo}/{name}/terminal", tags, summary: terminalSummary, request: { params: AppParam }, responses: { 200: jsonRes(Terminal), ...errorResponses } });
const wsTerminal = createRoute({ method: "post", path: "/workspaces/{ws}/apps/{repo}/{name}/terminal", tags, summary: terminalSummary, request: { params: WsAppParam }, responses: { 200: jsonRes(Terminal), ...errorResponses } });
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

/** A project's apps, and a workspace's own, on a runner with hosting (docs/hosting.md): lifecycle, logs, the data browser, and tickets for team apps. */
export function registerAppRoutes(v1: App, deps: AppDeps): void {
	const { apps } = deps;

	v1.openapi(list, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await apps.view(row), 200);
	});

	for (const action of ["start", "stop", "restart", "reset", "rotate-link"] as const) {
		const summary = {
			start: "Start an app (and what it depends on)",
			stop: "Stop an app; its data stays",
			restart: "Restart an app; it is rebuilt only when the source changed",
			reset: "Remove an app's container, image and logs, and its data unless keepData",
			"rotate-link": "Give an app's ports open to anyone with the link new random addresses; the old ones stop answering. A running app is restarted on the new ones. 409 `no_link_port` when no port is `link`.",
		}[action];
		v1.openapi(one(action, summary), async (c) => {
			const { id, repo, name } = c.req.valid("param");
			const { row, scope } = await requireProject(c, id, "edit");
			const body = c.req.valid("json");
			const target = { repo, name };
			if (action === "stop") return c.json(await apps.stop(row, target), 200);
			if (action === "reset") return c.json((await apps.reset(row, target, { keepData: !!body.keepData }))!, 200);
			if (action === "rotate-link") return c.json(await apps.rotateLink(row, target, scope.auth.user), 200);
			return c.json(await apps.start(row, target, scope.auth.user, { restart: action === "restart", renameHost: !!body.renameHost }), 200);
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

	// ---- the workspace's own apps ----

	v1.openapi(wsView, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await apps.workspaceView(scope.workspace), 200);
	});

	v1.openapi(wsRunning, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ running: await apps.runningCount(scope.workspace.id) }, 200);
	});

	for (const action of ["start", "stop", "restart", "reset", "rotate-link"] as const) {
		const summary = {
			"rotate-link": "Give a workspace app's ports open to anyone with the link new random addresses; the old ones stop answering",
			start: "Start an app of the workspace itself (and what it depends on), from the workspace's copy of the repository",
			stop: "Stop a workspace app; its data stays",
			restart: "Restart a workspace app; it is rebuilt only when the source changed",
			reset: "Remove a workspace app's container, image and logs, and its data unless keepData",
		}[action];
		v1.openapi(wsOne(action, summary), async (c) => {
			const { ws, repo, name } = c.req.valid("param");
			const scope = await requireWorkspace(c, ws, "edit");
			const owner = { workspace: scope.workspace };
			const body = c.req.valid("json");
			const target = { repo, name };
			if (action === "stop") await apps.stop(owner, target);
			else if (action === "reset") await apps.reset(owner, target, { keepData: !!body.keepData });
			else if (action === "rotate-link") await apps.rotateLink(owner, target, scope.auth.user);
			else await apps.start(owner, target, scope.auth.user, { restart: action === "restart", renameHost: !!body.renameHost });
			return c.json(await apps.workspaceView(scope.workspace), 200);
		});
	}

	for (const action of ["start", "stop", "reset"] as const) {
		const summary = { start: "Start every app of the workspace itself, in dependency order", stop: "Stop every app of the workspace itself", reset: "Reset every app of the workspace itself" }[action];
		v1.openapi(wsAll(action, summary), async (c) => {
			const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
			const owner = { workspace: scope.workspace };
			const body = c.req.valid("json");
			if (action === "stop") await apps.stop(owner, null);
			else if (action === "reset") await apps.reset(owner, null, { keepData: !!body.keepData });
			else await apps.start(owner, null, scope.auth.user);
			return c.json(await apps.workspaceView(scope.workspace), 200);
		});
	}

	v1.openapi(wsLogs, async (c) => {
		const { ws, repo, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const q = c.req.valid("query");
		return c.json(await apps.logs({ workspace: scope.workspace }, { repo, name }, q.since ?? 0, q.tail ?? 500), 200);
	});

	/** One shell per app and person-session: opening it again attaches to the one that is open. */
	async function openAppTerminal(scope: { auth: { user: { id: string } } }, owner: Parameters<typeof apps.terminalTarget>[0], target: { repo: string; name: string }, container: string | null) {
		const found = await apps.terminalTarget(owner, target);
		const open = deps.terminals.forWorkspace(found.workspaceId).find((t) => t.appInstanceId === found.instanceId && t.userId === scope.auth.user.id);
		if (open) return { id: open.id, container: open.container, title: open.title };
		const record = { id: newId("trm"), workspaceId: found.workspaceId, container, appInstanceId: found.instanceId, runnerId: found.runnerId, title: target.name, userId: scope.auth.user.id, shared: false };
		deps.terminals.add(record);
		return { id: record.id, container, title: record.title };
	}

	v1.openapi(terminal, async (c) => {
		const { id, repo, name } = c.req.valid("param");
		const { row, scope } = await requireProject(c, id, "edit");
		return c.json(await openAppTerminal(scope, row, { repo, name }, null), 200);
	});

	v1.openapi(wsTerminal, async (c) => {
		const { ws, repo, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		return c.json(await openAppTerminal(scope, { workspace: scope.workspace }, { repo, name }, null), 200);
	});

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

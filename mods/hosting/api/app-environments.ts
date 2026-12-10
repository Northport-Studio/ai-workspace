import { createRoute, z } from "@hono/zod-openapi";
import { newId } from "@yard/shared";
import { AppActionBody, AppEnvironment, AppEnvironmentApps, AppEnvironmentList, AppLogs, CreateAppEnvironmentBody, Ok, PatchAppEnvironmentBody, Terminal } from "@yard/shared/contract";
import type { App } from "@yard/api/app.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { AppEnvironments } from "@yard/api/lib/apps/environments.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

// Under `app-environments`, not `apps/environments`: `/workspaces/{ws}/apps/{repo}/{name}` (an app config) would match
// `apps/environments/{env}` as well.
const tags = ["apps"];
const WsParam = z.object({ ws: z.string() });
const EnvParam = WsParam.extend({ env: z.string() });
const EnvAppParam = EnvParam.extend({ repo: z.string(), name: z.string() });
const base = "/workspaces/{ws}/app-environments";

const list = createRoute({ method: "get", path: base, tags, summary: "A workspace's app environments: named sets of its apps with no project behind them, each from a branch chosen per repository", request: { params: WsParam }, responses: { 200: jsonRes(AppEnvironmentList), ...errorResponses } });
const create = createRoute({
	method: "post",
	path: base,
	tags,
	summary: "Make an environment (409 `slug_taken`, 409 `too_many_environments` past 10); with start, its apps start at once from their branches",
	request: { params: WsParam, body: jsonBody(CreateAppEnvironmentBody) },
	responses: { 201: jsonRes(AppEnvironment), ...errorResponses },
});
const patch = createRoute({ method: "patch", path: `${base}/{env}`, tags, summary: "Rename an environment, or give repositories another branch: their running apps restart with the new source", request: { params: EnvParam, body: jsonBody(PatchAppEnvironmentBody) }, responses: { 200: jsonRes(AppEnvironment), ...errorResponses } });
const remove = createRoute({ method: "delete", path: `${base}/{env}`, tags, summary: "Delete an environment: its apps are taken down with their data (volumes, database credentials, names on the edge, network) and its env values go", request: { params: EnvParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const view = createRoute({ method: "get", path: `${base}/{env}/view`, tags, summary: "An environment's apps with their instances, as the workspace's own are listed", request: { params: EnvParam }, responses: { 200: jsonRes(AppEnvironmentApps), ...errorResponses } });
const one = (action: "start" | "stop" | "restart" | "reset", summary: string) =>
	createRoute({ method: "post", path: `${base}/{env}/apps/{repo}/{name}/${action}`, tags, summary, request: { params: EnvAppParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(AppEnvironmentApps), ...errorResponses } });
const all = (action: "start" | "stop" | "reset", summary: string) =>
	createRoute({ method: "post", path: `${base}/{env}/apps/${action}`, tags, summary, request: { params: EnvParam, body: jsonBody(AppActionBody) }, responses: { 200: jsonRes(AppEnvironmentApps), ...errorResponses } });
const logs = createRoute({
	method: "get",
	path: `${base}/{env}/apps/{repo}/{name}/logs`,
	tags,
	summary: "The backlog of an environment app's build and run log; ask again with since for what came after",
	request: { params: EnvAppParam, query: z.object({ since: z.coerce.number().int().min(0).optional(), tail: z.coerce.number().int().min(1).max(2000).optional() }) },
	responses: { 200: jsonRes(AppLogs), ...errorResponses },
});
const terminal = createRoute({ method: "post", path: `${base}/{env}/apps/{repo}/{name}/terminal`, tags, summary: "Open a shell in an environment app's container (it must be running)", request: { params: EnvAppParam }, responses: { 200: jsonRes(Terminal), ...errorResponses } });

/** App environments of a workspace (docs/hosting.md, Environments). Viewers see them; editors make, change, start and delete them. */
export default function registerAppEnvironmentRoutes(v1: App, deps: AppDeps): void {
	const { apps } = deps;
	const environments = new AppEnvironments(deps);

	const scoped = async (c: Parameters<typeof requireWorkspace>[0], ws: string, env: string, need: "view" | "edit") => {
		const scope = await requireWorkspace(c, ws, need);
		const environment = await environments.find(scope.workspace, env);
		return { scope, environment, owner: { workspace: scope.workspace, environment } };
	};
	const answer = async (owner: { workspace: Parameters<typeof environments.list>[0]; environment: Awaited<ReturnType<typeof environments.find>> }) => ({ ...(await apps.view(owner)), environment: await environments.dto(owner.environment) });

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await environments.list(scope.workspace), 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const row = await environments.create(scope.workspace, body, scope.auth.user.id);
		// A start that cannot happen (no runner hosts, a branch gone) leaves the environment made: its rows say why.
		if (body.start) await apps.start({ workspace: scope.workspace, environment: row }, null, scope.auth.user).catch((err) => console.error(JSON.stringify({ tag: "app_environment_start_failed", environmentId: row.id, error: String(err) })));
		return c.json(await environments.dto(row), 201);
	});

	v1.openapi(patch, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment } = await scoped(c, p.ws, p.env, "edit");
		return c.json(await environments.dto(await environments.update(scope.workspace, environment, c.req.valid("json"))), 200);
	});

	v1.openapi(remove, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment } = await scoped(c, p.ws, p.env, "edit");
		await environments.remove(scope.workspace, environment);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(view, async (c) => {
		const p = c.req.valid("param");
		const { owner } = await scoped(c, p.ws, p.env, "view");
		return c.json(await answer(owner), 200);
	});

	for (const action of ["start", "stop", "restart", "reset"] as const) {
		const summary = {
			start: "Start an app of an environment (and what it depends on), from its branch",
			stop: "Stop an environment's app; its data stays",
			restart: "Restart an environment's app; it is rebuilt only when the source changed",
			reset: "Remove an environment app's container, image and logs, and its data unless keepData",
		}[action];
		v1.openapi(one(action, summary), async (c) => {
			const p = c.req.valid("param");
			const { scope, owner } = await scoped(c, p.ws, p.env, "edit");
			const body = c.req.valid("json");
			const target = { repo: p.repo, name: p.name };
			if (action === "stop") await apps.stop(owner, target);
			else if (action === "reset") await apps.reset(owner, target, { keepData: !!body.keepData });
			else await apps.start(owner, target, scope.auth.user, { restart: action === "restart", renameHost: !!body.renameHost });
			return c.json(await answer(owner), 200);
		});
	}

	for (const action of ["start", "stop", "reset"] as const) {
		const summary = { start: "Start every app of an environment, in dependency order", stop: "Stop every app of an environment", reset: "Reset every app of an environment" }[action];
		v1.openapi(all(action, summary), async (c) => {
			const p = c.req.valid("param");
			const { scope, owner } = await scoped(c, p.ws, p.env, "edit");
			const body = c.req.valid("json");
			if (action === "stop") await apps.stop(owner, null);
			else if (action === "reset") await apps.reset(owner, null, { keepData: !!body.keepData });
			else await apps.start(owner, null, scope.auth.user);
			return c.json(await answer(owner), 200);
		});
	}

	v1.openapi(logs, async (c) => {
		const p = c.req.valid("param");
		const { owner } = await scoped(c, p.ws, p.env, "view");
		const q = c.req.valid("query");
		return c.json(await apps.logs(owner, { repo: p.repo, name: p.name }, q.since ?? 0, q.tail ?? 500), 200);
	});

	/** One shell per app and person-session, as for the workspace's own apps. */
	v1.openapi(terminal, async (c) => {
		const p = c.req.valid("param");
		const { scope, owner } = await scoped(c, p.ws, p.env, "edit");
		const found = await apps.terminalTarget(owner, { repo: p.repo, name: p.name });
		const open = deps.terminals.forWorkspace(found.workspaceId).find((t) => t.appInstanceId === found.instanceId && t.userId === scope.auth.user.id);
		if (open) return c.json({ id: open.id, container: open.container, title: open.title }, 200);
		const record = { id: newId("trm"), workspaceId: found.workspaceId, container: null, appInstanceId: found.instanceId, runnerId: found.runnerId, title: `${p.name} (${owner.environment.slug})`, userId: scope.auth.user.id, shared: false };
		deps.terminals.add(record);
		return c.json({ id: record.id, container: null, title: record.title }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { ChooseRemoteRunnerBody, ProjectNeeds, RemoteRunDto, RemoteRunLog, StartRemoteRunBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["remote-runs"];
const IdParam = z.object({ id: z.string() });
const RunParam = IdParam.extend({ run: z.string().max(64) });

const needs = createRoute({
	method: "get",
	path: "/containers/{id}/needs",
	tags,
	summary: "What a project needs from a machine, and the organization's runners that could run its checks",
	request: { params: IdParam },
	responses: { 200: jsonRes(ProjectNeeds), ...errorResponses },
});
const choose = createRoute({
	method: "put",
	path: "/containers/{id}/remote-runner",
	tags,
	summary: "Pick the runner a project's remote runs go to (null: none)",
	request: { params: IdParam, body: jsonBody(ChooseRemoteRunnerBody) },
	responses: { 200: jsonRes(ProjectNeeds), ...errorResponses },
});
const start = createRoute({
	method: "post",
	path: "/containers/{id}/remote-runs",
	tags,
	summary: "Run a command (or a probe) of a project on its chosen runner, or on `runnerId` for a probe",
	request: { params: IdParam, body: jsonBody(StartRemoteRunBody) },
	responses: { 200: jsonRes(RemoteRunDto), ...errorResponses },
});
const list = createRoute({
	method: "get",
	path: "/containers/{id}/remote-runs",
	tags,
	summary: "A project's remote runs, newest first",
	request: { params: IdParam },
	responses: { 200: jsonRes(z.object({ runs: z.array(RemoteRunDto) }).meta({ id: "RemoteRunList" })), ...errorResponses },
});
const one = createRoute({
	method: "get",
	path: "/containers/{id}/remote-runs/{run}",
	tags,
	summary: "One remote run with its log (the lines Yard keeps of it)",
	request: { params: RunParam, query: z.object({ since: z.coerce.number().int().min(0).optional() }) },
	responses: { 200: jsonRes(RemoteRunLog), ...errorResponses },
});
const cancel = createRoute({
	method: "post",
	path: "/containers/{id}/remote-runs/{run}/cancel",
	tags,
	summary: "Stop a remote run",
	request: { params: RunParam },
	responses: { 200: jsonRes(RemoteRunDto), ...errorResponses },
});

/** Remote runs (docs/runner.md → Remote runs): a project's checks on another runner of its organization. */
export function registerRemoteRunRoutes(v1: App, deps: AppDeps): void {
	const actorOf = (c: Parameters<typeof requireAuth>[0], role: Parameters<typeof deps.remoteRuns.needsOf>[2]["role"]) => ({ userId: requireAuth(c).user.id, role });

	v1.openapi(needs, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await deps.remoteRuns.needsOf(scope.workspace, row, actorOf(c, scope.role)), 200);
	});

	v1.openapi(choose, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		const actor = actorOf(c, scope.role);
		await deps.remoteRuns.chooseRunner(scope.workspace, row, c.req.valid("json").runnerId, actor);
		const fresh = (await deps.containers.byId(row.id)) ?? row;
		return c.json(await deps.remoteRuns.needsOf(scope.workspace, fresh, actor), 200);
	});

	v1.openapi(start, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		return c.json(await deps.remoteRuns.start(scope.workspace, row, body, actorOf(c, scope.role)), 200);
	});

	v1.openapi(list, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json({ runs: await deps.remoteRuns.list(row) }, 200);
	});

	v1.openapi(one, async (c) => {
		const { id, run } = c.req.valid("param");
		const { row } = await requireProject(c, id, "view");
		return c.json(await deps.remoteRuns.log(row, run, c.req.valid("query").since ?? 0), 200);
	});

	v1.openapi(cancel, async (c) => {
		const { id, run } = c.req.valid("param");
		const { row, scope } = await requireProject(c, id, "edit");
		return c.json(await deps.remoteRuns.cancel(row, run, actorOf(c, scope.role)), 200);
	});
}

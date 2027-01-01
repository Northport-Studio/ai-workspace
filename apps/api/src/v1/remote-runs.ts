import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AllowWorkspaceRunnerBody, ChooseRemoteRunnerBody, DecideRemoteRunBody, PendingRemoteRuns, ProjectNeeds, RemoteRunDto, RemoteRunGrants, RemoteRunLog, StartRemoteRunBody, WorkspaceRunners } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["remote-runs"];
const IdParam = z.object({ id: z.string() });
const RunParam = IdParam.extend({ run: z.string().max(64) });
const WsParam = z.object({ ws: z.string() });
const WsRunnerParam = WsParam.extend({ runner: z.string().max(64) });
const OrgParam = z.object({ org: z.string() });
const OrgRunParam = OrgParam.extend({ run: z.string().max(64) });
const OrgGrantParam = OrgParam.extend({ grant: z.string().max(64) });

const pending = createRoute({
	method: "get",
	path: "/orgs/{org}/remote-runs/pending",
	tags,
	summary: "Remote runs waiting for the caller's permission (they own the computer, or allowed it in the workspace)",
	request: { params: OrgParam },
	responses: { 200: jsonRes(PendingRemoteRuns), ...errorResponses },
});
const decide = createRoute({
	method: "post",
	path: "/orgs/{org}/remote-runs/{run}/decision",
	tags,
	summary: "Answer a remote run's permission prompt: run once, always for this project, always on this computer, or deny",
	request: { params: OrgRunParam, body: jsonBody(DecideRemoteRunBody) },
	responses: { 200: jsonRes(RemoteRunDto), ...errorResponses },
});
const grants = createRoute({
	method: "get",
	path: "/orgs/{org}/remote-runs/grants",
	tags,
	summary: "Standing answers (always for a project, always on a computer) the caller may take back",
	request: { params: OrgParam },
	responses: { 200: jsonRes(RemoteRunGrants), ...errorResponses },
});
const revokeGrant = createRoute({
	method: "delete",
	path: "/orgs/{org}/remote-runs/grants/{grant}",
	tags,
	summary: "Take a standing answer back: later runs it covered ask again",
	request: { params: OrgGrantParam },
	responses: { 200: jsonRes(RemoteRunGrants), ...errorResponses },
});

const wsRunners = createRoute({
	method: "get",
	path: "/workspaces/{ws}/runners",
	tags,
	summary: "A workspace's home runner, the runners it allows for remote runs, and the ones the caller could allow",
	request: { params: WsParam },
	responses: { 200: jsonRes(WorkspaceRunners), ...errorResponses },
});
const allowRunner = createRoute({
	method: "put",
	path: "/workspaces/{ws}/runners/{runner}",
	tags,
	summary: "Allow a runner in a workspace (or for one of its projects): its agents' remote runs may go there",
	request: { params: WsRunnerParam, body: jsonBody(AllowWorkspaceRunnerBody) },
	responses: { 200: jsonRes(WorkspaceRunners), ...errorResponses },
});
const disallowRunner = createRoute({
	method: "delete",
	path: "/workspaces/{ws}/runners/{runner}",
	tags,
	summary: "Stop allowing a runner in a workspace",
	request: { params: WsRunnerParam },
	responses: { 200: jsonRes(WorkspaceRunners), ...errorResponses },
});
const clearNeed = createRoute({
	method: "delete",
	path: "/containers/{id}/needs",
	tags,
	summary: "Clear what a project needs from a machine (and its picked runner)",
	request: { params: IdParam },
	responses: { 200: jsonRes(ProjectNeeds), ...errorResponses },
});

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
		const body = c.req.valid("json");
		await deps.remoteRuns.chooseRunner(scope.workspace, row, body.runnerId, actor, body.scope);
		const fresh = (await deps.containers.byId(row.id)) ?? row;
		return c.json(await deps.remoteRuns.needsOf(scope.workspace, fresh, actor), 200);
	});

	v1.openapi(clearNeed, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		const actor = actorOf(c, scope.role);
		await deps.remoteRuns.clearNeed(row);
		const fresh = (await deps.containers.byId(row.id)) ?? row;
		return c.json(await deps.remoteRuns.needsOf(scope.workspace, fresh, actor), 200);
	});

	v1.openapi(wsRunners, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		return c.json(await deps.remoteRuns.workspaceRunners(scope.workspace, actorOf(c, scope.role)), 200);
	});

	v1.openapi(allowRunner, async (c) => {
		const { ws, runner } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const actor = actorOf(c, scope.role);
		await deps.remoteRuns.allow(scope.workspace, runner, c.req.valid("json").containerId, actor, "settings");
		return c.json(await deps.remoteRuns.workspaceRunners(scope.workspace, actor), 200);
	});

	v1.openapi(disallowRunner, async (c) => {
		const { ws, runner } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const actor = actorOf(c, scope.role);
		await deps.remoteRuns.disallow(scope.workspace, runner, actor);
		return c.json(await deps.remoteRuns.workspaceRunners(scope.workspace, actor), 200);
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

	// ── The permission prompt ("Asking first"): answered by the computer's owner or whoever allowed it ──

	v1.openapi(pending, async (c) => {
		const { org, auth } = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ runs: await deps.remoteRuns.pendingFor(org.id, auth.user.id) }, 200);
	});

	v1.openapi(decide, async (c) => {
		const { org, run } = c.req.valid("param");
		const scope = await requireOrgMember(c, org);
		// Only runs of this org's workspaces: another org's id reads as not found.
		if (!(await deps.remoteRuns.inOrg(scope.org.id, run))) throw new RequestError(404, "run_not_found", "There is no remote run waiting for your answer with that id.");
		return c.json(await deps.remoteRuns.decide(run, c.req.valid("json").choice, { userId: scope.auth.user.id, via: "web" }), 200);
	});

	v1.openapi(grants, async (c) => {
		const { org, auth } = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ grants: await deps.remoteRuns.grants(org.id, auth.user.id) }, 200);
	});

	v1.openapi(revokeGrant, async (c) => {
		const { org: ref, grant } = c.req.valid("param");
		const { org, auth } = await requireOrgMember(c, ref);
		await deps.remoteRuns.revokeGrant(org.id, grant, auth.user.id);
		return c.json({ grants: await deps.remoteRuns.grants(org.id, auth.user.id) }, 200);
	});
}

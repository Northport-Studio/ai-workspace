import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { TestBaselineView, TestConfig, TestConfigBody } from "@yard/shared/contract";
import { and, eq, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { repo, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["tests"];
/** `id`: the repository's id or its slug. */
const RepoParam = z.object({ ws: z.string(), id: z.string() });

const configGet = createRoute({ method: "get", path: "/workspaces/{ws}/repos/{id}/tests/config", tags, summary: "How Yard runs a repository's tests in this workspace (404 when it has no test config)", request: { params: RepoParam }, responses: { 200: jsonRes(TestConfig), ...errorResponses } });
const configPut = createRoute({ method: "put", path: "/workspaces/{ws}/repos/{id}/tests/config", tags, summary: "Set the test commands, their output formats and an optional setup for a repository", request: { params: RepoParam, body: jsonBody(TestConfigBody) }, responses: { 200: jsonRes(TestConfig), ...errorResponses } });
const baselineGet = createRoute({ method: "get", path: "/workspaces/{ws}/repos/{id}/tests/baseline", tags, summary: "The latest test baseline of the workspace's branch, stale when the branch moved past it", request: { params: RepoParam }, responses: { 200: jsonRes(TestBaselineView), ...errorResponses } });
const baselinePost = createRoute({ method: "post", path: "/workspaces/{ws}/repos/{id}/tests/baseline", tags, summary: "Take a test baseline at the branch's head (again, when the last one failed); answers while it runs", request: { params: RepoParam }, responses: { 200: jsonRes(TestBaselineView), ...errorResponses } });

/** Test config and baselines of a workspace's repositories (`lib/test-baselines.ts`). */
export function registerTestRoutes(v1: App, deps: AppDeps): void {
	const { db, testBaselines } = deps;

	const mounted = async (workspaceId: string, ref: string) => {
		const [found] = await db
			.select({ repo })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), or(eq(repo.id, ref), eq(repo.slug, ref))));
		if (!found) throw new RequestError(404, "repo_not_found", `No repository ${ref} is in this workspace.`);
		return found.repo;
	};

	v1.openapi(configGet, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const r = await mounted(scope.workspace.id, id);
		const row = await testBaselines.config(scope.workspace.id, r.id);
		if (!row) throw new RequestError(404, "no_test_config", `Yard has no test config for ${r.slug}, so it has no baseline.`);
		return c.json(testBaselines.configDto(row, r.slug), 200);
	});

	v1.openapi(configPut, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const r = await mounted(scope.workspace.id, id);
		const row = await testBaselines.setConfig(scope.workspace.id, r.id, c.req.valid("json"), scope.auth.user.id);
		return c.json(testBaselines.configDto(row, r.slug), 200);
	});

	v1.openapi(baselineGet, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const r = await mounted(scope.workspace.id, id);
		return c.json(await testBaselines.latest(scope.workspace.id, r), 200);
	});

	v1.openapi(baselinePost, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const r = await mounted(scope.workspace.id, id);
		const { head } = await testBaselines.mount(scope.workspace.id, r);
		if (!head) throw new RequestError(409, "repo_not_ready", `The workspace's copy of ${r.slug} has not been fetched yet.`);
		if (!(await testBaselines.config(scope.workspace.id, r.id))) throw new RequestError(409, "no_test_config", `Yard has no test config for ${r.slug}, so it cannot take a baseline. Set one up first.`);
		testBaselines.runnerOf(scope.workspace);
		// Taking one runs the whole suite: the answer says it started, and `tests.baseline` events say when it is done.
		const taking = testBaselines.ensure(scope.workspace, r, head, { retry: true });
		taking.catch((err) => console.error(JSON.stringify({ tag: "test_baseline_failed", workspaceId: scope.workspace.id, repo: r.slug, error: String(err instanceof Error ? err.message : err) })));
		await Promise.race([taking.catch(() => {}), Bun.sleep(1_000)]);
		return c.json(await testBaselines.latest(scope.workspace.id, r), 200);
	});
}

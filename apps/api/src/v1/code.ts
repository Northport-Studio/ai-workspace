/**
 * The Code app (plan A18, A19): a project's worktrees in every repository at once, one combined commit over them, and
 * inline suggestions on a worktree's files. Which checkouts a project has comes from its rows; what is in them, and
 * every change to them, from the runner (`code.*`). The API keeps none of it.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { isValidContainerSlug, mainWorktreeSlug, RequestError } from "@yard/shared";
import { AGENT_CATALOG, CodeCommitBody, CodeCommitResult, CodeSuggestion, CodeSuggestionBody, CodeSuggestions, CodeWorktrees, FsQuery, type CodeSuggestionAuthor } from "@yard/shared/contract";
import { and, eq, inArray } from "drizzle-orm";
import type { App } from "../app.ts";
import { agentAccount, container, containerRepo, repo, run } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace, type Need } from "../lib/workspace-scope.ts";

const tags = ["code"];
const WsParam = z.object({ ws: z.string() });
const SuggestionParam = z.object({ ws: z.string(), id: z.string().regex(/^sug_[0-9a-z]{8,40}$/) });
const ContainerQuery = z.object({ container: z.string().min(1).max(100) });
const SuggestionQuery = FsQuery.extend({ path: z.string().min(1).max(1000).optional() });

const worktreesRoute = createRoute({ method: "get", path: "/workspaces/{ws}/code/worktrees", tags, summary: "A project's worktrees in every repository: branch, uncommitted files, distance from the base", request: { params: WsParam, query: ContainerQuery }, responses: { 200: jsonRes(CodeWorktrees), ...errorResponses } });
const commitRoute = createRoute({ method: "post", path: "/workspaces/{ws}/code/commit", tags, summary: "Commit every worktree of a project with changes, as the caller: all of them or none (409 commit_failed)", request: { params: WsParam, body: jsonBody(CodeCommitBody) }, responses: { 200: jsonRes(CodeCommitResult), ...errorResponses } });
const listRoute = createRoute({ method: "get", path: "/workspaces/{ws}/code/suggestions", tags, summary: "Inline suggestions on a worktree's files: open ones first, then those decided in the last day", request: { params: WsParam, query: SuggestionQuery }, responses: { 200: jsonRes(CodeSuggestions), ...errorResponses } });
const addRoute = createRoute({ method: "post", path: "/workspaces/{ws}/code/suggestions", tags, summary: "Suggest replacing some lines of a worktree's file (from an agent's run when `runId` names one)", request: { params: WsParam, query: FsQuery, body: jsonBody(CodeSuggestionBody) }, responses: { 200: jsonRes(CodeSuggestion), ...errorResponses } });
const acceptRoute = createRoute({ method: "post", path: "/workspaces/{ws}/code/suggestions/{id}/accept", tags, summary: "Accept a suggestion: its lines are rewritten (409 suggestion_stale when the file moved on)", request: { params: SuggestionParam, query: FsQuery }, responses: { 200: jsonRes(CodeSuggestion), ...errorResponses } });
const rejectRoute = createRoute({ method: "post", path: "/workspaces/{ws}/code/suggestions/{id}/reject", tags, summary: "Reject a suggestion: the file is left as it is", request: { params: SuggestionParam, query: FsQuery }, responses: { 200: jsonRes(CodeSuggestion), ...errorResponses } });

/** The runner's refusals the Code app shows as they are. */
function translate(err: unknown): never {
	const code = (err as { code?: string }).code;
	const text = err instanceof Error ? err.message : "";
	if (code === "unknown_method") throw new RequestError(409, "runner_outdated", "This project's computer is too old for the Code app: update it (yard update on its machine).");
	if (code === "commit_failed" || code === "suggestion_stale" || code === "suggestion_decided" || code === "invalid_suggestion") throw new RequestError(409, code, text || "Refused.");
	if (code === "not_found") throw new RequestError(404, "suggestion_not_found", "No such suggestion.");
	if (code === "invalid_path" || code === "not_text") throw new RequestError(400, code, text || "Invalid path.");
	throw err;
}

export function registerCodeRoutes(v1: App, deps: AppDeps): void {
	const { links, githubUsers, repos, db } = deps;

	async function opened(c: Parameters<typeof requireWorkspace>[0], ws: string, need: Need) {
		const scope = await requireWorkspace(c, ws, need);
		return { scope, runnerId: requireLive(scope, (id) => links.isOnline(id)) };
	}

	/** A worktree's file: the container and the checkout from the query, checked here and again on the runner. */
	function checkout(query: z.infer<typeof FsQuery>): { container: string; repo: string } {
		if (query.scope !== "worktree" || !query.container || !query.repo) throw new RequestError(400, "invalid_request", "Suggestions are made on a project's worktree: scope=worktree, container and repo.");
		if (!isValidContainerSlug(query.container)) throw new RequestError(400, "invalid_container", "Invalid project.");
		if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(query.repo)) throw new RequestError(400, "invalid_repo", "Invalid repository.");
		return { container: query.container, repo: query.repo };
	}

	/** The project's checkouts it can change (not read-only ones), with the base each is counted against. */
	async function checkouts(workspaceId: string, slug: string) {
		if (!isValidContainerSlug(slug)) throw new RequestError(400, "invalid_container", "Invalid project.");
		const [row] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, workspaceId), eq(container.slug, slug)));
		if (!row) throw new RequestError(404, "container_not_found", "No such project.");
		const rows = await db
			.select({ slug: repo.slug, dir: containerRepo.dir, base: containerRepo.base, mode: containerRepo.mode })
			.from(containerRepo)
			.innerJoin(repo, eq(repo.id, containerRepo.repoId))
			.where(and(eq(containerRepo.containerId, row.id), inArray(containerRepo.mode, ["worktree", "direct"])));
		return rows.map((r) => ({ repo: r.dir || r.slug, base: r.base || null })).sort((a, b) => a.repo.localeCompare(b.repo));
	}

	v1.openapi(worktreesRoute, async (c) => {
		const { container: slug } = c.req.valid("query");
		const { scope, runnerId } = await opened(c, c.req.valid("param").ws, "view");
		const found = await checkouts(scope.workspace.id, slug);
		if (!found.length) return c.json({ container: slug, worktrees: [] }, 200);
		const { worktrees } = await links.call(runnerId, "code.worktrees", { workspaceId: scope.workspace.id, container: slug, repos: found }, { timeoutMs: 60_000 }).catch(translate);
		return c.json({ container: slug, worktrees }, 200);
	});

	v1.openapi(commitRoute, async (c) => {
		const body = c.req.valid("json");
		const { scope, runnerId } = await opened(c, c.req.valid("param").ws, "edit");
		const all = await checkouts(scope.workspace.id, body.container);
		const asked = body.repos ? new Set(body.repos) : null;
		const chosen = asked ? all.filter((w) => asked.has(w.repo)) : all;
		if (asked && chosen.length !== asked.size) throw new RequestError(400, "invalid_repo", "That project has no such worktree.");
		if (!chosen.length) return c.json({ commits: [], skipped: [] }, 200);
		// A repository marked read-only in the workspace is not committed, whatever its worktree holds.
		for (const w of chosen) await repos.refuseReadOnly(scope.workspace.id, { slug: mainWorktreeSlug(w.repo) });
		const author = await githubUsers.author(scope.auth.user);
		const result = await links.call(runnerId, "code.commit", { workspaceId: scope.workspace.id, container: body.container, repos: chosen.map((w) => w.repo), message: body.message, author }, { timeoutMs: 120_000 }).catch(translate);
		return c.json(result, 200);
	});

	v1.openapi(listRoute, async (c) => {
		const { path, ...query } = c.req.valid("query");
		const at = checkout(query);
		const { scope, runnerId } = await opened(c, c.req.valid("param").ws, "view");
		return c.json(await links.call(runnerId, "code.suggestions.list", { workspaceId: scope.workspace.id, ...at, ...(path ? { path } : {}) }).catch(translate), 200);
	});

	/** Who suggests: the agent of the run named (a run of this project), else the caller. */
	async function authorOf(workspaceId: string, user: { name: string }, runId: string | undefined): Promise<CodeSuggestionAuthor> {
		if (!runId) return { kind: "person", name: user.name };
		const [row] = await db
			.select({ provider: agentAccount.provider })
			.from(run)
			.leftJoin(agentAccount, eq(agentAccount.id, run.agentAccountId))
			.where(and(eq(run.id, runId), eq(run.projectId, workspaceId)));
		if (!row) throw new RequestError(404, "run_not_found", "No such run in this project.");
		return { kind: "agent", name: AGENT_CATALOG.find((a) => a.provider === row.provider)?.name ?? "Agent" };
	}

	v1.openapi(addRoute, async (c) => {
		const at = checkout(c.req.valid("query"));
		const body = c.req.valid("json");
		const { scope, runnerId } = await opened(c, c.req.valid("param").ws, "edit");
		await repos.refuseReadOnly(scope.workspace.id, { slug: mainWorktreeSlug(at.repo) });
		const author = await authorOf(scope.workspace.id, scope.auth.user, body.runId);
		return c.json(await links.call(runnerId, "code.suggestions.add", { workspaceId: scope.workspace.id, ...at, suggestion: body, author }).catch(translate), 200);
	});

	for (const [route, decision] of [
		[acceptRoute, "accept"],
		[rejectRoute, "reject"],
	] as const) {
		v1.openapi(route, async (c) => {
			const at = checkout(c.req.valid("query"));
			const { ws, id } = c.req.valid("param");
			const { scope, runnerId } = await opened(c, ws, "edit");
			if (decision === "accept") await repos.refuseReadOnly(scope.workspace.id, { slug: mainWorktreeSlug(at.repo) });
			return c.json(await links.call(runnerId, "code.suggestions.decide", { workspaceId: scope.workspace.id, ...at, id, decision }, { timeoutMs: 60_000 }).catch(translate), 200);
		});
	}
}

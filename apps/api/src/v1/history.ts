/**
 * A project's history on the Files page (plan A12, `~history`): its commits, one commit's changed files and diff, and
 * putting things back (undo one commit's change, or the whole project as it was at a commit), each as a new commit by
 * the caller. The runner's git does the work (`git.log`, `git.diffFiles`, `git.diff`, `git.revert`, `history.restore`).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { HistoryDiff, HistoryDiffQuery, HistoryQuery, HistoryRevertRequest, HistoryRevertResult, ProjectHistory } from "@yard/shared/contract";
import type { GitCommit } from "@yard/shared/protocol";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";
import { runnerCall } from "./objects.ts";

const tags = ["history"];
const projectParam = z.object({ project: z.string() });
const commitParam = z.object({ project: z.string(), commit: z.string().regex(/^[0-9a-f]{7,64}$/) });

const log = createRoute({ method: "get", path: "/projects/{project}/history", tags, summary: "A project's commits, newest first", request: { params: projectParam, query: HistoryQuery }, responses: { 200: jsonRes(ProjectHistory), ...errorResponses } });
const diff = createRoute({ method: "get", path: "/projects/{project}/history/{commit}/diff", tags, summary: "What one commit changed: its files, and one file's diff", request: { params: commitParam, query: HistoryDiffQuery }, responses: { 200: jsonRes(HistoryDiff), ...errorResponses } });
const revert = createRoute({ method: "post", path: "/projects/{project}/history/{commit}/revert", tags, summary: "Undo a commit's change, or put the project back as it was at it, as a new commit", request: { params: commitParam, body: jsonBody(HistoryRevertRequest) }, responses: { 200: jsonRes(HistoryRevertResult), ...errorResponses } });

/** The run a commit's message names (`run_…`), when it names one. */
export const runOfMessage = (message: string): string | null => /\b(run_[A-Za-z0-9]{6,40})\b/.exec(message)?.[1] ?? null;

export const historyCommit = (c: GitCommit) => ({ sha: c.sha, short: c.short, message: c.message, author: c.author, date: c.date, run: runOfMessage(c.message) });

export function registerHistoryRoutes(v1: App, deps: AppDeps): void {
	const { links } = deps;
	const root = (workspaceId: string) => ({ workspaceId, scope: "workspace" as const });

	v1.openapi(log, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const res = await runnerCall(() => links.call(runnerId, "git.log", { root: root(scope.workspace.id), limit: c.req.valid("query").limit }));
		return c.json({ commits: res.commits.map(historyCommit) }, 200);
	});

	v1.openapi(diff, async (c) => {
		const { project, commit } = c.req.valid("param");
		const scope = await requireWorkspace(c, project, "view");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const { files } = await runnerCall(() => links.call(runnerId, "git.diffFiles", { root: root(scope.workspace.id), target: commit }, { timeoutMs: 60_000 }));
		const asked = c.req.valid("query").path;
		const path = asked && files.some((f) => f.path === asked) ? asked : (files[0]?.path ?? null);
		const text = path ? await runnerCall(() => links.call(runnerId, "git.diff", { root: root(scope.workspace.id), target: commit, path, maxLines: 3000 }, { timeoutMs: 60_000 })) : { diff: "", truncated: false };
		return c.json({ sha: commit, files, path, diff: text.diff, truncated: text.truncated }, 200);
	});

	v1.openapi(revert, async (c) => {
		const { project, commit } = c.req.valid("param");
		const scope = await requireWorkspace(c, project, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const author = { name: scope.auth.user.name, email: scope.auth.user.email };
		const { mode } = c.req.valid("json");
		const res =
			mode === "restore"
				? await runnerCall(() => links.call(runnerId, "history.restore", { workspaceId: scope.workspace.id, container: null, sha: commit, author }, { timeoutMs: 60_000 }))
				: await runnerCall(() => links.call(runnerId, "git.revert", { root: root(scope.workspace.id), sha: commit, author }, { timeoutMs: 60_000 }));
		return c.json({ ok: true as const, sha: res.sha }, 200);
	});
}

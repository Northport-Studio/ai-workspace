import { createRoute, z } from "@hono/zod-openapi";
import { isValidContainerSlug, mainWorktreeSlug, RequestError } from "@yard/shared";
import { BlockPath } from "@yard/shared/canvas";
import { CommitBody, GitFileAtRef, DiscardBody, RevertHunkBody, FileContent, FileList, FsQuery, GitAbortResult, GitCommitDto, GitConflicts, GitDiff, GitFileChangeDto, GitPullResult, GitStatusDto, GitUpdateResult, GrepResult, MergePrBody, Ok, OpenPrBody, PullRequest, PullRequestState, RemovePathsBody, TransferBody, TransferResult, WriteFileBody, WriteFileResult } from "@yard/shared/contract";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { container, containerRepo, repo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { findPull, mergePull, openPull, pullMergeability } from "../lib/github/pulls.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { onWorkspaceBranch } from "../lib/containers.ts";
import { pullHead, pullsRepo } from "../lib/repos.ts";
import { requireLive, requireSheetPath, requireWorkspace, type Need, withoutHiddenSheets } from "../lib/workspace-scope.ts";

const tags = ["files and git"];
const WsParam = z.object({ ws: z.string() });
const PathQuery = FsQuery.extend({ path: z.string().min(1).max(1000) });

const files = createRoute({ method: "get", path: "/workspaces/{ws}/fs/files", tags, summary: "Files under a root (tracked and untracked, ignoring .gitignore'd ones)", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(FileList), ...errorResponses } });
const readFile = createRoute({ method: "get", path: "/workspaces/{ws}/fs/file", tags, summary: "Read a text file", request: { params: WsParam, query: PathQuery }, responses: { 200: jsonRes(FileContent), ...errorResponses } });
const writeFile = createRoute({ method: "put", path: "/workspaces/{ws}/fs/file", tags, summary: "Write a text file (merged with changes made since `base`, when given)", request: { params: WsParam, query: PathQuery, body: jsonBody(WriteFileBody) }, responses: { 200: jsonRes(WriteFileResult), ...errorResponses } });
const transfer = createRoute({ method: "post", path: "/workspaces/{ws}/fs/transfer", tags, summary: "Copy or move a file or directory between roots (a task and the workspace)", request: { params: WsParam, body: jsonBody(TransferBody) }, responses: { 200: jsonRes(TransferResult), ...errorResponses } });
const remove = createRoute({ method: "post", path: "/workspaces/{ws}/fs/remove", tags, summary: "Delete files and folders under a root", request: { params: WsParam, query: FsQuery, body: jsonBody(RemovePathsBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const grep = createRoute({ method: "get", path: "/workspaces/{ws}/fs/grep", tags, summary: "Search file contents", request: { params: WsParam, query: FsQuery.extend({ q: z.string().min(1).max(200) }) }, responses: { 200: jsonRes(GrepResult), ...errorResponses } });
const status = createRoute({ method: "get", path: "/workspaces/{ws}/git/status", tags, summary: "Branch, head and uncommitted changes", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitStatusDto), ...errorResponses } });
const commits = createRoute({ method: "get", path: "/workspaces/{ws}/git/commits", tags, summary: "Commits on this branch", request: { params: WsParam, query: FsQuery.extend({ base: z.string().max(200).optional(), ref: z.string().max(200).optional().describe("A branch of the remote to read instead of the checked-out one (`origin/<ref>`): a repository's pushes to its default branch") }) }, responses: { 200: jsonRes(z.object({ commits: z.array(GitCommitDto) })), ...errorResponses } });
const DiffTarget = z.string().regex(/^(uncommitted|(?:base|committed):[A-Za-z0-9._/-]{1,200}|[0-9a-f]{7,64}|(range|between):[0-9a-f]{7,64}\.\.[0-9a-f]{7,64})$/);
const diffFiles = createRoute({ method: "get", path: "/workspaces/{ws}/git/diff-files", tags, summary: "Changed files for a diff target", request: { params: WsParam, query: FsQuery.extend({ target: DiffTarget }) }, responses: { 200: jsonRes(z.object({ files: z.array(GitFileChangeDto) })), ...errorResponses } });
const diff = createRoute({ method: "get", path: "/workspaces/{ws}/git/diff", tags, summary: "Unified diff", request: { params: WsParam, query: FsQuery.extend({ target: DiffTarget, path: z.string().max(1000).optional() }) }, responses: { 200: jsonRes(GitDiff), ...errorResponses } });
const showFile = createRoute({ method: "get", path: "/workspaces/{ws}/git/show", tags, summary: "A file as it is at a branch or commit", request: { params: WsParam, query: FsQuery.extend({ ref: z.string().min(1).max(300), path: z.string().min(1).max(1000) }) }, responses: { 200: jsonRes(GitFileAtRef), ...errorResponses } });
const revertCommit = createRoute({ method: "post", path: "/workspaces/{ws}/git/revert", tags, summary: "Revert a commit with a new commit, as the caller", request: { params: WsParam, query: FsQuery, body: jsonBody(z.object({ sha: z.string().regex(/^[0-9a-f]{7,64}$/) })) }, responses: { 200: jsonRes(z.object({ sha: z.string() })), ...errorResponses } });
const commit = createRoute({ method: "post", path: "/workspaces/{ws}/git/commit", tags, summary: "Commit everything, as the caller", request: { params: WsParam, query: FsQuery, body: jsonBody(CommitBody) }, responses: { 200: jsonRes(z.object({ sha: z.string().nullable() })), ...errorResponses } });
const discard = createRoute({ method: "post", path: "/workspaces/{ws}/git/discard", tags, summary: "Discard uncommitted changes", request: { params: WsParam, query: FsQuery, body: jsonBody(DiscardBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const revertHunk = createRoute({ method: "post", path: "/workspaces/{ws}/git/revert-hunk", tags, summary: "Take one hunk of a diff back out of the working tree, uncommitted (refused when the file no longer has it)", request: { params: WsParam, query: FsQuery, body: jsonBody(RevertHunkBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const push = createRoute({ method: "post", path: "/workspaces/{ws}/git/push", tags, summary: "Push the branch with the caller's GitHub token", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(z.object({ branch: z.string() })), ...errorResponses } });
const fetchRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/fetch", tags, summary: "Fetch origin for a worktree: its counts against the base are current afterwards", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitStatusDto), ...errorResponses } });
const pullRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/pull", tags, summary: "Fetch, then fast-forward the branch to its upstream (a diverged branch is refused, unchanged)", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitPullResult), ...errorResponses } });
const updateRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/update", tags, summary: "Merge the base branch into the worktree's branch, as the caller (aborted on a conflict)", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitUpdateResult), ...errorResponses } });
const mergeStartRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/merge/start", tags, summary: "Merge the base branch into the worktree's branch, as the caller, leaving any conflicts in the files to resolve by hand", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitUpdateResult), ...errorResponses } });
const mergeFinishRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/merge/finish", tags, summary: "Commit the merge left half done once its conflicts are resolved, as the caller", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(z.object({ sha: z.string() })), ...errorResponses } });
const abortRoute = createRoute({ method: "post", path: "/workspaces/{ws}/git/abort", tags, summary: "Abort the merge or rebase left half done in a worktree", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitAbortResult), ...errorResponses } });
const conflictsRoute = createRoute({ method: "get", path: "/workspaces/{ws}/git/conflicts", tags, summary: "What merging the base into the worktree's branch would conflict on (nothing is changed)", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(GitConflicts), ...errorResponses } });
const getPr = createRoute({ method: "get", path: "/workspaces/{ws}/git/pr", tags, summary: "The pull request for this branch, if any", request: { params: WsParam, query: FsQuery }, responses: { 200: jsonRes(PullRequestState), ...errorResponses } });
const openPr = createRoute({ method: "post", path: "/workspaces/{ws}/git/pr", tags, summary: "Open a pull request as the caller", request: { params: WsParam, query: FsQuery, body: jsonBody(OpenPrBody) }, responses: { 200: jsonRes(PullRequest), ...errorResponses } });
const mergePr = createRoute({ method: "post", path: "/workspaces/{ws}/git/pr/merge", tags, summary: "Merge the pull request as the caller", request: { params: WsParam, query: FsQuery, body: jsonBody(MergePrBody) }, responses: { 200: jsonRes(PullRequest), ...errorResponses } });

/** Turns the query into a root the runner understands. Slugs are checked here and again on the runner. */
function rootOf(workspaceId: string, query: z.infer<typeof FsQuery>): RootRef {
	if (query.container !== undefined && !isValidContainerSlug(query.container)) throw new RequestError(400, "invalid_container", "Invalid project.");
	if (query.repo !== undefined && !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(query.repo)) throw new RequestError(400, "invalid_repo", "Invalid repository.");
	if ((query.scope === "container" || query.scope === "worktree") && !query.container) throw new RequestError(400, "invalid_request", "container is required");
	if ((query.scope === "worktree" || query.scope === "repo") && !query.repo) throw new RequestError(400, "invalid_request", "repo is required");
	return { workspaceId, scope: query.scope, container: query.container, repo: query.repo };
}

export function registerFsRoutes(v1: App, deps: AppDeps): void {
	const { links, githubUsers, repos, env } = deps;

	// Every handler: workspace access first, then the runner must be online.
	async function open(c: Parameters<typeof requireWorkspace>[0], ws: string, query: z.infer<typeof FsQuery>, need: Need, readOnlyOk = false) {
		const scope = await requireWorkspace(c, ws, need);
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		// Reference clones are read-only for everyone: changes are made in a container's worktree.
		if (need !== "view" && query.scope === "repo") throw new RequestError(403, "read_only", "Reference clones are read-only. Make changes in a project.");
		// A repository marked read-only in the workspace: not even a worktree made before it was marked is changed.
		if (need !== "view" && !readOnlyOk && query.scope === "worktree" && query.repo) await repos.refuseReadOnly(scope.workspace.id, { slug: query.repo });
		return { scope, runnerId, root: rootOf(scope.workspace.id, query) };
	}

	/** A path of the workspace root inside a tab's folder needs that tab to be this workspace's (`requireSheetPath`). */
	const sheetPath = (scope: Awaited<ReturnType<typeof open>>["scope"], query: { scope: string }, path: string, need: "view" | "edit") =>
		query.scope === "workspace" ? requireSheetPath(deps.db, scope.auth.user.id, scope.workspace.id, path, need, scope.auth.apiKey) : Promise.resolve();
	/** A listing of the workspace root without the folders of tabs this person may not open. */
	const visible = <T>(scope: Awaited<ReturnType<typeof open>>["scope"], query: { scope: string }, items: T[], pathOf: (item: T) => string) =>
		query.scope === "workspace" ? withoutHiddenSheets(deps.db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role }, items, pathOf) : Promise.resolve(items);

	v1.openapi(files, async (c) => {
		const query = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		const listed = await links.call(runnerId, "git.files", { root }, { timeoutMs: 60_000 });
		return c.json({ ...listed, files: await visible(scope, query, listed.files, (path) => path) }, 200);
	});

	v1.openapi(readFile, async (c) => {
		const { path, ...query } = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		await sheetPath(scope, query, path, "view");
		const file = await links.call(runnerId, "fs.read", { root, path });
		return c.json({ path, content: file.encoding === "utf8" ? file.content : "", binary: file.encoding === "base64", size: file.size, truncated: file.truncated }, 200);
	});

	v1.openapi(writeFile, async (c) => {
		const { path, ...query } = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		await sheetPath(scope, query, path, "edit");
		const { content, base } = c.req.valid("json");
		const user = scope.auth.user;
		// Who wrote it is passed along: when someone later saves over it from an older copy, the conflict can name them.
		const written = await links.call(runnerId, "fs.write", { root, path, content, encoding: "utf8", actor: { kind: "person", name: user.name, userId: user.id }, ...(base !== undefined ? { base } : {}) });
		const found = written.conflicts?.[0];
		const conflict = found ? await deps.conflicts.record(found, { notifyUserId: user.id }) : null;
		return c.json({ ok: true as const, merged: (written.merged ?? 0) > 0, conflict }, 200);
	});

	v1.openapi(transfer, async (c) => {
		const body = c.req.valid("json");
		const { path, ...from } = body.from;
		// Whoever may edit the workspace may copy out of a reference clone; taking the file away from it is refused.
		if (from.scope === "repo" && body.move) throw new RequestError(403, "read_only", "Reference clones are read-only: copy the file instead.");
		await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, from, from.scope === "repo" ? "view" : "edit");
		if (body.to.scope === "repo") throw new RequestError(403, "read_only", "Reference clones are read-only. Put files in the workspace or in a project.");
		const dir = body.dir ?? "uploads";
		if (!BlockPath.safeParse(dir).success) throw new RequestError(400, "invalid_path", "Invalid destination.");
		await sheetPath(scope, from, path, body.move ? "edit" : "view");
		await sheetPath(scope, body.to, dir, "edit");
		const project = from.scope === "container" && from.container ? await deps.containers.bySlug(scope.workspace.id, from.container).catch(() => null) : null;
		const actor = { kind: "project" as const, name: project?.title ?? from.container ?? scope.auth.user.name, ...(from.container ? { container: from.container } : {}), ...(project ? { containerId: project.id } : {}), userId: scope.auth.user.id };
		const result = await links.call(runnerId, "fs.transfer", { from: root, fromPath: path, to: rootOf(scope.workspace.id, body.to), toDir: dir, move: body.move, actor }, { timeoutMs: 5 * 60_000 });
		const conflicts = [];
		for (const conflict of result.conflicts ?? []) conflicts.push(await deps.conflicts.record(conflict, { notifyUserId: scope.auth.user.id }));
		return c.json({ path: result.path, files: result.files, ...(result.merged !== undefined ? { merged: result.merged } : {}), ...(conflicts.length ? { conflicts } : {}) }, 200);
	});

	v1.openapi(remove, async (c) => {
		const query = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		const paths = c.req.valid("json").paths.map((p) => p.replace(/^\/+|\/+$/g, ""));
		// What Yard keeps for itself is not deleted from the explorer: its own state, the reference clones, and a
		// project's directory (or a worktree inside one), which have their own way out.
		const kept = new Set([".yard", ".git", ".archived"]);
		if (query.scope === "workspace") {
			kept.add("repos");
			// Every tab's folder at once: tabs are deleted as tabs.
			kept.add("sheets");
			for (const row of await deps.db.select({ slug: container.slug }).from(container).where(eq(container.workspaceId, scope.workspace.id))) kept.add(row.slug);
		}
		const worktrees = new Set<string>();
		if (query.scope === "container" && query.container) {
			const rows = await deps.db.select({ slug: repo.slug }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).innerJoin(container, eq(container.id, containerRepo.containerId)).where(and(eq(container.workspaceId, scope.workspace.id), eq(container.slug, query.container)));
			for (const row of rows) worktrees.add(row.slug);
		}
		for (const path of paths) {
			const parts = path.split("/");
			if (parts.some((part) => part === "" || part === "." || part === "..")) throw new RequestError(400, "invalid_path", `Invalid path: ${path}`);
			if ((kept.has(parts[0]!) && !(parts[0] === "sheets" && parts.length > 1)) || worktrees.has(path)) throw new RequestError(403, "protected_path", `${path} cannot be deleted from here.`);
			await sheetPath(scope, query, path, "edit");
		}
		// A folder takes what is inside it: those are not removed twice.
		const sorted = [...new Set(paths)].sort();
		const outer = sorted.filter((p, i) => !sorted.slice(0, i).some((parent) => p.startsWith(`${parent}/`)));
		for (const path of outer) await links.call(runnerId, "fs.remove", { root, path });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(grep, async (c) => {
		const { q, ...query } = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		const found = await links.call(runnerId, "fs.grep", { root, query: q });
		return c.json({ ...found, matches: await visible(scope, query, found.matches, (match) => match.path) }, 200);
	});

	v1.openapi(status, async (c) => {
		const query = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		// A worktree is counted against the base its project started from.
		const base = query.scope === "worktree" ? await baseOf(scope.workspace.id, query) : null;
		return c.json({ ...(await links.call(runnerId, "git.status", { root, ...(base ? { base } : {}) })), base }, 200);
	});

	v1.openapi(commits, async (c) => {
		const { base, ref, ...query } = c.req.valid("query");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		const name = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
		if (base && !name.test(base)) throw new RequestError(400, "invalid_ref", "Invalid base.");
		if (ref && (!name.test(ref) || ref.includes(".."))) throw new RequestError(400, "invalid_ref", "Invalid ref.");
		// `ref`: the remote's branch, whatever the workspace has checked out (a repository's pushes to its default branch).
		const tip = ref ? `origin/${ref}` : "HEAD";
		return c.json(await links.call(runnerId, "git.log", { root, limit: 100, range: base ? `${base}..${tip}` : ref ? tip : undefined }), 200);
	});

	v1.openapi(diffFiles, async (c) => {
		const { target, ...query } = c.req.valid("query");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		return c.json(await links.call(runnerId, "git.diffFiles", { root, target }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(diff, async (c) => {
		const { target, path, ...query } = c.req.valid("query");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		return c.json(await links.call(runnerId, "git.diff", { root, target, path }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(showFile, async (c) => {
		const { ref, path, ...query } = c.req.valid("query");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "view");
		return c.json(await links.call(runnerId, "git.show", { root, ref, path }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(revertCommit, async (c) => {
		const query = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		const author = await githubUsers.author(scope.auth.user);
		return c.json(await links.call(runnerId, "git.revert", { root, sha: c.req.valid("json").sha, author }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(commit, async (c) => {
		const query = c.req.valid("query");
		const { scope, runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		const author = await githubUsers.author(scope.auth.user);
		return c.json(await links.call(runnerId, "git.commit", { root, message: c.req.valid("json").message, author }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(discard, async (c) => {
		const query = c.req.valid("query");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		await links.call(runnerId, "git.discard", { root, paths: c.req.valid("json").paths });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(revertHunk, async (c) => {
		const query = c.req.valid("query");
		if (query.scope !== "worktree") throw new RequestError(400, "invalid_request", "Changes are reverted in a project's worktree.");
		const { runnerId, root } = await open(c, c.req.valid("param").ws, query, "edit");
		const { path, hunk } = c.req.valid("json");
		try {
			await links.call(runnerId, "git.revertHunk", { root, path, hunk }, { timeoutMs: 60_000 });
		} catch (err) {
			const code = (err as { code?: string }).code;
			// Runners before 0.52 have no such method: they say so, and the person is told what to do.
			if (code === "unknown_method") throw new RequestError(409, "runner_outdated", "This project's computer is too old to revert one change: update it (yard update on its machine), or discard the whole file.");
			if (code === "hunk_stale") throw new RequestError(409, "hunk_stale", err instanceof Error ? err.message : "The diff has moved on.");
			if (code === "invalid_hunk" || code === "invalid_path") throw new RequestError(400, code, err instanceof Error ? err.message : "Invalid change.");
			throw err;
		}
		return c.json({ ok: true as const }, 200);
	});

	/** What a project's worktree is merged with and counted against (`origin/main`); null when the project has no such checkout. */
	async function baseOf(workspaceId: string, query: z.infer<typeof FsQuery>): Promise<string | null> {
		if (!query.container || !query.repo) return null;
		const [row] = await deps.db
			.select({ base: containerRepo.base })
			.from(containerRepo)
			.innerJoin(repo, eq(repo.id, containerRepo.repoId))
			.innerJoin(container, eq(container.id, containerRepo.containerId))
			.where(and(eq(container.workspaceId, workspaceId), eq(container.slug, query.container), eq(repo.slug, mainWorktreeSlug(query.repo)), eq(containerRepo.dir, mainWorktreeSlug(query.repo) === query.repo ? "" : query.repo)));
		return row?.base ?? null;
	}

	/** Whether the checkout is a project's direct one on the workspace branch (not a `ctr/<slug>` branch made in it). */
	async function directOnWorkspace(workspaceId: string, query: z.infer<typeof FsQuery>): Promise<boolean> {
		if (!query.container || !query.repo) return false;
		const [row] = await deps.db
			.select({ mode: containerRepo.mode, directBranch: containerRepo.directBranch })
			.from(containerRepo)
			.innerJoin(repo, eq(repo.id, containerRepo.repoId))
			.innerJoin(container, eq(container.id, containerRepo.containerId))
			.where(and(eq(container.workspaceId, workspaceId), eq(container.slug, query.container), eq(repo.slug, mainWorktreeSlug(query.repo)), eq(containerRepo.dir, mainWorktreeSlug(query.repo) === query.repo ? "" : query.repo)));
		return !!row && onWorkspaceBranch(row);
	}

	/** Where a worktree's pull request goes: the branch it was made from (the workspace's main branch then), else GitHub's default. */
	async function intoOf(workspaceId: string, query: z.infer<typeof FsQuery>, repoRow: { defaultBranch: string }): Promise<string> {
		return (await baseOf(workspaceId, query))?.replace(/^origin\//, "") || repoRow.defaultBranch;
	}

	/** A worktree, the repo it belongs to, and the caller's GitHub identity: what push and PR actions need. */
	async function worktree(c: Parameters<typeof requireWorkspace>[0], ws: string, query: z.infer<typeof FsQuery>, need: Need, readOnlyOk = false) {
		if (query.scope !== "worktree") throw new RequestError(400, "invalid_request", "This action applies to a project worktree.");
		const opened = await open(c, ws, query, need, readOnlyOk);
		const repoRow = await repos.mounted(opened.scope.workspace.id, mainWorktreeSlug(query.repo!));
		return { ...opened, repoRow };
	}


	v1.openapi(push, async (c) => {
		const { scope, runnerId, root, repoRow } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		// The workspace branch checked out directly goes up only by Push to main, which follows Ask before.
		if (await directOnWorkspace(scope.workspace.id, c.req.valid("query"))) throw new RequestError(409, "use_push_to_main", "This checkout is the workspace branch itself: push it with Push to main in the project's Changes tab.");
		const actor = await githubUsers.actor(scope.auth.user);
		const pushed = await links.call(runnerId, "git.push", { root, auth: { token: actor.token }, url: repoRow.cloneUrl }, { timeoutMs: 10 * 60_000 });
		// The project's chats say who pushed.
		await deps.containers.afterWorktreePush(scope.workspace.id, root.container!, repoRow.id, scope.auth.user.name).catch(() => {});
		return c.json(pushed, 200);
	});

	/**
	 * A token to read the remote with: the caller's own GitHub connection, else the installation's. None at all is
	 * not an error here: a public repository (and a test remote) is fetched without one.
	 */
	const readAuth = async (userId: string, orgId: string, fullName: string, url: string) => {
		const token = (await githubUsers.token(userId).catch(() => null)) ?? (await repos.readToken(orgId, userId, fullName).catch(() => null));
		// The fetch goes to the URL Yard stores, never to `origin`, which the box can point anywhere (`fetchArgs`).
		return token ? { auth: { token, url } } : {};
	};

	/** The worktree with its base, for the actions that move it. */
	async function movable(c: Parameters<typeof requireWorkspace>[0], ws: string, query: z.infer<typeof FsQuery>, need: Need, readOnlyOk = false) {
		const opened = await worktree(c, ws, query, need, readOnlyOk);
		const base = await baseOf(opened.scope.workspace.id, query);
		if (!base) throw new RequestError(404, "worktree_not_found", "This project has no such worktree.");
		return { ...opened, base, auth: await readAuth(opened.scope.auth.user.id, opened.scope.workspace.orgId, opened.repoRow.fullName, opened.repoRow.cloneUrl) };
	}

	v1.openapi(fetchRoute, async (c) => {
		// Fetching only refreshes `origin/*`: allowed for a read-only repository too.
		const { runnerId, root, base, auth } = await movable(c, c.req.valid("param").ws, c.req.valid("query"), "edit", true);
		await links.call(runnerId, "git.fetch", { root, ...auth }, { timeoutMs: 10 * 60_000 });
		return c.json({ ...(await links.call(runnerId, "git.status", { root, base })), base }, 200);
	});

	v1.openapi(pullRoute, async (c) => {
		const { runnerId, root, auth } = await movable(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		return c.json(await links.call(runnerId, "git.pull", { root, ...auth }, { timeoutMs: 10 * 60_000 }), 200);
	});

	v1.openapi(updateRoute, async (c) => {
		const { scope, runnerId, root, base, auth } = await movable(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		const author = await githubUsers.author(scope.auth.user);
		return c.json({ ...(await links.call(runnerId, "git.updateFromBase", { root, base, author, ...auth }, { timeoutMs: 15 * 60_000 })), base }, 200);
	});

	/** A computer older than manual resolving would abort the merge (or not know the method): said, never pretended. */
	const outdated = () => new RequestError(409, "runner_outdated", "This project's computer is too old to resolve conflicts by hand: update it (yard update on its machine).");

	v1.openapi(mergeStartRoute, async (c) => {
		const { scope, runnerId, root, base, auth } = await movable(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		const author = await githubUsers.author(scope.auth.user);
		const result = await links.call(runnerId, "git.updateFromBase", { root, base, author, keep: true, ...auth }, { timeoutMs: 15 * 60_000 });
		if (result.result === "conflict" && (await links.call(runnerId, "git.status", { root })).operation !== "merge") throw outdated();
		return c.json({ ...result, base }, 200);
	});

	v1.openapi(mergeFinishRoute, async (c) => {
		const { scope, runnerId, root } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		const author = await githubUsers.author(scope.auth.user);
		try {
			return c.json(await links.call(runnerId, "git.finishMerge", { root, author }, { timeoutMs: 60_000 }), 200);
		} catch (err) {
			if ((err as { code?: string }).code === "unknown_method") throw outdated();
			throw err;
		}
	});

	v1.openapi(abortRoute, async (c) => {
		const { runnerId, root } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		return c.json(await links.call(runnerId, "git.abort", { root }, { timeoutMs: 60_000 }), 200);
	});

	v1.openapi(conflictsRoute, async (c) => {
		const { runnerId, root, base } = await movable(c, c.req.valid("param").ws, c.req.valid("query"), "view");
		return c.json({ ...(await links.call(runnerId, "git.conflictPreview", { root, base }, { timeoutMs: 60_000 })), base }, 200);
	});

	v1.openapi(getPr, async (c) => {
		const { scope, runnerId, root, repoRow } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "view");
		const st = await links.call(runnerId, "git.status", { root });
		const token = await githubUsers.token(scope.auth.user.id).catch(() => null);
		// Without a GitHub connection the PR cannot be looked up; the branch state is still useful.
		// Pushed means the branch has its own counterpart on the remote, not merely some upstream.
		const pushed = !!st.branch && st.upstream === `origin/${st.branch}`;
		if (!token || !st.branch) return c.json({ pr: null, pushed, mergeable: null }, 200);
		const found = await findPull(env, token, pullsRepo(repoRow), pullHead(repoRow, st.branch)).catch(() => null);
		const asked = found?.state === "open" ? await pullMergeability(env, token, pullsRepo(repoRow), found.number, 0).catch(() => ({ mergeable: "unknown" as const, baseSha: null })) : null;
		const mergeable = asked?.mergeable ?? null;
		if (found && asked) await deps.containers.recordPr(scope.workspace.id, root.container!, repoRow.id, { ...found, ...asked }).catch(() => {});
		return c.json({ pr: found, pushed, mergeable }, 200);
	});

	v1.openapi(openPr, async (c) => {
		const { scope, runnerId, root, repoRow } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		const actor = await githubUsers.actor(scope.auth.user);
		const st = await links.call(runnerId, "git.status", { root });
		if (!st.branch) throw new RequestError(409, "detached_head", "This worktree is not on a branch.");
		const body = c.req.valid("json");
		const pr = await openPull(env, actor.token, { fullName: pullsRepo(repoRow), branch: pullHead(repoRow, st.branch), base: await intoOf(scope.workspace.id, c.req.valid("query"), repoRow), title: body.title, body: body.body });
		await deps.containers.recordPr(scope.workspace.id, root.container!, repoRow.id, pr, { name: scope.auth.user.name, onGitHub: false });
		return c.json(pr, 200);
	});

	v1.openapi(mergePr, async (c) => {
		const { scope, runnerId, root, repoRow } = await worktree(c, c.req.valid("param").ws, c.req.valid("query"), "edit");
		const actor = await githubUsers.actor(scope.auth.user);
		const st = await links.call(runnerId, "git.status", { root });
		const found = st.branch ? await findPull(env, actor.token, pullsRepo(repoRow), pullHead(repoRow, st.branch)) : null;
		if (!found || found.state !== "open") throw new RequestError(404, "pr_not_found", "There is no open pull request for this branch.");
		// Asked before, so a conflict is said in Yard's words with the way out, not as GitHub's refusal.
		const { mergeable, baseSha } = await pullMergeability(env, actor.token, pullsRepo(repoRow), found.number);
		if (mergeable !== "mergeable") {
			await deps.containers.recordPr(scope.workspace.id, root.container!, repoRow.id, { ...found, mergeable, baseSha }).catch(() => {});
			if (mergeable === "conflicting") throw new RequestError(409, "pr_conflicts", `${repoRow.slug} #${found.number} conflicts with ${await intoOf(scope.workspace.id, c.req.valid("query"), repoRow)}. Nothing was merged. Resolve the conflicts and push, then merge.`);
			throw new RequestError(409, "pr_checking", `GitHub is still checking whether ${repoRow.slug} #${found.number} can be merged. Try again in a moment.`);
		}
		await mergePull(env, actor.token, pullsRepo(repoRow), found.number, c.req.valid("json").method);
		await deps.containers.recordPr(scope.workspace.id, root.container!, repoRow.id, { ...found, state: "merged" }, { name: scope.auth.user.name, onGitHub: false });
		return c.json({ ...found, state: "merged" as const }, 200);
	});
}

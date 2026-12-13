/** The git calls the bar under a finished project's spec makes on one of its worktrees. */
import { api, unwrap } from "#lib/api.ts";

/** One worktree of a project: the workspace, the project's slug and the repository's slug. */
export interface Worktree {
	workspaceId: string;
	container: string;
	repo: string;
}

const params = (tree: Worktree) => ({ path: { ws: tree.workspaceId }, query: { scope: "worktree" as const, container: tree.container, repo: tree.repo } });

/** The files merging the worktree's base would conflict on. */
export async function conflictingFiles(tree: Worktree): Promise<string[]> {
	return (await unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params: params(tree) }))).files;
}

/** Fetches the worktree's base from GitHub. */
export const fetchBase = (tree: Worktree) => unwrap(api.POST("/v1/workspaces/{ws}/git/fetch", { params: params(tree) }));

/** Merges the worktree's base in and leaves its conflicts in the files, to resolve by hand in the Changes tab. */
export const startMerge = (tree: Worktree) => unwrap(api.POST("/v1/workspaces/{ws}/git/merge/start", { params: params(tree) }));

/** Aborts the merge or rebase half done in the worktree; fails with `nothing_to_abort` when there is none. */
export const abortOperation = (tree: Worktree) => unwrap(api.POST("/v1/workspaces/{ws}/git/abort", { params: params(tree) }));

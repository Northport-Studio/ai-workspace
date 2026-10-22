/** The workspace's repositories and their files, for the pickers that link monitors to code. */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";

type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];

/** A file of one of the workspace's repositories; `id` is `<repoId>:<path>`. */
export interface RepoFile {
	id: string;
	repoId: string;
	/** The repository's full name: `acme/web`. */
	repo: string;
	path: string;
}

/** The repositories connected to the workspace. */
export async function workspaceRepos(ws: string): Promise<WorkspaceRepo[]> {
	return (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))).repos;
}

/** Every file of every repository of the workspace. A repository whose files cannot be read gives none. */
export async function allRepoFiles(ws: string): Promise<RepoFile[]> {
	const repos = await workspaceRepos(ws);
	const lists = await Promise.all(
		repos.map(async (item) => {
			try {
				const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "repo", repo: item.repo.slug } } }));
				return list.files.map((path: string) => ({ id: `${item.repo.id}:${path}`, repoId: item.repo.id, repo: item.repo.fullName, path }));
			} catch {
				return [];
			}
		}),
	);
	return lists.flat();
}

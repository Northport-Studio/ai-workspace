/**
 * The Files routes (A6, A12): a project's folder, its trash, its history. One function per route over the typed
 * client, so the systems take a `FilesClient` and the tests hand them a fake.
 */
import type { FolderListing, HistoryDiff, ProjectCommit, ProjectHistory, TrashEntry, TrashList, TrashRestoreResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { Project } from "@yard/shared/contract";

export interface FilesClient {
	projects(org: string): Promise<Project[]>;
	folder(project: string, path: string): Promise<FolderListing>;
	trash(project: string): Promise<TrashList>;
	putInTrash(project: string, paths: string[]): Promise<{ trashed: TrashEntry[]; failed: { id: string; code: string; message: string }[] }>;
	restore(project: string, ids: string[]): Promise<TrashRestoreResult>;
	purge(project: string, ids: string[]): Promise<{ removed: string[] }>;
	history(project: string, limit?: number): Promise<ProjectHistory>;
	diff(project: string, commit: string, path?: string): Promise<HistoryDiff>;
	revert(project: string, commit: string, mode: "revert" | "restore"): Promise<{ ok: true; sha: string | null }>;
}

export type { ProjectCommit };

const at = (project: string) => ({ path: { project } });

export const filesApi: FilesClient = {
	projects: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org } } }))).projects,
	// Read with its hidden entries: the toggle filters in the browser, at once.
	folder: (project, path) => unwrap(api.GET("/v1/projects/{project}/files", { params: { ...at(project), query: { path, hidden: "1" } } })),
	trash: (project) => unwrap(api.GET("/v1/projects/{project}/files/trash", { params: at(project) })),
	putInTrash: (project, paths) => unwrap(api.POST("/v1/projects/{project}/files/trash", { params: at(project), body: { paths } })),
	restore: (project, ids) => unwrap(api.POST("/v1/projects/{project}/files/restore", { params: at(project), body: { ids } })),
	purge: (project, ids) => unwrap(api.POST("/v1/projects/{project}/files/trash/purge", { params: at(project), body: { ids } })),
	history: (project, limit = 60) => unwrap(api.GET("/v1/projects/{project}/history", { params: { ...at(project), query: { limit } } })),
	diff: (project, commit, path) => unwrap(api.GET("/v1/projects/{project}/history/{commit}/diff", { params: { path: { project, commit }, query: path ? { path } : {} } })),
	revert: (project, commit, mode) => unwrap(api.POST("/v1/projects/{project}/history/{commit}/revert", { params: { path: { project, commit } }, body: { mode } })),
};

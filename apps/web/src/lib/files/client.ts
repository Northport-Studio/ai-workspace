/**
 * The Files routes: a project's folder, its trash, its history (A6, A12); New folder, rename and move (A8); the
 * inspector's copies, versions and thumbnails (A7, A9, A34). One function per route over the typed client, so the
 * systems take a `FilesClient` and the tests hand them a fake.
 */
import type { FileAttachResult, FileCopies, FileMoveResult, FileObject, FileVersionContent, FileVersions, FolderListing, HistoryDiff, ItemFolders, ProjectCommit, ProjectHistory, TrashEntry, TrashList, TrashRestoreResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { Project } from "@yard/shared/contract";

export interface FilesClient {
	projects(org: string): Promise<Project[]>;
	folder(project: string, path: string): Promise<FolderListing>;
	/** The folders the project's items keep their files in. */
	itemFolders(project: string): Promise<ItemFolders>;
	trash(project: string): Promise<TrashList>;
	putInTrash(project: string, paths: string[]): Promise<{ trashed: TrashEntry[]; failed: { id: string; code: string; message: string }[] }>;
	restore(project: string, ids: string[]): Promise<TrashRestoreResult>;
	purge(project: string, ids: string[]): Promise<{ removed: string[] }>;
	history(project: string, limit?: number): Promise<ProjectHistory>;
	diff(project: string, commit: string, path?: string): Promise<HistoryDiff>;
	revert(project: string, commit: string, mode: "revert" | "restore"): Promise<{ ok: true; sha: string | null }>;
	mkdir(project: string, path: string): Promise<{ path: string }>;
	move(project: string, moves: { from: string; to: string }[]): Promise<FileMoveResult>;
	copies(project: string, path: string): Promise<FileCopies>;
	/** Keep on this machine (or let it go): the copies after, with the Keeps. */
	keep(project: string, body: { machineId: string; path: string; keep: boolean }): Promise<FileCopies>;
	/** Shows a file in the machine's file manager (the desktop app's machine only). */
	reveal(project: string, body: { machineId: string; path: string }): Promise<{ shown: true }>;
	versions(project: string, path: string, limit?: number): Promise<FileVersions>;
	version(project: string, path: string, version: string): Promise<FileVersionContent>;
	restoreVersion(project: string, path: string, version: string): Promise<{ ok: true; file: string }>;
	thumb(project: string, path: string, size?: 256 | 1024): Promise<{ content: string; mime: "image/jpeg" }>;
	/** The object a file (or a bundle) is, made the first time: what its comments hang on (F50). */
	object(project: string, path: string): Promise<FileObject>;
	/** Attaches files to an item of the project; the links made, for Undo (A11). */
	attach(project: string, item: string, paths: string[]): Promise<FileAttachResult>;
	detach(project: string, links: string[]): Promise<{ removed: number }>;
	/** The project's items, for "Attach to item". */
	items(project: string, q: string): Promise<{ id: string; key: string; title: string }[]>;
}

export type { ProjectCommit };

const at = (project: string) => ({ path: { project } });

export const filesApi: FilesClient = {
	projects: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org } } }))).projects,
	// Read with its hidden entries: the toggle filters in the browser, at once. And with what each folder holds, so no row asks for itself.
	folder: (project, path) => unwrap(api.GET("/v1/projects/{project}/files", { params: { ...at(project), query: { path, hidden: "1", inside: "1" } } })),
	itemFolders: (project) => unwrap(api.GET("/v1/projects/{project}/files/items", { params: at(project) })),
	trash: (project) => unwrap(api.GET("/v1/projects/{project}/files/trash", { params: at(project) })),
	putInTrash: (project, paths) => unwrap(api.POST("/v1/projects/{project}/files/trash", { params: at(project), body: { paths } })),
	restore: (project, ids) => unwrap(api.POST("/v1/projects/{project}/files/restore", { params: at(project), body: { ids } })),
	purge: (project, ids) => unwrap(api.POST("/v1/projects/{project}/files/trash/purge", { params: at(project), body: { ids } })),
	history: (project, limit = 60) => unwrap(api.GET("/v1/projects/{project}/history", { params: { ...at(project), query: { limit } } })),
	diff: (project, commit, path) => unwrap(api.GET("/v1/projects/{project}/history/{commit}/diff", { params: { path: { project, commit }, query: path ? { path } : {} } })),
	revert: (project, commit, mode) => unwrap(api.POST("/v1/projects/{project}/history/{commit}/revert", { params: { path: { project, commit } }, body: { mode } })),
	mkdir: (project, path) => unwrap(api.POST("/v1/projects/{project}/files/folder", { params: at(project), body: { path } })),
	move: (project, moves) => unwrap(api.POST("/v1/projects/{project}/files/move", { params: at(project), body: { moves } })),
	copies: (project, path) => unwrap(api.GET("/v1/projects/{project}/files/copies", { params: { ...at(project), query: { path } } })),
	keep: (project, body) => unwrap(api.PUT("/v1/projects/{project}/files/keep", { params: at(project), body })),
	reveal: (project, body) => unwrap(api.POST("/v1/projects/{project}/files/reveal", { params: at(project), body })),
	versions: (project, path, limit = 20) => unwrap(api.GET("/v1/projects/{project}/files/versions", { params: { ...at(project), query: { path, limit } } })),
	version: (project, path, version) => unwrap(api.GET("/v1/projects/{project}/files/versions/content", { params: { ...at(project), query: { path, version } } })),
	restoreVersion: (project, path, version) => unwrap(api.POST("/v1/projects/{project}/files/versions/restore", { params: at(project), body: { path, version } })),
	thumb: (project, path, size = 256) => unwrap(api.GET("/v1/projects/{project}/files/thumb", { params: { ...at(project), query: { path, size: String(size) as "256" | "1024" } } })),
	object: (project, path) => unwrap(api.POST("/v1/projects/{project}/files/object", { params: at(project), body: { path } })),
	attach: (project, item, paths) => unwrap(api.POST("/v1/projects/{project}/files/attach", { params: at(project), body: { item, paths } })),
	detach: (project, links) => unwrap(api.POST("/v1/projects/{project}/files/detach", { params: at(project), body: { links } })),
	items: async (project, q) => (await unwrap(api.GET("/v1/projects/{project}/items", { params: { ...at(project), query: { q: q || undefined, limit: 30 } } }))).items,
};

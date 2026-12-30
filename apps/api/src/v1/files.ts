/**
 * The Files page (plan A6, A12): one folder of a project's home, and the project's trash. The runner owns the files
 * (`fs.list`, `trash.*` in `protocol/trash.ts`): every path goes through its jail. A trashed bundle's object row is
 * kept in step here, as `objects.ts` does for its own trash and restore.
 */
import { createRoute, z } from "@hono/zod-openapi";
import {
	FolderListing,
	FolderQuery,
	TrashEntry,
	TrashIdsRequest,
	TrashList,
	TrashPurgeResult,
	TrashPutRequest,
	TrashPutResult,
	TrashRestoreResult,
} from "@yard/shared/contract";
import { type FsEntry, TRASH_FEATURE, type TrashedEntry } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { object } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";
import { liveRunnerWith, runnerCall } from "./objects.ts";

const tags = ["files"];
const projectParam = z.object({ project: z.string() });

/** How long the trash keeps what is put in it. */
export const TRASH_KEPT_DAYS = 30;

const list = createRoute({ method: "get", path: "/projects/{project}/files", tags, summary: "One folder of a project's files (hidden entries with `hidden=1`)", request: { params: projectParam, query: FolderQuery }, responses: { 200: jsonRes(FolderListing), ...errorResponses } });
const trashList = createRoute({ method: "get", path: "/projects/{project}/files/trash", tags, summary: "What is in a project's trash, newest first", request: { params: projectParam }, responses: { 200: jsonRes(TrashList), ...errorResponses } });
const trashPut = createRoute({ method: "post", path: "/projects/{project}/files/trash", tags, summary: "Put files and folders in the project's trash", request: { params: projectParam, body: jsonBody(TrashPutRequest) }, responses: { 200: jsonRes(TrashPutResult), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/projects/{project}/files/restore", tags, summary: "Take entries out of the trash, back where they came from", request: { params: projectParam, body: jsonBody(TrashIdsRequest) }, responses: { 200: jsonRes(TrashRestoreResult), ...errorResponses } });
const purge = createRoute({ method: "post", path: "/projects/{project}/files/trash/purge", tags, summary: "Delete trash entries for good", request: { params: projectParam, body: jsonBody(TrashIdsRequest) }, responses: { 200: jsonRes(TrashPurgeResult), ...errorResponses } });

/** A dotfile or dot-folder: what the hidden toggle keeps out of the list. */
export const hiddenEntry = (e: Pick<FsEntry, "name">): boolean => e.name.startsWith(".");

export function trashEntryDto(e: TrashedEntry): z.infer<typeof TrashEntry> {
	return {
		id: e.id,
		name: e.name,
		from: e.from,
		dir: e.dir,
		size: e.size,
		trashedAt: new Date(e.trashedAt).toISOString(),
		by: e.by,
		keptUntil: new Date(e.trashedAt + TRASH_KEPT_DAYS * 86_400_000).toISOString(),
		bundle: e.bundle,
	};
}

export function registerFileRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const { path, hidden } = c.req.valid("query");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const res = await runnerCall(() => links.call(runnerId, "fs.list", { root: { workspaceId: scope.workspace.id, scope: "workspace" }, path, recursive: false, includeHidden: true }, { timeoutMs: 30_000 }));
		const showHidden = hidden === "1";
		const entries = showHidden ? res.entries : res.entries.filter((e) => !hiddenEntry(e));
		return c.json({ path, entries, truncated: res.truncated, hidden: showHidden, hiddenCount: res.entries.length - entries.length }, 200);
	});

	v1.openapi(trashList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = liveRunnerWith(links, scope, TRASH_FEATURE);
		const res = await runnerCall(() => links.call(runnerId, "trash.list", { workspaceId: scope.workspace.id }));
		return c.json({ entries: res.entries.map(trashEntryDto), truncated: res.truncated, keptDays: TRASH_KEPT_DAYS }, 200);
	});

	v1.openapi(trashPut, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, TRASH_FEATURE);
		const res = await runnerCall(() => links.call(runnerId, "trash.put", { workspaceId: scope.workspace.id, paths: c.req.valid("json").paths, by: scope.auth.user.name }));
		return c.json({ trashed: res.trashed.map(trashEntryDto), failed: res.failed }, 200);
	});

	v1.openapi(restore, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, TRASH_FEATURE);
		const res = await runnerCall(() => links.call(runnerId, "trash.restore", { workspaceId: scope.workspace.id, ids: c.req.valid("json").ids }));
		// A bundle put back: its object is live again, at its new path.
		for (const r of res.restored.filter((r) => r.path.startsWith(".yard/"))) {
			await db
				.update(object)
				.set({ path: r.path, deletedAt: null, updatedAt: new Date() })
				.where(and(eq(object.projectId, scope.workspace.id), eq(object.path, `.yard/trash/${r.id}`)));
		}
		return c.json(res, 200);
	});

	v1.openapi(purge, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = liveRunnerWith(links, scope, TRASH_FEATURE);
		return c.json(await runnerCall(() => links.call(runnerId, "trash.purge", { workspaceId: scope.workspace.id, ids: c.req.valid("json").ids })), 200);
	});
}

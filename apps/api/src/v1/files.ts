/**
 * The Files page (plan A6, A12): one folder of a project's home, and the project's trash. The runner owns the files
 * (`fs.list`, `trash.*` in `protocol/trash.ts`): every path goes through its jail. A trashed bundle's object row is
 * kept in step here, as `objects.ts` does for its own trash and restore.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { BUNDLE_KINDS, kindOfBundleName, META_DIR } from "@yard/shared/objects";
import {
	FileAttachRequest,
	FileAttachResult,
	FileCopies,
	type FileCopy,
	FileDetachRequest,
	FileKeepRequest,
	FileRevealRequest,
	FileRevealResult,
	FileMoveRequest,
	FileMoveResult,
	FileObject,
	FileObjectRequest,
	FilePathQuery,
	FileThumb,
	FileThumbQuery,
	type FileVersion,
	FileVersionContent,
	FileVersionQuery,
	FileVersionRestore,
	FileVersionRestored,
	FileVersions,
	FileVersionsQuery,
	FolderCreate,
	FolderCreated,
	FolderListing,
	FolderQuery,
	ItemFolders,
	TrashEntry,
	TrashIdsRequest,
	TrashList,
	TrashPurgeResult,
	TrashPutRequest,
	TrashPutResult,
	TrashRestoreResult,
} from "@yard/shared/contract";
import { FILE_VERSIONS_FEATURE, FILES_REVEAL_FEATURE, type FsEntry, PHOTOS_FEATURE, TRASH_FEATURE, type TrashedEntry } from "@yard/shared/protocol";
import { isOrgAdmin, RequestError } from "@yard/shared";
import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { item, machine, machineOrg, machinePin, machineProject, object, objectLink, syncPeerState } from "../db/schema/index.ts";
import { historyCommit } from "./history.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";
import { liveRunnerWith, runnerCall } from "./objects.ts";
import { modeOf, storagePolicy } from "./machines.ts";
import { ensureObject, objectOfKey } from "../lib/objects.ts";
import { insideOf, itemFoldersOf } from "../lib/item-folders.ts";

const tags = ["files"];
const projectParam = z.object({ project: z.string() });

/** How long the trash keeps what is put in it. */
export const TRASH_KEPT_DAYS = 30;

const list = createRoute({ method: "get", path: "/projects/{project}/files", tags, summary: "One folder of a project's files (hidden entries with `hidden=1`)", request: { params: projectParam, query: FolderQuery }, responses: { 200: jsonRes(FolderListing), ...errorResponses } });
const itemFolders = createRoute({ method: "get", path: "/projects/{project}/files/items", tags, summary: "The folders a project's items keep their files in, with each item's key and title", request: { params: projectParam }, responses: { 200: jsonRes(ItemFolders), ...errorResponses } });
const trashList = createRoute({ method: "get", path: "/projects/{project}/files/trash", tags, summary: "What is in a project's trash, newest first", request: { params: projectParam }, responses: { 200: jsonRes(TrashList), ...errorResponses } });
const trashPut = createRoute({ method: "post", path: "/projects/{project}/files/trash", tags, summary: "Put files and folders in the project's trash", request: { params: projectParam, body: jsonBody(TrashPutRequest) }, responses: { 200: jsonRes(TrashPutResult), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/projects/{project}/files/restore", tags, summary: "Take entries out of the trash, back where they came from", request: { params: projectParam, body: jsonBody(TrashIdsRequest) }, responses: { 200: jsonRes(TrashRestoreResult), ...errorResponses } });
const purge = createRoute({ method: "post", path: "/projects/{project}/files/trash/purge", tags, summary: "Delete trash entries for good", request: { params: projectParam, body: jsonBody(TrashIdsRequest) }, responses: { 200: jsonRes(TrashPurgeResult), ...errorResponses } });

const mkdir = createRoute({ method: "post", path: "/projects/{project}/files/folder", tags, summary: "Make a folder (refused when the name is taken)", request: { params: projectParam, body: jsonBody(FolderCreate) }, responses: { 200: jsonRes(FolderCreated), ...errorResponses } });
const move = createRoute({ method: "post", path: "/projects/{project}/files/move", tags, summary: "Rename or move files and folders; a name already taken is refused, never replaced", request: { params: projectParam, body: jsonBody(FileMoveRequest) }, responses: { 200: jsonRes(FileMoveResult), ...errorResponses } });
const copies = createRoute({ method: "get", path: "/projects/{project}/files/copies", tags, summary: "Which machines have a copy of a file, and how", request: { params: projectParam, query: FilePathQuery }, responses: { 200: jsonRes(FileCopies), ...errorResponses } });
const keepRoute = createRoute({ method: "put", path: "/projects/{project}/files/keep", tags, summary: "Keep a file or folder downloaded on one machine (Keep on this Mac), or let it go back to the machine's mode", request: { params: projectParam, body: jsonBody(FileKeepRequest) }, responses: { 200: jsonRes(FileCopies), ...errorResponses } });
const revealRoute = createRoute({ method: "post", path: "/projects/{project}/files/reveal", tags, summary: "Show a file in the file manager of the caller's computer (desktop app only)", request: { params: projectParam, body: jsonBody(FileRevealRequest) }, responses: { 200: jsonRes(FileRevealResult), ...errorResponses } });
const versions = createRoute({ method: "get", path: "/projects/{project}/files/versions", tags, summary: "A file's versions: the commits that changed it, and a doc's snapshots in .meta/history/", request: { params: projectParam, query: FileVersionsQuery }, responses: { 200: jsonRes(FileVersions), ...errorResponses } });
const version = createRoute({ method: "get", path: "/projects/{project}/files/versions/content", tags, summary: "The text of one version of a file", request: { params: projectParam, query: FileVersionQuery }, responses: { 200: jsonRes(FileVersionContent), ...errorResponses } });
const restoreVersion = createRoute({ method: "post", path: "/projects/{project}/files/versions/restore", tags, summary: "Put a file back as it was at one of its versions", request: { params: projectParam, body: jsonBody(FileVersionRestore) }, responses: { 200: jsonRes(FileVersionRestored), ...errorResponses } });
const fileObject = createRoute({ method: "post", path: "/projects/{project}/files/object", tags, summary: "The object a file or folder is (made if new), for its comments and links", request: { params: projectParam, body: jsonBody(FileObjectRequest) }, responses: { 200: jsonRes(FileObject), ...errorResponses } });
const fileAttach = createRoute({ method: "post", path: "/projects/{project}/files/attach", tags, summary: "Attach files of the project to one of its items", request: { params: projectParam, body: jsonBody(FileAttachRequest) }, responses: { 200: jsonRes(FileAttachResult), ...errorResponses } });
const fileDetach = createRoute({ method: "post", path: "/projects/{project}/files/detach", tags, summary: "Take back files attached to an item (Undo of attach)", request: { params: projectParam, body: jsonBody(FileDetachRequest) }, responses: { 200: jsonRes(z.object({ removed: z.number().int() })), ...errorResponses } });
const thumb = createRoute({ method: "get", path: "/projects/{project}/files/thumb", tags, summary: "An image's thumbnail (JPEG, base64), cached in the project's runtime folder", request: { params: projectParam, query: FileThumbQuery }, responses: { 200: jsonRes(FileThumb), ...errorResponses } });

/** The bundle a path is, or is inside of (`.yard/docs/plan.ydoc/index.md` → `.yard/docs/plan.ydoc`), with its kind. */
export function bundleOfPath(path: string): { path: string; kind: keyof typeof BUNDLE_KINDS } | null {
	const parts = path.split("/");
	for (let i = parts.length; i > 0; i--) {
		const kind = kindOfBundleName(parts[i - 1]!);
		if (kind) return { path: parts.slice(0, i).join("/"), kind };
	}
	return null;
}

/** The file a path's versions are of: a bundle's main file for the bundle itself, else the path. */
export function versionedFile(path: string): string {
	const bundle = bundleOfPath(path);
	return bundle && bundle.path === path ? `${path}/${BUNDLE_KINDS[bundle.kind].main}` : path;
}

/** Where a bundle keeps its snapshots (`.meta/history/`), for the bundle and its main file; null for anything else. */
export function snapshotsDir(path: string): string | null {
	const bundle = bundleOfPath(path);
	if (!bundle) return null;
	if (path !== bundle.path && path !== `${bundle.path}/${BUNDLE_KINDS[bundle.kind].main}`) return null;
	return `${bundle.path}/${META_DIR}/history`;
}

const isSha = (v: string) => /^[0-9a-f]{7,64}$/.test(v);

/** Why a move cannot be done before it is tried: the same place, or a folder into itself. */
export function moveRefusal(from: string, to: string): { code: string; message: string } | null {
	if (from === to) return { code: "same", message: "It is already there." };
	if (to.startsWith(`${from}/`)) return { code: "into_itself", message: "A folder can not go inside itself." };
	const kind = kindOfBundleName(from.split("/").pop() ?? "");
	if (kind && kindOfBundleName(to.split("/").pop() ?? "") !== kind) return { code: "suffix", message: `It keeps its ${BUNDLE_KINDS[kind].suffix} ending and a name of letters, digits, dots, dashes and underscores.` };
	return null;
}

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
	const { db, links, broker } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const { path, hidden, inside } = c.req.valid("query");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const ls = (at: string) => links.call(runnerId, "fs.list", { root: { workspaceId: scope.workspace.id, scope: "workspace" }, path: at, recursive: false, includeHidden: true }, { timeoutMs: 30_000 });
		const res = await runnerCall(() => ls(path));
		const showHidden = hidden === "1";
		const entries = showHidden ? res.entries : res.entries.filter((e) => !hiddenEntry(e));
		return c.json({ path, entries: inside === "1" ? await insideOf(entries, ls) : entries, truncated: res.truncated, hidden: showHidden, hiddenCount: res.entries.length - entries.length }, 200);
	});

	v1.openapi(itemFolders, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const ls = (path: string) => links.call(runnerId, "fs.list", { root: { workspaceId: scope.workspace.id, scope: "workspace" }, path, recursive: false, includeHidden: true }, { timeoutMs: 30_000 });
		return c.json({ folders: await runnerCall(() => itemFoldersOf(db, scope.workspace, ls)) }, 200);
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

	const home = (workspaceId: string) => ({ workspaceId, scope: "workspace" as const });

	v1.openapi(mkdir, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const { path } = c.req.valid("json");
		const root = home(scope.workspace.id);
		const there = await runnerCall(() => links.call(runnerId, "fs.stat", { root, path }));
		if (there.exists) throw new RequestError(409, "exists", "Something here already has that name.");
		await runnerCall(() => links.call(runnerId, "fs.mkdir", { root, path }));
		return c.json({ path }, 200);
	});

	v1.openapi(move, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const root = home(scope.workspace.id);
		const moved: { from: string; to: string }[] = [];
		const failed: { from: string; to: string; code: string; message: string }[] = [];
		const taken = new Set<string>();
		for (const { from, to } of c.req.valid("json").moves) {
			const refused = moveRefusal(from, to);
			if (refused) {
				failed.push({ from, to, ...refused });
				continue;
			}
			// Never replaced: a name taken on disk, or by an earlier move of the same call.
			const [src, dst] = await Promise.all([runnerCall(() => links.call(runnerId, "fs.stat", { root, path: from })), runnerCall(() => links.call(runnerId, "fs.stat", { root, path: to }))]);
			if (!src.exists) failed.push({ from, to, code: "missing", message: "It is not there any more." });
			else if (dst.exists || taken.has(to)) failed.push({ from, to, code: "exists", message: `Something in ${to.includes("/") ? to.slice(0, to.lastIndexOf("/")) : "the project"} is already called ${to.split("/").pop()}.` });
			else {
				try {
					await runnerCall(() => links.call(runnerId, "fs.move", { root, from, to }));
				} catch (err) {
					failed.push({ from, to, code: (err as { code?: string }).code ?? "move_failed", message: err instanceof Error ? err.message : "It could not be moved." });
					continue;
				}
				taken.add(to);
				moved.push({ from, to });
				// A bundle moved, or a folder with bundles in it: their objects follow (a path-keyed ref too).
				await db
					.update(object)
					.set({
						path: sql`${to} || substr(${object.path}, ${from.length + 1})`,
						refId: sql`case when ${object.refId} = ${object.path} then ${to} || substr(${object.path}, ${from.length + 1}) else ${object.refId} end`,
						updatedAt: new Date(),
					})
					.where(and(eq(object.projectId, scope.workspace.id), or(eq(object.path, from), like(object.path, `${from.replace(/[\\%_]/g, (m) => `\\${m}`)}/%`))));
			}
		}
		return c.json({ moved, failed }, 200);
	});

	v1.openapi(copies, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		return c.json(await copiesOf(scope.workspace, c.req.valid("query").path), 200);
	});

	/**
	 * A machine the caller may keep files on or reveal files on, for this project: their own personal machine, or (for
	 * Keep) an org machine of the project's org when they are an org admin. Anything else is a 404, as is a machine of
	 * another org: whether it exists is not theirs to learn.
	 */
	async function ownMachine(scope: Awaited<ReturnType<typeof requireWorkspace>>, machineId: string, orgMachines: boolean): Promise<typeof machine.$inferSelect> {
		const [m] = await db.select().from(machine).where(eq(machine.id, machineId));
		const mine = m?.scope === "personal" && m.ownerId === scope.auth.user.id;
		const orgs = m?.scope === "org" && m.orgId === scope.org.id;
		if (!m || (!mine && !orgs)) throw new RequestError(404, "runner_not_found");
		if (!mine && !(orgMachines && isOrgAdmin(scope.orgRole))) throw new RequestError(403, "forbidden", orgMachines ? "Only org admins can keep files on an org machine." : "Only its owner can show files on a machine.");
		if (m.kind === "phone") throw new RequestError(409, "phone_upload_only", "A phone only uploads; it never keeps copies.");
		return m;
	}

	v1.openapi(keepRoute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const body = c.req.valid("json");
		const ws = scope.workspace;
		const m = await ownMachine(scope, body.machineId, true);
		const path = body.path.replace(/\/+$/, "");
		if (body.keep) {
			const count = await db.select({ id: machinePin.id }).from(machinePin).where(and(eq(machinePin.machineId, m.id), eq(machinePin.projectId, ws.id)));
			if (count.length >= 500) throw new RequestError(409, "too_many_pins", "This machine already keeps 500 paths of this project. Keep a folder instead of its files.");
			// The machine joins the project's copies (as on demand until its mode says more), so its pin shows.
			await db.insert(machineProject).values({ machineId: m.id, projectId: ws.id, keep: false }).onConflictDoNothing();
			await db.insert(machinePin).values({ machineId: m.id, projectId: ws.id, path, createdBy: scope.auth.user.id }).onConflictDoNothing();
		} else {
			await db.delete(machinePin).where(and(eq(machinePin.machineId, m.id), eq(machinePin.projectId, ws.id), eq(machinePin.path, path)));
		}
		// The machine fetches what it now keeps, or lets go of what its mode no longer wants. Best effort: an offline
		// machine catches up when it next syncs. Never on the project's home, which holds every file anyway.
		if (m.id !== ws.runnerId && links.isOnline(m.id)) {
			const [mo] = await db.select().from(machineOrg).where(and(eq(machineOrg.machineId, m.id), eq(machineOrg.orgId, ws.orgId)));
			const [mp] = await db.select().from(machineProject).where(and(eq(machineProject.machineId, m.id), eq(machineProject.projectId, ws.id)));
			const pins = await db.select({ path: machinePin.path }).from(machinePin).where(and(eq(machinePin.machineId, m.id), eq(machinePin.projectId, ws.id)));
			const policy = storagePolicy(modeOf(mo), { kept: !!mp?.keep, freeBytes: m.diskFreeBytes, warnGb: scope.org.storageWarnGb, keepDays: scope.org.onDemandKeepDays, openedAt: mp?.openedAt ?? null, pins: pins.map((p) => p.path) });
			const pull = body.keep || policy.mode === "full" || policy.mode === "newest";
			const call = pull ? links.call(m.id, "sync.pull", { workspaceId: ws.id, policy, opened: false }, { timeoutMs: 120_000 }) : links.call(m.id, "sync.evict", { workspaceId: ws.id, policy }, { timeoutMs: 120_000 });
			void Promise.resolve(call).catch((err: unknown) => console.warn(JSON.stringify({ tag: "file_keep_apply_failed", runnerId: m.id, workspaceId: ws.id, error: String(err instanceof Error ? err.message : err) })));
		}
		return c.json(await copiesOf(ws, path), 200);
	});

	v1.openapi(revealRoute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const body = c.req.valid("json");
		const m = await ownMachine(scope, body.machineId, false);
		if (!links.isOnline(m.id)) throw new RequestError(409, "runner_offline", `${m.displayName ?? m.name} is offline, so it can't show the file.`);
		const caps = links.capabilities(m.id);
		if (!caps?.desktop || !(caps.features ?? []).includes(FILES_REVEAL_FEATURE)) throw new RequestError(409, "not_desktop", "Reveal works in the Yard desktop app on the computer that has the file. Update the app to 0.74.0 or later.");
		return c.json(await runnerCall(() => links.call(m.id, "files.reveal", { workspaceId: scope.workspace.id, path: body.path }, { timeoutMs: 15_000 })), 200);
	});

	/** Which machines have a copy of `path`, and every pin of the project. */
	async function copiesOf(ws: Awaited<ReturnType<typeof requireWorkspace>>["workspace"], path: string): Promise<FileCopies> {
		const kept = await db
			.select({ id: machine.id, name: machine.name, keep: machineProject.keep, role: machineOrg.role, state: syncPeerState.state })
			.from(machineProject)
			.innerJoin(machine, eq(machine.id, machineProject.machineId))
			.leftJoin(machineOrg, and(eq(machineOrg.machineId, machineProject.machineId), eq(machineOrg.orgId, ws.orgId)))
			.leftJoin(syncPeerState, and(eq(syncPeerState.machineId, machineProject.machineId), eq(syncPeerState.projectId, ws.id)))
			.where(eq(machineProject.projectId, ws.id));
		const homeRow = ws.runnerId && !kept.some((k) => k.id === ws.runnerId) ? (await db.select({ id: machine.id, name: machine.name }).from(machine).where(eq(machine.id, ws.runnerId)))[0] : undefined;
		const pins = await db.select({ machineId: machinePin.machineId, path: machinePin.path }).from(machinePin).where(eq(machinePin.projectId, ws.id));
		const pinned = (id: string) => pins.some((p) => p.machineId === id && (p.path === path || path.startsWith(`${p.path.replace(/\/+$/, "")}/`) || p.path === ""));
		const rows = [...(homeRow ? [{ ...homeRow, keep: true, role: "primary" as const, state: null }] : []), ...kept];
		const out: FileCopy[] = rows.map((r) => fileCopy({ machineId: r.id, name: r.name, role: r.role ?? "primary", home: r.id === ws.runnerId, keep: r.keep, online: links.isOnline(r.id), state: r.state ?? null, pinned: pinned(r.id) }));
		// The home first, then full copies, then the rest; names break ties.
		out.sort((a, b) => Number(b.home) - Number(a.home) || Number(b.role === "primary") - Number(a.role === "primary") || a.name.localeCompare(b.name));
		return { path, copies: out, pins };
	}

	/** The object a path of the project is: a bundle's own, or the file's (made if new). */
	async function fileObjectOf(projectId: string, path: string): Promise<{ id: string; kind: string }> {
		// A bundle (a doc, a sheet) already is an object of its own kind, kept in step by `objects.ts`.
		const [bundle] = await db
			.select({ id: object.id, kind: object.kind })
			.from(object)
			.where(and(eq(object.projectId, projectId), eq(object.path, path), sql`${object.deletedAt} is null`))
			.limit(1);
		if (bundle) return bundle;
		const id = await objectOfKey(db, projectId, `file:${path}`);
		if (!id) throw new RequestError(400, "not_an_object", "That path can not take comments.");
		const [row] = await db.select({ projectId: object.projectId }).from(object).where(eq(object.id, id));
		// A file object is keyed by its path in the org: one of another project with the same path is not this one.
		if (row?.projectId !== projectId) throw new RequestError(409, "path_taken", "Another project has an object at this path; comments on it are not available here yet.");
		return { id, kind: "file" };
	}

	v1.openapi(fileObject, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const { path } = c.req.valid("json");
		const found = await fileObjectOf(scope.workspace.id, path);
		return c.json({ id: found.id, path, kind: found.kind }, 200);
	});

	v1.openapi(fileAttach, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const ws = scope.workspace;
		const { item: itemId, paths } = c.req.valid("json");
		// An item of this project only: one elsewhere (or nowhere) is not found.
		const [it] = await db.select({ id: item.id, orgId: item.orgId, projectId: item.projectId, title: item.title }).from(item).where(eq(item.id, itemId));
		if (!it || it.projectId !== ws.id || it.orgId !== ws.orgId) throw new RequestError(404, "not_found", "No such item in this project.");
		const from = await ensureObject(db, { kind: "item", refId: it.id, orgId: it.orgId, projectId: it.projectId, title: it.title });
		const made: { id: string; path: string }[] = [];
		for (const path of [...new Set(paths)]) {
			const to = await fileObjectOf(ws.id, path);
			const [row] = await db
				.insert(objectLink)
				.values({ orgId: ws.orgId, fromObjectId: from, toObjectId: to.id, relation: "attached", originObjectId: from, createdBy: scope.auth.user.id })
				.onConflictDoNothing()
				.returning({ id: objectLink.id });
			if (row) made.push({ id: row.id, path });
		}
		if (made.length) broker.publish(`ws:${ws.id}`, "link.changed", { keys: [`item:${it.id}`, ...made.map((m) => `file:${m.path}`)] });
		return c.json({ links: made }, 200);
	});

	v1.openapi(fileDetach, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const ws = scope.workspace;
		const ids = c.req.valid("json").links;
		// Only attachments whose item is this project's: an id of another project's link is left alone.
		const own = await db
			.select({ id: objectLink.id })
			.from(objectLink)
			.innerJoin(object, eq(object.id, objectLink.fromObjectId))
			.where(and(inArray(objectLink.id, ids), eq(objectLink.relation, "attached"), eq(objectLink.orgId, ws.orgId), eq(object.projectId, ws.id)));
		if (own.length) await db.delete(objectLink).where(inArray(objectLink.id, own.map((r) => r.id)));
		if (own.length) broker.publish(`ws:${ws.id}`, "link.changed", { keys: [] });
		return c.json({ removed: own.length }, 200);
	});

	v1.openapi(versions, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = liveRunnerWith(links, scope, FILE_VERSIONS_FEATURE);
		const { path, limit } = c.req.valid("query");
		const root = home(scope.workspace.id);
		const file = versionedFile(path);
		const dir = snapshotsDir(path);
		const [log, snaps] = await Promise.all([
			runnerCall(() => links.call(runnerId, "git.log", { root, limit: limit + 1, path: file })),
			dir ? links.call(runnerId, "fs.list", { root, path: dir, recursive: false, includeHidden: true }).catch(() => ({ entries: [] as FsEntry[], truncated: false })) : Promise.resolve({ entries: [] as FsEntry[], truncated: false }),
		]);
		const fromGit: FileVersion[] = log.commits.map((commit) => {
			const h = historyCommit(commit);
			return { id: h.sha, source: "git", path: file, message: h.message, author: h.author, date: h.date, short: h.short, run: h.run };
		});
		const fromSnaps: FileVersion[] = snaps.entries
			.filter((e) => !e.dir)
			.map((e) => ({ id: e.path, source: "snapshot", path: e.path, message: e.name.replace(/\.[^.]+$/, ""), author: "Yard", date: new Date(e.mtimeMs).toISOString(), short: null, run: null }));
		const all = [...fromGit, ...fromSnaps].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
		return c.json({ path, file, versions: all.slice(0, limit), truncated: all.length > limit || log.commits.length > limit }, 200);
	});

	/** One version's text: a commit's copy of the file, or a snapshot of the path's own bundle. */
	async function versionText(runnerId: string, workspaceId: string, path: string, id: string) {
		const root = home(workspaceId);
		const file = versionedFile(path);
		if (isSha(id)) {
			const shown = await runnerCall(() => links.call(runnerId, "git.show", { root, ref: id, path: file }, { timeoutMs: 60_000 }));
			return { id, file, exists: shown.exists, text: shown.text, size: shown.size, truncated: shown.truncated };
		}
		const dir = snapshotsDir(path);
		if (!dir || !id.startsWith(`${dir}/`) || id.slice(dir.length + 1).split("/").some((part) => part === "" || part === "." || part === "..")) throw new RequestError(404, "version_not_found", "That version is not one of this file's.");
		const read = await runnerCall(() => links.call(runnerId, "fs.read", { root, path: id, maxBytes: 2 * 1024 * 1024 }));
		return { id, file, exists: true, text: read.encoding === "utf8" ? read.content : null, size: read.size, truncated: read.truncated };
	}

	v1.openapi(version, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const { path, version: id } = c.req.valid("query");
		return c.json(await versionText(runnerId, scope.workspace.id, path, id), 200);
	});

	v1.openapi(restoreVersion, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const { path, version: id } = c.req.valid("json");
		const got = await versionText(runnerId, scope.workspace.id, path, id);
		if (!got.exists) throw new RequestError(409, "version_missing", "The file was not there at that version.");
		if (got.text === null || got.truncated) throw new RequestError(409, "version_binary", "Only a text file's version can be put back from here: open it in History to restore the project to it.");
		await runnerCall(() => links.call(runnerId, "fs.write", { root: home(scope.workspace.id), path: got.file, content: got.text!, encoding: "utf8" }));
		return c.json({ ok: true as const, file: got.file }, 200);
	});

	v1.openapi(thumb, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runnerId = liveRunnerWith(links, scope, PHOTOS_FEATURE);
		const { path, size } = c.req.valid("query");
		const made = await runnerCall(() => links.call(runnerId, "photos.thumb", { workspaceId: scope.workspace.id, path, size: Number(size) as 256 | 1024 }, { timeoutMs: 60_000 }));
		return c.json({ content: made.content, mime: made.mime }, 200);
	});
}

/** How one machine has a project's file, in the words of the inspector's Copies. */
export function fileCopy(m: { machineId: string; name: string; role: FileCopy["role"]; home: boolean; keep: boolean; online: boolean; state: string | null; pinned: boolean }): FileCopy {
	const base = { machineId: m.machineId, name: m.name, role: m.role, home: m.home, online: m.online };
	const full = m.home || (m.keep && m.role === "primary");
	if (full) {
		if (!m.online || m.state === "offline") return { ...base, state: "offline", label: "Offline · catches up" };
		if (m.state === "catching_up" || m.state === "uploading") return { ...base, state: "catching_up", label: "Full copy · catching up" };
		return { ...base, state: "full", label: "Full copy" };
	}
	if (m.pinned) return { ...base, state: "pinned", label: "Kept on this machine" };
	return { ...base, state: "on_demand", label: "On demand" };
}

import { textOfUpload, uploadIndexed } from "../lib/search-index.ts";
import { readableConversation } from "../lib/conversations.ts";
import { createRoute, z } from "@hono/zod-openapi";
import { isValidContainerSlug, newId, RequestError, slugify } from "@yard/shared";
import { BlockPath, blockTitle, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import {
	CreateTerminalBody,
	messageUploadDir,
	CreateUploadBody,
	History,
	HistoryResult,
	Ok,
	SaveHistoryBody,
	SnapshotLink,
	LinkPreview,
	LinkPreviewBody,
	WorkspaceUsage,
	OrgUsage,
	ProcessList,
	KillProcessBody,
	Terminal,
	UPLOAD_MAX_BYTES,
	UPLOAD_RELAY_MAX_BYTES,
	UploadResult,
	UploadTicket,
} from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq, ne } from "drizzle-orm";
import * as Y from "yjs";
import type { App } from "../app.ts";
import { workspace, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { canStreamFiles, readRunnerFile, SINGLE_FRAME_FILE_BYTES, tooLargeForLink, writeRunnerFile } from "../lib/file-stream.ts";
import { mimeFor, safeFileName } from "../lib/files.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { limitsDto, recentOomKills, withOomKills } from "../lib/workspaces.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { keys } from "../lib/storage.ts";
import type { TerminalRecord } from "../lib/terminals.ts";
import { requireLive, requireSheetPath, requireWorkspace, sheetAccess, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["workspace content"];
const WsParam = z.object({ ws: z.string() });
const ContainerQuery = z.object({ container: z.string().optional() });

const history = createRoute({ method: "get", path: "/workspaces/{ws}/history", tags, summary: "Canvas history and unsaved changes", request: { params: WsParam, query: ContainerQuery }, responses: { 200: jsonRes(History), ...errorResponses } });
const save = createRoute({ method: "post", path: "/workspaces/{ws}/history/save", tags, summary: "Commit unsaved canvas changes now", request: { params: WsParam, body: jsonBody(SaveHistoryBody) }, responses: { 200: jsonRes(HistoryResult), ...errorResponses } });
const revert = createRoute({ method: "post", path: "/workspaces/{ws}/history/{sha}/revert", tags, summary: "Put the canvas back to how it was at a commit", request: { params: WsParam.extend({ sha: z.string().regex(/^[0-9a-f]{7,64}$/) }), body: jsonBody(z.object({ container: z.string().optional() })) }, responses: { 200: jsonRes(HistoryResult), ...errorResponses } });
const createUpload = createRoute({ method: "post", path: "/workspaces/{ws}/uploads", tags, summary: "Start an upload", request: { params: WsParam, body: jsonBody(CreateUploadBody) }, responses: { 200: jsonRes(UploadTicket), ...errorResponses } });
const completeUpload = createRoute({ method: "post", path: "/workspaces/{ws}/uploads/{id}/complete", tags, summary: "Bring an uploaded file into the workspace", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(UploadResult), ...errorResponses } });
const usage = createRoute({ method: "get", path: "/workspaces/{ws}/usage", tags, summary: "What the workspace's containers use right now, and its disk", request: { params: WsParam }, responses: { 200: jsonRes(WorkspaceUsage), ...errorResponses } });
const orgUsage = createRoute({ method: "get", path: "/orgs/{org}/usage", tags, summary: "What every workspace of the organization uses right now (admins)", request: { params: z.object({ org: z.string() }) }, responses: { 200: jsonRes(OrgUsage), ...errorResponses } });
const processes = createRoute({ method: "get", path: "/workspaces/{ws}/processes", tags, summary: "Processes running in the workspace's container, or in a project's", request: { params: WsParam, query: ContainerQuery }, responses: { 200: jsonRes(ProcessList), ...errorResponses } });
const stopBoxes = createRoute({ method: "post", path: "/workspaces/{ws}/containers/stop-runtime", tags, summary: "Stop every container of the workspace; each starts again when it is next used", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ stopped: z.number().int(), skipped: z.number().int() })), ...errorResponses } });
const killProcess = createRoute({ method: "post", path: "/workspaces/{ws}/processes/kill", tags, summary: "Stop one process in a container", request: { params: WsParam, body: jsonBody(KillProcessBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const linkPreview = createRoute({ method: "post", path: "/workspaces/{ws}/link-preview", tags, summary: "Title, description and image of a web page, read from inside the workspace's box", request: { params: WsParam, body: jsonBody(LinkPreviewBody) }, responses: { 200: jsonRes(LinkPreview), ...errorResponses } });
const SnapshotQuery = z.object({ container: z.string().optional(), sheet: z.string().max(40).optional() });
const snapshot = createRoute({ method: "get", path: "/workspaces/{ws}/snapshot", tags, summary: "Read-only copy of the canvas from storage, for when the runner is offline, or of one of its sheets (`sheet`)", request: { params: WsParam, query: SnapshotQuery }, responses: { 200: jsonRes(SnapshotLink), ...errorResponses } });
const listTerminals = createRoute({ method: "get", path: "/workspaces/{ws}/terminals", tags, summary: "Open terminals", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ terminals: z.array(Terminal) })), ...errorResponses } });
const createTerminal = createRoute({ method: "post", path: "/workspaces/{ws}/terminals", tags, summary: "Open a terminal in the workspace or one of its containers", request: { params: WsParam, body: jsonBody(CreateTerminalBody) }, responses: { 200: jsonRes(Terminal), ...errorResponses } });
const closeTerminal = createRoute({ method: "delete", path: "/workspaces/{ws}/terminals/{id}", tags, summary: "Close a terminal", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

interface PendingUpload {
	workspaceId: string;
	orgId: string;
	userId: string;
	root: RootRef;
	path: string;
	key: string | null;
	/** The bucket the browser was told to upload into: the workspace may move to another before it is finished. */
	bucketId: string | null;
	size: number;
	expiresAt: number;
	/** Sent to the runner's loopback listener (local direct): completing it only indexes what the runner wrote. */
	local?: boolean;
}

function containerOf(value: string | undefined): string | null {
	if (!value) return null;
	if (!isValidContainerSlug(value)) throw new RequestError(400, "invalid_container", "Invalid project.");
	return value;
}

/** Open terminals one workspace, or one container, may have at a time. */
const MAX_TERMINALS = 8;

/** The first terminal is named after its place; the ones opened next to it take the lowest free number. */
function terminalTitle(place: string, open: TerminalRecord[]): string {
	const taken = new Set(open.map((t) => t.title));
	if (!taken.has(place)) return place;
	let n = 2;
	while (taken.has(`${place} ${n}`)) n++;
	return `${place} ${n}`;
}

const rootFor = (workspaceId: string, container: string | null): RootRef => (container ? { workspaceId, scope: "container", container } : { workspaceId, scope: "workspace" });

export function registerWorkspaceContentRoutes(v1: App, deps: AppDeps): void {
	const { db, links, storage, terminals } = deps;
	const uploads = new Map<string, PendingUpload>();
	const sweep = () => {
		const now = Date.now();
		for (const [id, u] of uploads) if (u.expiresAt < now) uploads.delete(id);
	};

	v1.openapi(history, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const container = containerOf(c.req.valid("query").container);
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const [log, status] = await Promise.all([
			links.call(runnerId, "git.log", { root: rootFor(scope.workspace.id, container), limit: 60 }),
			links.call(runnerId, "history.status", { workspaceId: scope.workspace.id, container }),
		]);
		return c.json(
			{
				head: status.head,
				dirty: status.dirty,
				commits: log.commits.map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, date: commit.date, isHead: commit.sha === status.head })),
			},
			200,
		);
	});

	v1.openapi(save, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const result = await links.call(runnerId, "history.save", {
			workspaceId: scope.workspace.id,
			container: containerOf(body.container),
			message: body.message ?? "",
			author: { name: scope.auth.user.name, email: scope.auth.user.email },
		});
		return c.json({ sha: result.sha }, 200);
	});

	v1.openapi(revert, async (c) => {
		const { ws, sha } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const result = await links.call(runnerId, "history.restore", {
			workspaceId: scope.workspace.id,
			container: containerOf(c.req.valid("json").container),
			sha,
			author: { name: scope.auth.user.name, email: scope.auth.user.email },
		});
		return c.json({ sha: result.sha }, 200);
	});

	v1.openapi(createUpload, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		requireLive(scope, (id) => links.isOnline(id));
		if (body.size > UPLOAD_MAX_BYTES) throw new RequestError(413, "too_large", "Files can be at most 200 MB.");
		await deps.limiter.hit(`upload:${scope.auth.user.id}`, { max: 300, windowMs: 10 * 60_000 });
		sweep();
		const container = containerOf(body.container);
		const id = newId("upl");
		const name = safeFileName(body.name);
		// A composer's attachment that goes to the workspace's Uploads is kept where canvas files are.
		const dir = body.purpose === "attachments" && body.place !== "uploads" ? ".yard/attachments" : "uploads";
		let path = `${dir}/${id.slice(4, 12)}-${name}`;
		if (body.conversation) {
			const conv = await readableConversation(deps.db, scope.auth.user.id, body.conversation);
			if (conv.workspaceId !== scope.workspace.id) throw new RequestError(404, "conversation_not_found", "No such conversation.");
			path = `${messageUploadDir(conv.id)}${id.slice(4, 12)}-${name}`;
		}
		const relayUrl = `${deps.env.PUBLIC_API_URL}/v1/workspaces/${scope.workspace.id}/uploads/${id}/content`;
		// Yard for desktop, uploading to a workspace on its own computer: straight to the runner's loopback listener, with a
		// ticket for this one path. The relay is the fallback, so it stays within the relay's limit.
		if (body.local && body.size <= UPLOAD_RELAY_MAX_BYTES) {
			const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
			const [row] = await db.select({ localDirect: runner.localDirect, deviceKey: runner.devicePublicKey }).from(runner).where(eq(runner.id, runnerId));
			if (row?.localDirect && row.deviceKey) {
				const { ticket } = await deps.direct.issue({ runnerId, userId: scope.auth.user.id, workspaceId: scope.workspace.id, container, purpose: "upload", path, size: body.size });
				uploads.set(id, { workspaceId: scope.workspace.id, orgId: scope.org.id, userId: scope.auth.user.id, root: rootFor(scope.workspace.id, container), path, key: null, bucketId: null, size: body.size, expiresAt: Date.now() + 3600_000, local: true });
				return c.json({ id, mode: "local" as const, url: relayUrl, path, ticket, deviceKey: row.deviceKey }, 200);
			}
		}
		const key = keys.upload(scope.org.id, id, name);
		const signed = await storage.sign({ orgId: scope.org.id, workspaceId: scope.workspace.id }, "PUT", key, 3600);
		if (!signed && body.size > UPLOAD_RELAY_MAX_BYTES) {
			throw new RequestError(413, "too_large", "Without a storage bucket, files can be at most 50 MB. Connect a bucket in Settings → Storage for larger files.");
		}
		uploads.set(id, { workspaceId: scope.workspace.id, orgId: scope.org.id, userId: scope.auth.user.id, root: rootFor(scope.workspace.id, container), path, key: signed ? key : null, bucketId: scope.workspace.storageBucketId, size: body.size, expiresAt: Date.now() + 3600_000 });
		return c.json(
			{ id, mode: signed ? ("bucket" as const) : ("relay" as const), url: signed ?? relayUrl, path },
			200,
		);
	});

	// Relay upload: used only when the org has no bucket. The bytes pass through to the runner; nothing is kept here.
	v1.put("/workspaces/:ws/uploads/:id/content", async (c) => {
		const scope = await requireWorkspace(c, c.req.param("ws"), "edit");
		const upload = uploads.get(c.req.param("id"));
		if (!upload || upload.workspaceId !== scope.workspace.id || upload.userId !== scope.auth.user.id || upload.key) throw new RequestError(404, "upload_not_found");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const declared = Number(c.req.header("content-length") ?? 0);
		if (declared > UPLOAD_RELAY_MAX_BYTES) throw new RequestError(413, "too_large", "Files relayed through the API can be at most 50 MB.");
		// Sent on in chunks as it arrives: one link frame carries 16 MB, and a larger one would cut the runner off.
		if (canStreamFiles(links, runnerId)) {
			const body = c.req.raw.body ?? new Response(new Uint8Array()).body!;
			const size = await writeRunnerFile(links, runnerId, upload.root, upload.path, upload.size, body);
			uploads.delete(c.req.param("id"));
			return c.json({ path: upload.path, size });
		}
		const bytes = Buffer.from(await c.req.arrayBuffer());
		if (bytes.length > UPLOAD_RELAY_MAX_BYTES) throw new RequestError(413, "too_large", "Files relayed through the API can be at most 50 MB.");
		if (bytes.length > SINGLE_FRAME_FILE_BYTES) throw tooLargeForLink("upload");
		const written = await links.call(runnerId, "fs.write", { root: upload.root, path: upload.path, content: bytes.toString("base64"), encoding: "base64" }, { timeoutMs: 120_000 });
		uploads.delete(c.req.param("id"));
		if (upload.root.scope === "workspace") await uploadIndexed(deps.db, { workspaceId: upload.workspaceId, path: upload.path, by: scope.auth.user.name, text: textOfUpload(upload.path, bytes) }).catch(() => {});
		return c.json({ path: upload.path, size: written.size });
	});

	v1.openapi(completeUpload, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const upload = uploads.get(id);
		if (!upload || upload.workspaceId !== scope.workspace.id || upload.userId !== scope.auth.user.id || (!upload.key && !upload.local)) throw new RequestError(404, "upload_not_found");
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		if (upload.local) {
			// The bytes went to the runner directly: read back what it wrote (its first megabyte) to index it as the relay does.
			const read = await links.call(runnerId, "fs.read", { root: upload.root, path: upload.path, encoding: "base64", maxBytes: 1024 * 1024 }, { timeoutMs: 60_000 });
			uploads.delete(id);
			if (upload.root.scope === "workspace") await uploadIndexed(deps.db, { workspaceId: upload.workspaceId, path: upload.path, by: scope.auth.user.name, text: read.truncated ? null : textOfUpload(upload.path, Buffer.from(read.content, "base64")) }).catch(() => {});
			return c.json({ path: upload.path, size: read.size }, 200);
		}
		if (!upload.key) throw new RequestError(404, "upload_not_found");
		const url = await storage.signFrom(upload.bucketId, { orgId: upload.orgId, workspaceId: upload.workspaceId }, "GET", upload.key, 900);
		if (!url) throw new RequestError(409, "storage_required", "Storage is not configured.");
		const pulled = await links.call(runnerId, "storage.pull", { root: upload.root, path: upload.path, url }, { timeoutMs: 10 * 60_000 });
		uploads.delete(id);
		if (upload.root.scope === "workspace") await uploadIndexed(deps.db, { workspaceId: upload.workspaceId, path: upload.path, by: scope.auth.user.name }).catch(() => {});
		return c.json({ path: upload.path, size: pulled.size }, 200);
	});

	/** The header that saves a file under its own name: an ASCII name for old browsers, the real one (`filename*`) for the rest. */
	const attachment = (path: string) => {
		const name = safeFileName(path);
		return `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
	};

	// Raw bytes of a workspace file (images on the canvas, attachments). Plain route: the response is not JSON.
	v1.get("/workspaces/:ws/file", async (c) => {
		const scope = await requireWorkspace(c, c.req.param("ws"));
		const path = c.req.query("path");
		if (!path) throw new RequestError(400, "invalid_request", "path is required");
		const container = containerOf(c.req.query("container"));
		const ws = scope.workspace;
		// A tab's files (images on its canvas) need that tab to be this workspace's, from the runner and from storage alike.
		if (!container) await requireSheetPath(db, scope.auth.user.id, ws.id, path, "view", scope.auth.apiKey);
		const type = mimeFor(path);
		// `download=1`: the person asked to save it, so even a picture or a PDF comes as an attachment.
		const shown = c.req.query("download") !== "1" && ((type.startsWith("image/") && type !== "image/svg+xml") || type.startsWith("video/") || type.startsWith("audio/") || type === "application/pdf");
		const headers = {
			"content-type": type,
			"cache-control": "private, max-age=60",
			// Uploaded files are untrusted: never let the browser run them as a document from the API's origin.
			// Images, video, audio and PDF are shown in the page; anything else is a download. Under `sandbox` none of
			// them can run script from this origin.
			"content-disposition": shown ? "inline" : attachment(path),
			"x-content-type-options": "nosniff",
			"content-security-policy": "default-src 'none'; sandbox",
		};

		// While the runner is away, images and files come from the last copy in the organization's bucket, when there
		// is one. Relayed rather than redirected, so the headers above still apply. Without a bucket the only copy is
		// on the runner, and nothing can be shown until it is back.
		// An archived workspace is viewed the same way: from storage, read-only.
		if (ws.status === "archived" || (ws.status === "ready" && ws.runnerId && !links.isOnline(ws.runnerId))) {
			if (!BlockPath.safeParse(path).success) throw new RequestError(400, "invalid_path", "Invalid path.");
			const url = await storage.sign({ orgId: scope.org.id, workspaceId: ws.id }, "GET", keys.workspace(scope.org.id, ws.id, `files/${container ? `${container}/` : ""}${path}`), 120);
			if (!url) throw new RequestError(409, ws.status === "archived" ? "workspace_archived" : "runner_offline", ws.status === "archived" ? "This workspace is archived and the organization has no storage bucket, so its files cannot be shown. Recover it to see them." : "The computer for this workspace is offline and the organization has no storage bucket, so its files are not available until it is back.");
			const stored = await fetch(url).catch(() => null);
			if (!stored?.ok || !stored.body) throw new RequestError(404, "not_found", "This file had not been synced to storage when the computer went offline.");
			return new Response(stored.body, { headers });
		}

		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		// Streamed in chunks: one link frame carries 16 MB, and a larger answer would cut the runner off.
		if (canStreamFiles(links, runnerId)) {
			const file = await readRunnerFile(links, runnerId, rootFor(ws.id, container), path);
			// Bun (1.4) sends a streamed body chunked and drops this header; it stays for servers that keep it.
			return new Response(file.body, { headers: { ...headers, "content-length": String(file.size) } });
		}
		const file = await links.call(runnerId, "fs.read", { root: rootFor(ws.id, container), path, encoding: "base64", maxBytes: SINGLE_FRAME_FILE_BYTES }, { timeoutMs: 60_000 });
		// Never a cut-off file passed off as the whole one.
		if (file.truncated) throw tooLargeForLink("download");
		return new Response(Buffer.from(file.content, "base64"), { headers });
	});

	v1.openapi(usage, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const projects = await deps.containers.list(scope.workspace.id);
		const [measured, kills] = await Promise.all([links.call(runnerId, "workspace.usage", { workspaceId: scope.workspace.id, containers: projects.map((p) => p.slug) }, { timeoutMs: 60_000 }), recentOomKills(db, scope.workspace.id, projects)]);
		return c.json({ ...measured, boxes: withOomKills(measured.boxes, kills), measuredAt: new Date().toISOString(), limits: limitsDto(scope.workspace) }, 200);
	});

	v1.openapi(orgUsage, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const rows = await db.select({ ws: workspace, runnerName: runner.name }).from(workspace).leftJoin(runner, eq(runner.id, workspace.runnerId)).where(and(eq(workspace.orgId, scope.org.id), ne(workspace.status, "archived")));
		// Each workspace is measured on its own runner, all at once; one that is slow or away does not hold the rest up.
		const measured = await Promise.all(
			rows.map(async ({ ws, runnerName }) => {
				const online = !!ws.runnerId && links.isOnline(ws.runnerId);
				const base = { id: ws.id, name: ws.name, slug: ws.slug, runner: ws.runnerId ? { id: ws.runnerId, name: runnerName ?? "", online } : null };
				if (!online || ws.status !== "ready") return { ...base, usage: null, error: online ? null : "The computer is offline." };
				try {
					const projects = await deps.containers.list(ws.id);
					const [got, kills] = await Promise.all([links.call(ws.runnerId!, "workspace.usage", { workspaceId: ws.id, containers: projects.map((p) => p.slug) }, { timeoutMs: 20_000 }), recentOomKills(db, ws.id, projects)]);
					return { ...base, usage: { ...got, boxes: withOomKills(got.boxes, kills), measuredAt: new Date().toISOString(), limits: limitsDto(ws) }, error: null };
				} catch (err) {
					return { ...base, usage: null, error: err instanceof Error ? err.message : String(err) };
				}
			}),
		);
		const boxes = measured.flatMap((m) => m.usage?.boxes ?? []);
		const totals = {
			runnersOnline: new Set(measured.filter((m) => m.runner?.online).map((m) => m.runner!.id)).size,
			containersRunning: boxes.filter((b) => b.running).length,
			cpuPercent: boxes.reduce((sum, b) => sum + (b.cpuPercent ?? 0), 0),
			memBytes: boxes.reduce((sum, b) => sum + (b.memBytes ?? 0), 0),
			diskBytes: measured.reduce((sum, m) => sum + (m.usage?.disk.totalBytes ?? 0), 0),
		};
		const publicHosting = (await deps.hosting.edgeRow()) ? await deps.hosting.usageOf(scope.org.id) : null;
		return c.json({ measuredAt: new Date().toISOString(), totals, workspaces: measured, publicHosting }, 200);
	});

	v1.openapi(processes, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		return c.json(await links.call(runnerId, "box.processes", { workspaceId: scope.workspace.id, container: containerOf(c.req.valid("query").container) ?? undefined }, { timeoutMs: 30_000 }), 200);
	});

	v1.openapi(stopBoxes, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		// Agents working in those containers are stopped first, so their turns end cleanly rather than by losing their box.
		for (const project of await deps.containers.list(scope.workspace.id)) await deps.containers.stop(project).catch(() => {});
		return c.json(await links.call(runnerId, "workspace.stopBoxes", { workspaceId: scope.workspace.id, force: true, by: "user" }, { timeoutMs: 120_000 }), 200);
	});

	v1.openapi(killProcess, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		await links.call(runnerId, "box.kill", { workspaceId: scope.workspace.id, container: containerOf(body.container) ?? undefined, pid: body.pid }, { timeoutMs: 30_000 });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(linkPreview, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		await deps.limiter.hit(`link-preview:${scope.auth.user.id}`, LIMITS.linkPreview);
		return c.json(await links.call(runnerId, "link.preview", { workspaceId: scope.workspace.id, url: c.req.valid("json").url }, { timeoutMs: 30_000 }), 200);
	});

	v1.openapi(snapshot, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const query = c.req.valid("query");
		let path: string;
		if (query.sheet) {
			// A sheet's copy is served to whoever may open its workspace; a sheet that is not there is a 404.
			const access = await sheetAccess(deps.db, scope.auth.user.id, query.sheet, scope.auth.apiKey);
			if (!access || access.workspace.id !== scope.workspace.id) throw new RequestError(404, "sheet_not_found");
			path = `files/sheets/${access.sheet.id}/.yard/snapshot.json`;
		} else {
			const container = containerOf(query.container);
			path = container ? `files/${container}/.yard/snapshot.json` : "files/.yard/snapshot.json";
		}
		const url = await storage.sign({ orgId: scope.org.id, workspaceId: scope.workspace.id }, "GET", keys.workspace(scope.org.id, scope.workspace.id, path), 900);
		return c.json({ url, lastSyncedAt: scope.workspace.lastSyncedAt?.toISOString() ?? null }, 200);
	});

	v1.openapi(listTerminals, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		return c.json({ terminals: terminals.forWorkspace(scope.workspace.id).filter((t) => !t.appInstanceId).map(({ id, container, title, agent }) => ({ id, container, title, ...(agent ? { agent: { chatId: agent.chatId } } : {}) })) }, 200);
	});

	v1.openapi(createTerminal, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		const container = containerOf(body.container);
		// Other editors can watch a terminal but only its opener types in it (ws/terminal.ts). Unless another one is asked
		// for, the caller's own first open terminal of the workspace (or of the container) answers.
		// An agent's terminal is its chat's, not a shell of the panel's.
		const open = terminals.forWorkspace(scope.workspace.id).filter((t) => t.container === container && !t.appInstanceId && !t.agent);
		const own = open.find((t) => t.userId === scope.auth.user.id);
		if (own && !body.new) return c.json({ id: own.id, container: own.container, title: own.title }, 200);
		if (open.length >= MAX_TERMINALS) throw new RequestError(409, "too_many_terminals", "Close a terminal before opening another.");
		// The prompt reads `alex@asset-library`: the person who opened the shell and the workspace, not the POSIX
		// account and the container's id.
		const record: TerminalRecord = { id: newId("trm"), workspaceId: scope.workspace.id, container, runnerId, title: terminalTitle(container ?? "workspace", open), userId: scope.auth.user.id, shared: true, user: slugify(scope.auth.user.name, 32) || "user", host: scope.workspace.slug.slice(0, 63), ...(scope.auth.apiKey ? { apiKeyId: scope.auth.apiKey.id } : {}) };
		terminals.add(record);
		return c.json({ id: record.id, container, title: record.title }, 200);
	});

	v1.openapi(closeTerminal, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const record = terminals.get(id);
		if (!record || record.workspaceId !== scope.workspace.id) throw new RequestError(404, "terminal_not_found");
		// Ended from its chat (`DELETE /v1/chats/{id}/terminal`): closing its tab only detaches.
		if (record.agent) throw new RequestError(409, "agent_terminal", "This is an agent's terminal. End it from its chat.");
		terminals.remove(id);
		deps.terminalClosed.forEach((fn) => fn(record));
		return c.json({ ok: true as const }, 200);
	});
}

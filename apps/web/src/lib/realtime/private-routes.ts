import { mimeFor } from "@yard/shared";
import type { Middleware } from "@yard/shared/client";
import { api } from "#lib/api.ts";
import { directSession, type DirectClient, DirectCallError } from "./direct-session.svelte.ts";

/**
 * Private content mode, the browser's side of the content routes. For a workspace whose content stays on its runner
 * the API answers its content routes (files, diffs, commit messages, conflicts, history) with `409 private_runner`;
 * this middleware answers them from the runner over the workspace's direct session instead, in the API's own shapes,
 * so the modules that read files, diffs and conflicts work unchanged and nothing is sent to the API.
 *
 * Routes that carry only metadata (status, changed files, pull requests, the conflict list) still go to the API.
 */
type Query = Record<string, string | undefined>;
type Root = { workspaceId: string; scope: "workspace" | "container" | "worktree" | "repo"; container?: string; repo?: string };
type Handler = (ctx: { client: DirectClient; ws: string; path: Record<string, string>; query: Query; body: () => Promise<any> }) => Promise<unknown>;

const rootOf = (workspaceId: string, query: { scope?: string; container?: string; repo?: string }): Root => {
	if ((query.scope === "container" || query.scope === "worktree") && !query.container) throw new DirectCallError(400, "invalid_request", "container is required");
	if ((query.scope === "worktree" || query.scope === "repo") && !query.repo) throw new DirectCallError(400, "invalid_request", "repo is required");
	return { workspaceId, scope: (query.scope ?? "workspace") as Root["scope"], ...(query.container ? { container: query.container } : {}), ...(query.repo ? { repo: query.repo } : {}) };
};
const containerRoot = (workspaceId: string, container: string | null | undefined): Root => (container ? { workspaceId, scope: "container", container } : { workspaceId, scope: "workspace" });
const refuseRepoChange = (query: Query) => {
	if (query.scope === "repo") throw new DirectCallError(403, "read_only", "Reference clones are read-only. Make changes in a project.");
};

/** A conflict as the runner reports it, in the shape the API's routes answer with. */
export interface RunnerConflict {
	id: string;
	workspaceId: string;
	container: string | null;
	path: string;
	title?: string | null;
	kind: "text" | "image" | "binary";
	source: "save" | "sync-back" | "transfer" | "canvas";
	blockId: string | null;
	ours: unknown;
	theirs: unknown;
	hasBase: boolean;
	createdAt: string;
}
export const asFileConflict = (c: RunnerConflict) => ({ ...c, title: c.title ?? null, status: "open" as const, resolution: null, resolvedBy: null, resolvedAt: null });

const routes: Record<string, Handler> = {
	"GET /v1/workspaces/{ws}/fs/files": ({ client, ws, query }) => client.call("git.files", { root: rootOf(ws, query) }, 60_000),

	"GET /v1/workspaces/{ws}/fs/file": async ({ client, ws, query }) => {
		const { path, ...rest } = query;
		const file = await client.call<{ content: string; encoding: string; size: number; truncated: boolean }>("fs.read", { root: rootOf(ws, rest), path });
		return { path, content: file.encoding === "utf8" ? file.content : "", binary: file.encoding === "base64", size: file.size, truncated: file.truncated };
	},

	"PUT /v1/workspaces/{ws}/fs/file": async ({ client, ws, query, body }) => {
		refuseRepoChange(query);
		const { path, ...rest } = query;
		const { content, base } = await body();
		const written = await client.call<{ merged?: number; conflicts?: RunnerConflict[] }>("fs.write", { root: rootOf(ws, rest), path, content, encoding: "utf8", ...(base !== undefined ? { base } : {}) });
		const found = written.conflicts?.[0];
		return { ok: true, merged: (written.merged ?? 0) > 0, conflict: found ? asFileConflict(found) : null };
	},

	"POST /v1/workspaces/{ws}/fs/transfer": async ({ client, ws, body }) => {
		const input = await body();
		const { path, ...from } = input.from;
		if (from.scope === "repo" && input.move) throw new DirectCallError(403, "read_only", "Reference clones are read-only: copy the file instead.");
		if (input.to.scope === "repo") throw new DirectCallError(403, "read_only", "Reference clones are read-only. Put files in the workspace or in a project.");
		const actor = from.scope === "container" && from.container ? { kind: "project", name: from.container, container: from.container } : undefined;
		const result = await client.call<{ path: string; files: number; merged?: number; conflicts?: RunnerConflict[] }>(
			"fs.transfer",
			{ from: rootOf(ws, from), fromPath: path, to: rootOf(ws, input.to), toDir: input.dir ?? "uploads", move: input.move, ...(actor ? { actor } : {}) },
			5 * 60_000,
		);
		return { path: result.path, files: result.files, ...(result.merged !== undefined ? { merged: result.merged } : {}), ...(result.conflicts?.length ? { conflicts: result.conflicts.map(asFileConflict) } : {}) };
	},

	"POST /v1/workspaces/{ws}/fs/remove": async ({ client, ws, query, body }) => {
		refuseRepoChange(query);
		const root = rootOf(ws, query);
		const paths: string[] = (await body()).paths.map((p: string) => p.replace(/^\/+|\/+$/g, ""));
		// A folder takes what is inside it: those are not removed twice.
		const sorted = [...new Set(paths)].sort();
		const outer = sorted.filter((p, i) => !sorted.slice(0, i).some((parent) => p.startsWith(`${parent}/`)));
		for (const path of outer) await client.call("fs.remove", { root, path });
		return { ok: true };
	},

	"GET /v1/workspaces/{ws}/fs/grep": ({ client, ws, query }) => {
		const { q, ...rest } = query;
		return client.call("fs.grep", { root: rootOf(ws, rest), query: q });
	},

	"GET /v1/workspaces/{ws}/git/commits": ({ client, ws, query }) => {
		const { base, ...rest } = query;
		if (base && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(base)) throw new DirectCallError(400, "invalid_ref", "Invalid base.");
		return client.call("git.log", { root: rootOf(ws, rest), limit: 100, ...(base ? { range: `${base}..HEAD` } : {}) });
	},

	"GET /v1/workspaces/{ws}/git/diff": ({ client, ws, query }) => {
		const { target, path, ...rest } = query;
		return client.call("git.diff", { root: rootOf(ws, rest), target, ...(path ? { path } : {}) }, 60_000);
	},

	"POST /v1/workspaces/{ws}/git/commit": async ({ client, ws, query, body }) => {
		refuseRepoChange(query);
		return client.call("git.commit", { root: rootOf(ws, query), message: (await body()).message }, 60_000);
	},

	"GET /v1/workspaces/{ws}/history": async ({ client, ws, query }) => {
		const container = query.container || null;
		const [log, status] = await Promise.all([
			client.call<{ commits: { sha: string; short: string; message: string; author: string; date: string }[] }>("git.log", { root: containerRoot(ws, container), limit: 60 }),
			client.call<{ head: string | null; dirty: string[] }>("history.status", { workspaceId: ws, container }),
		]);
		return { head: status.head, dirty: status.dirty, commits: log.commits.map((c) => ({ sha: c.sha, short: c.short, message: c.message, author: c.author, date: c.date, isHead: c.sha === status.head })) };
	},

	"POST /v1/workspaces/{ws}/history/save": async ({ client, ws, body }) => {
		const input = await body();
		return client.call("history.save", { workspaceId: ws, container: input.container || null, message: input.message ?? "" });
	},

	"GET /v1/workspaces/{ws}/conflicts/{id}": async ({ client, ws, path }) => {
		const { conflict, base, ours, theirs, proposal } = await client.call<{ conflict: RunnerConflict; base: string | null; ours: string | null; theirs: string | null; proposal?: string | null }>("conflict.read", { workspaceId: ws, id: path.id }, 60_000);
		const dto = asFileConflict(conflict);
		if (conflict.kind !== "text") return { ...dto, text: null, proposal: null };
		return { ...dto, text: { base, ours: ours ?? "", theirs: theirs ?? "" }, proposal: proposal ?? null };
	},

	"POST /v1/workspaces/{ws}/conflicts/{id}/resolve": async ({ client, ws, path, body }) => {
		const resolution = await body();
		const before = await client.call<{ conflict: RunnerConflict }>("conflict.read", { workspaceId: ws, id: path.id }, 60_000);
		const result = await client.call<{ path: string; keptAs: string | null; sha: string | null }>("conflict.resolve", { workspaceId: ws, id: path.id, resolution }, 120_000);
		const how = "content" in resolution ? "merged" : resolution.pick;
		return { conflict: { ...asFileConflict(before.conflict), status: "resolved", resolution: how, resolvedAt: new Date().toISOString() }, keptAs: result.keptAs, sha: result.sha };
	},

	"GET /v1/workspaces/{ws}/processes": ({ client, ws, query }) => client.call("box.processes", { workspaceId: ws, ...(query.container ? { container: query.container } : {}) }, 30_000),

	"POST /v1/workspaces/{ws}/link-preview": async ({ client, ws, body }) => client.call("link.preview", { workspaceId: ws, url: (await body()).url }, 30_000),
};

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** Whether this request is one the direct session answers (for a private workspace this tab has open). */
export function privateRoute(method: string, schemaPath: string, ws: string | undefined): boolean {
	return !!ws && !!routes[`${method} ${schemaPath}`] && !!directSession(ws);
}

export const privateRoutes: Middleware = {
	async onRequest({ request, schemaPath, params }) {
		const ws = params.path?.ws as string | undefined;
		const handler = routes[`${request.method} ${schemaPath}`];
		const client = ws ? directSession(ws) : null;
		if (!handler || !client || !ws) return undefined;
		const query: Query = {};
		for (const [key, value] of Object.entries(params.query ?? {})) if (value !== undefined && value !== null) query[key] = String(value);
		try {
			const result = await handler({ client, ws, path: (params.path ?? {}) as Record<string, string>, query, body: () => request.clone().json() });
			return json(200, result ?? { ok: true });
		} catch (err) {
			if (err instanceof DirectCallError) return json(err.status, { error: err.message, code: err.code });
			return json(500, { error: err instanceof Error ? err.message : String(err), code: "error" });
		}
	},
};

/** Bytes of a file of a private workspace, as a `blob:` URL. Images and attachments are loaded this way, not by URL. */
export async function privateFileBlob(client: DirectClient, path: string, container: string | null): Promise<Blob> {
	const file = await client.call<{ content: string }>("fs.read", { root: containerRoot(client.workspaceId, container), path, encoding: "base64", maxBytes: 25 * 1024 * 1024 }, 60_000);
	return new Blob([base64Bytes(file.content)], { type: mimeOf(path) });
}

/** One version of a conflicting file of a private workspace. */
export async function privateConflictBlob(client: DirectClient, id: string, side: "base" | "ours" | "theirs", path: string): Promise<Blob> {
	const blob = await client.call<{ content: string }>("conflict.blob", { workspaceId: client.workspaceId, id, side }, 60_000);
	return new Blob([base64Bytes(blob.content)], { type: mimeOf(path) });
}

function base64Bytes(base64: string): Uint8Array<ArrayBuffer> {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

/** SVG is never handed to the page as an image type: opened as a `blob:` URL it could run script in this origin. */
const mimeOf = (path: string) => {
	const type = mimeFor(path);
	return type === "image/svg+xml" || type.includes("html") || type.includes("javascript") ? "application/octet-stream" : type;
};

api.use(privateRoutes);

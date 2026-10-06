import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AskAgentResult, ConflictList, FileConflictDetail, ResolveConflictBody, ResolveConflictResult } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { toFileConflict } from "../lib/conflicts.ts";
import { mimeFor, safeFileName } from "../lib/files.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";
import { refusePrivateContent } from "../lib/private-content.ts";

const tags = ["conflicts"];
const WsParam = z.object({ ws: z.string() });
const IdParam = WsParam.extend({ id: z.string() });

const list = createRoute({
	method: "get",
	path: "/workspaces/{ws}/conflicts",
	tags,
	summary: "Files two writers changed in ways that could not be merged (open ones by default)",
	request: { params: WsParam, query: z.object({ status: z.enum(["open", "resolved", "all"]).optional() }) },
	responses: { 200: jsonRes(ConflictList), ...errorResponses },
});
const get = createRoute({ method: "get", path: "/workspaces/{ws}/conflicts/{id}", tags, summary: "One conflict, with its versions when they are text", request: { params: IdParam }, responses: { 200: jsonRes(FileConflictDetail), ...errorResponses } });
const resolve = createRoute({
	method: "post",
	path: "/workspaces/{ws}/conflicts/{id}/resolve",
	tags,
	summary: "Settle a conflict: keep one version, keep both, or write the merged text. Recorded in the history.",
	request: { params: IdParam, body: jsonBody(ResolveConflictBody) },
	responses: { 200: jsonRes(ResolveConflictResult), ...errorResponses },
});
const askAgent = createRoute({
	method: "post",
	path: "/workspaces/{ws}/conflicts/{id}/ask-agent",
	tags,
	summary: "Ask your agent, in your workspace chat, to propose a merged version for you to review",
	request: { params: IdParam },
	responses: { 200: jsonRes(AskAgentResult), ...errorResponses },
});

/** Where a conflict's versions are, as the workspace agent sees them (its working directory is the workspace home). */
const keptAt = (id: string) => `.yard/conflicts/${id}`;

export function registerConflictRoutes(v1: App, deps: AppDeps): void {
	const { conflicts, links, chats, agents, limiter } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ conflicts: await conflicts.list(scope.workspace.id, c.req.valid("query").status ?? "open") }, 200);
	});

	v1.openapi(get, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		await refusePrivateContent(deps.db, scope.workspace);
		const row = await conflicts.get(scope.workspace.id, id);
		const dto = toFileConflict(row);
		if (row.status !== "open" || row.kind !== "text") return c.json({ ...dto, text: null, proposal: null }, 200);
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		const sides = await links.call(runnerId, "conflict.read", { workspaceId: scope.workspace.id, id }, { timeoutMs: 60_000 });
		return c.json({ ...dto, text: { base: sides.base, ours: sides.ours ?? "", theirs: sides.theirs ?? "" }, proposal: sides.proposal ?? null }, 200);
	});

	v1.openapi(resolve, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		await refusePrivateContent(deps.db, scope.workspace);
		const row = await conflicts.get(scope.workspace.id, id);
		if (row.status !== "open") throw new RequestError(409, "conflict_resolved", "This conflict was already settled.");
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		const body = c.req.valid("json");
		if ("content" in body && row.kind !== "text") throw new RequestError(400, "invalid_request", "Only text can be merged by hand. Pick one version or keep both.");
		return c.json(await conflicts.resolve(runnerId, row, body, { name: scope.auth.user.name, email: scope.auth.user.email }), 200);
	});

	v1.openapi(askAgent, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		await refusePrivateContent(deps.db, scope.workspace);
		const row = await conflicts.get(scope.workspace.id, id);
		if (row.status !== "open") throw new RequestError(409, "conflict_resolved", "This conflict was already settled.");
		if (row.kind !== "text") throw new RequestError(400, "invalid_request", "An agent can only merge text. Pick one version or keep both.");
		requireLive(scope, (rid) => links.isOnline(rid));
		// Told now, rather than as a failed turn a moment later.
		await agents.resolve(scope.auth.user.id, {}, await agents.defaultsFor(scope.workspace, null));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		const chat = await chats.ensure(scope.workspace.id, null, scope.auth.user.id);
		const file = row.container ? `${row.container}/${row.path}` : row.path;
		const dir = keptAt(row.id);
		const text = [
			`Please merge a conflict in \`${file}\`. ${row.ours.name} and ${row.theirs.name} both changed it from the same starting point, on the same lines.`,
			"",
			`- \`${file}\` is ${row.ours.name}'s version, as it is now.`,
			`- \`${dir}/theirs\` is ${row.theirs.name}'s version.`,
			row.hasBase ? `- \`${dir}/base\` is the version both started from.` : "- The version both started from is not known.",
			"",
			`Write one merged version that keeps what each side meant to \`${dir}/proposal\`. Do not change \`${file}\` itself: I will review your proposal in the conflict view and decide. Then tell me in two or three sentences what you took from each side.`,
		].join("\n");
		// Names and paths only: Yard's own request, also in a private workspace.
		await chats.send(chat, scope.auth.user, { text }, "chat", { generated: true });
		return c.json({ chatId: chat.id }, 200);
	});

	// One version of a conflicting file as bytes, for pictures and downloads. Plain route: the response is not JSON.
	v1.get("/workspaces/:ws/conflicts/:id/file", async (c) => {
		const scope = await requireWorkspace(c, c.req.param("ws"));
		await refusePrivateContent(deps.db, scope.workspace);
		const side = c.req.query("side");
		if (side !== "base" && side !== "ours" && side !== "theirs") throw new RequestError(400, "invalid_request", "side must be base, ours or theirs");
		const row = await conflicts.get(scope.workspace.id, c.req.param("id"));
		if (row.status !== "open") throw new RequestError(409, "conflict_resolved", "This conflict was already settled.");
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		const blob = await links.call(runnerId, "conflict.blob", { workspaceId: scope.workspace.id, id: row.id, side }, { timeoutMs: 60_000 });
		const type = mimeFor(row.path);
		// The same rules as any workspace file: untrusted bytes are never run as a document of the API's origin.
		return new Response(Buffer.from(blob.content, "base64"), {
			headers: {
				"content-type": type,
				"cache-control": "private, no-store",
				"content-disposition": type.startsWith("image/") && type !== "image/svg+xml" ? "inline" : `attachment; filename="${safeFileName(row.path)}"`,
				"x-content-type-options": "nosniff",
				"content-security-policy": "default-src 'none'; sandbox",
			},
		});
	});
}

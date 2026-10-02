import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { Chat, ChatMessage, ChatQueueItem, Ok, SendChatBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { type Need, requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["chat"];
const IdParam = z.object({ id: z.string() });

const workspaceChat = createRoute({ method: "get", path: "/workspaces/{ws}/chat", tags, summary: "The workspace agent's chat", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const get = createRoute({ method: "get", path: "/chats/{id}", tags, summary: "A chat: recent messages, what is queued, and the turn in progress", request: { params: IdParam }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const older = createRoute({ method: "get", path: "/chats/{id}/messages", tags, summary: "Older messages", request: { params: IdParam, query: z.object({ before: z.coerce.number().int().positive() }) }, responses: { 200: jsonRes(z.object({ messages: z.array(ChatMessage), hasMore: z.boolean() })), ...errorResponses } });
const send = createRoute({ method: "post", path: "/chats/{id}/messages", tags, summary: "Send a message to the agent (queued if it is busy)", request: { params: IdParam, body: jsonBody(SendChatBody) }, responses: { 200: jsonRes(ChatQueueItem), ...errorResponses } });
const unqueue = createRoute({ method: "delete", path: "/chats/{id}/queue/{item}", tags, summary: "Take back a message that has not started", request: { params: IdParam.extend({ item: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const cancel = createRoute({ method: "post", path: "/chats/{id}/cancel", tags, summary: "Stop the running turn", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ stopped: z.boolean() })), ...errorResponses } });

export function registerChatRoutes(v1: App, deps: AppDeps): void {
	const { chats, containers, links, agents, limiter } = deps;

	/** A chat is reached through its workspace: no access to the workspace, no chat (404). */
	async function open(c: Context<AppEnv>, chatId: string, need: Need) {
		const row = await chats.byId(chatId);
		if (!row) {
			// Same answer as for someone else's chat.
			throw new RequestError(404, "chat_not_found");
		}
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		return { row, scope };
	}

	v1.openapi(workspaceChat, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await chats.state(await chats.ensure(scope.workspace.id, null)), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json(await chats.state(row), 200);
	});

	v1.openapi(older, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json(await chats.messages(row.id, c.req.valid("query").before), 200);
	});

	v1.openapi(send, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		const ws = scope.workspace;
		let mode: "chat" | "spec-draft" | "implement" = "chat";
		let ctr: Awaited<ReturnType<typeof containers.byId>> = null;
		if (row.containerId) {
			ctr = await containers.byId(row.containerId);
			if (!ctr) throw new RequestError(409, "container_deleted", "This project was deleted. Its chat is read-only.");
			if (ctr.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Its chat is read-only until it is reopened.");
			mode = containers.modeFor(ctr);
		}
		const fallback = await agents.defaultsFor(ws, ctr);
		// Told now, rather than as a failed turn a moment later.
		await agents.resolve(scope.auth.user.id, body, fallback);
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		return c.json(await chats.send(row, scope.auth.user, body, mode), 200);
	});

	v1.openapi(unqueue, async (c) => {
		const { id, item } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit");
		await chats.unqueue(row, item, scope.auth.user.id, scope.role === "owner");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(cancel, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		// Stopping a container's agent also moves its stage, so that path owns it.
		if (row.containerId) {
			const ctr = await containers.byId(row.containerId);
			const running = chats.isRunning(row.id);
			if (ctr) await containers.stop(ctr);
			return c.json({ stopped: running }, 200);
		}
		return c.json({ stopped: chats.cancel(row.id) }, 200);
	});
}

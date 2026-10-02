import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@horus/shared";
import { Container, ContainerBlocksBody, ContainerMergeBody, ContainerPrsBody, CreateContainerBody, Ok, StartContainerBody, UpdateContainerBody } from "@horus/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { type Need, requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["containers"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const ChatLog = z.object({ containerId: z.string(), chatId: z.string(), title: z.string(), deleted: z.boolean(), messages: z.number().int(), last: z.array(z.object({ role: z.string(), text: z.string() })) });

const one = (method: "get" | "post", path: string, summary: string) => createRoute({ method, path, tags, summary, request: { params: IdParam }, responses: { 200: jsonRes(Container), ...errorResponses } });
const withBody = <T extends z.ZodType>(method: "post" | "patch", path: string, summary: string, body: T) =>
	createRoute({ method, path, tags, summary, request: { params: IdParam, body: jsonBody(body) }, responses: { 200: jsonRes(Container), ...errorResponses } });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/containers", tags, summary: "Containers in a workspace", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ containers: z.array(Container) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/containers", tags, summary: "Create a container from instructions, selected blocks and repositories", request: { params: WsParam, body: jsonBody(CreateContainerBody) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const bySlug = createRoute({ method: "get", path: "/workspaces/{ws}/containers/by-slug/{slug}", tags, summary: "A container by its directory name", request: { params: WsParam.extend({ slug: z.string() }) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const chatLogs = createRoute({ method: "get", path: "/workspaces/{ws}/chat-logs", tags, summary: "What the chat-log blocks show, including for deleted containers", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ logs: z.array(ChatLog) })), ...errorResponses } });
const get = one("get", "/containers/{id}", "A container, with fresh branch state when its runner is online");
const update = withBody("patch", "/containers/{id}", "Rename a container", UpdateContainerBody);
const retry = one("post", "/containers/{id}/retry", "Retry a container whose creation failed");
const start = withBody("post", "/containers/{id}/start", "Start working: the agent implements the spec", StartContainerBody);
const stop = one("post", "/containers/{id}/stop", "Stop the agent (a container being worked on returns to draft)");
const done = one("post", "/containers/{id}/done", "Mark the work as done");
const push = one("post", "/containers/{id}/push", "Push every worktree branch with the caller's GitHub token");
const prs = withBody("post", "/containers/{id}/prs", "Open pull requests as the caller", ContainerPrsBody);
const merge = withBody("post", "/containers/{id}/merge", "Merge the open pull requests as the caller", ContainerMergeBody);
const link = createRoute({ method: "post", path: "/containers/{id}/links", tags, summary: "Link workspace blocks into the container", request: { params: IdParam, body: jsonBody(ContainerBlocksBody) }, responses: { 200: jsonRes(z.object({ copied: z.number().int() })), ...errorResponses } });
const unlink = createRoute({ method: "delete", path: "/containers/{id}/links/{block}", tags, summary: "Unlink a block from the container", request: { params: IdParam.extend({ block: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const syncBack = createRoute({ method: "post", path: "/containers/{id}/sync-back", tags, summary: "Write container-canvas edits over the workspace originals", request: { params: IdParam, body: jsonBody(ContainerBlocksBody) }, responses: { 200: jsonRes(z.object({ copied: z.number().int() })), ...errorResponses } });
const discard = createRoute({ method: "post", path: "/containers/{id}/discard-edits", tags, summary: "Throw away container-canvas edits", request: { params: IdParam, body: jsonBody(ContainerBlocksBody) }, responses: { 200: jsonRes(z.object({ copied: z.number().int() })), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/containers/{id}", tags, summary: "Delete a container (its chat log stays)", request: { params: IdParam, query: z.object({ force: z.enum(["true", "false"]).optional() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerContainerRoutes(v1: App, deps: AppDeps): void {
	const { containers, links, limiter } = deps;

	/** A container is reached through its workspace: no access to the workspace, no container (404). */
	async function open(c: Context<AppEnv>, id: string, need: Need, live = need !== "view") {
		const row = await containers.byId(id);
		if (!row) throw new RequestError(404, "container_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "container_not_found");
			throw err;
		});
		if (live) requireLive(scope, (rid) => links.isOnline(rid));
		return { row, scope };
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await containers.list(scope.workspace.id);
		return c.json({ containers: await Promise.all(rows.map((r) => containers.toDto(r))) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		await limiter.hit(`container:${scope.auth.user.id}`, LIMITS.containerCreate);
		return c.json(await containers.toDto(await containers.create(scope.workspace, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(bySlug, async (c) => {
		const { ws, slug } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const row = await containers.bySlug(scope.workspace.id, slug);
		if (!row) throw new RequestError(404, "container_not_found");
		return c.json(await containers.toDto(row), 200);
	});

	v1.openapi(chatLogs, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ logs: await containers.chatLogs(scope.workspace.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "view");
		await containers.syncPrs(row, scope.auth.user.id).catch(() => {});
		return c.json(await containers.toDto(await containers.refresh(row).catch(() => row)), 200);
	});

	v1.openapi(update, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.rename(row, c.req.valid("json").title)), 200);
	});

	v1.openapi(retry, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.retry(row, scope.auth.user)), 200);
	});

	v1.openapi(start, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.start(row, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(stop, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.stop(row)), 200);
	});

	v1.openapi(done, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.markDone(row)), 200);
	});

	v1.openapi(push, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.push(row, scope.auth.user)), 200);
	});

	v1.openapi(prs, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.openPrs(row, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(merge, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.mergePrs(row, scope.auth.user, c.req.valid("json").method)), 200);
	});

	v1.openapi(link, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json({ copied: await containers.link(row, c.req.valid("json").blockIds) }, 200);
	});

	v1.openapi(unlink, async (c) => {
		const { id, block } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		await containers.unlink(row, block);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(syncBack, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json({ copied: await containers.copy(row, "syncBack", c.req.valid("json").blockIds) }, 200);
	});

	v1.openapi(discard, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json({ copied: await containers.copy(row, "discard", c.req.valid("json").blockIds) }, 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		await containers.remove(row, { force: c.req.valid("query").force === "true" });
		return c.json({ ok: true as const }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { EnqueueMergeBody, EnqueueMergeResult, MergeQueue, MergeQueueOrderBody, Ok } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["containers"];
const WsParam = z.object({ ws: z.string() });
const ItemParam = WsParam.extend({ containerId: z.string() });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/merge-queue", tags, summary: "The workspace's merge queue: active items in order, failed ones, recently finished ones", request: { params: WsParam }, responses: { 200: jsonRes(MergeQueue), ...errorResponses } });
const enqueue = createRoute({
	method: "post",
	path: "/workspaces/{ws}/merge-queue",
	tags,
	summary: "Queue Done projects for merge, at the end and in the given order; the others are skipped with the reason",
	request: { params: WsParam, body: jsonBody(EnqueueMergeBody) },
	responses: { 200: jsonRes(EnqueueMergeResult), ...errorResponses },
});
const order = createRoute({
	method: "post",
	path: "/workspaces/{ws}/merge-queue/order",
	tags,
	summary: "Put the projects waiting in the merge queue in a new order; one already being worked on keeps its place",
	request: { params: WsParam, body: jsonBody(MergeQueueOrderBody) },
	responses: { 200: jsonRes(MergeQueue), ...errorResponses },
});
const remove = createRoute({ method: "delete", path: "/workspaces/{ws}/merge-queue/{containerId}", tags, summary: "Take a project out of the merge queue", request: { params: ItemParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const retry = createRoute({ method: "post", path: "/workspaces/{ws}/merge-queue/{containerId}/retry", tags, summary: "Put a project whose merge failed back at the end of the queue", request: { params: ItemParam }, responses: { 200: jsonRes(MergeQueue), ...errorResponses } });

const pause = createRoute({ method: "post", path: "/workspaces/{ws}/merge-queue/pause", tags, summary: "Pause the merge queue: nothing in it moves on until it is resumed", request: { params: WsParam }, responses: { 200: jsonRes(MergeQueue), ...errorResponses } });
const resume = createRoute({ method: "post", path: "/workspaces/{ws}/merge-queue/resume", tags, summary: "Resume a paused merge queue where it stopped", request: { params: WsParam }, responses: { 200: jsonRes(MergeQueue), ...errorResponses } });

/** The merge queue (`lib/merge-queue.ts`). Changing it is for editors, like merging a project's pull requests. Every call returns at once: the queue works in the background. */
export function registerMergeQueueRoutes(v1: App, deps: AppDeps): void {
	const { mergeQueue } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await mergeQueue.list(scope.workspace.id), 200);
	});

	v1.openapi(enqueue, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const { skipped, project } = await mergeQueue.enqueue(scope.workspace, body.containerIds, scope.auth.user, { method: body.method, closeAfter: body.closeAfter, force: body.force, into: body.into, newProject: body.newProject });
		return c.json({ queue: await mergeQueue.list(scope.workspace.id), skipped, ...(project ? { project } : {}) }, 200);
	});

	v1.openapi(order, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await mergeQueue.reorder(scope.workspace, c.req.valid("json").containerIds, scope.auth.user);
		return c.json(await mergeQueue.list(scope.workspace.id), 200);
	});

	v1.openapi(remove, async (c) => {
		const { ws, containerId } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		await mergeQueue.remove(scope.workspace, containerId, scope.auth.user);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(retry, async (c) => {
		const { ws, containerId } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		await mergeQueue.retry(scope.workspace, containerId, scope.auth.user);
		return c.json(await mergeQueue.list(scope.workspace.id), 200);
	});

	v1.openapi(pause, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await mergeQueue.pause(scope.workspace, scope.auth.user);
		return c.json(await mergeQueue.list(scope.workspace.id), 200);
	});

	v1.openapi(resume, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await mergeQueue.resume(scope.workspace, scope.auth.user);
		return c.json(await mergeQueue.list(scope.workspace.id), 200);
	});
}

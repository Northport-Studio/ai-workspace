/**
 * Start work, queue, stop, hand over and plan approval on items (plan W, W4). The only routes that start an agent on
 * an item: a manual move (`POST /items/{id}/move`) never does. They reuse the container code, so the old
 * `/v1/containers/{id}/start|stop` routes keep working beside them. Everything needs edit access to the item's
 * project; the agent runs on the caller's own account or one they may use (checked when the turn starts).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { ApprovePlan, HandTo, QueueList, QueueReorder, RequestPlanChanges, StartWork, StopWork, WorkResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { itemQueue } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { approvePlan, cancelEntry, handTo, projectQueue, reorderQueue, requestPlanChanges, startWork, stopWork } from "../lib/items/work.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { itemAccess } from "./items.ts";

const tags = ["items"];
const idParam = z.object({ id: z.string() });
const projectParam = z.object({ project: z.string() });

const post = <B extends z.ZodType>(path: string, summary: string, body: B) => createRoute({ method: "post", path, tags, summary, request: { params: idParam, body: jsonBody(body) }, responses: { 200: jsonRes(WorkResult), ...errorResponses } });
const start = post("/items/{id}/start", "Start work on an item: now, after another item, or at the next free slot", StartWork);
const stop = post("/items/{id}/stop", "Stop the item's agent and take it out of the queue", StopWork);
const hand = post("/items/{id}/hand", "Hand the item to another agent", HandTo);
const approve = post("/items/{id}/plan/approve", "Approve the item's plan: the work starts", ApprovePlan);
const changes = post("/items/{id}/plan/request-changes", "Ask for changes to the item's plan", RequestPlanChanges);
const queue = createRoute({ method: "get", path: "/projects/{project}/queue", tags, summary: "The project's items waiting for an agent", request: { params: projectParam }, responses: { 200: jsonRes(QueueList), ...errorResponses } });
const unqueue = createRoute({ method: "delete", path: "/queue/{id}", tags, summary: "Take an item out of the queue", request: { params: idParam }, responses: { 200: jsonRes(z.object({ ok: z.literal(true) })), ...errorResponses } });
const reorder = createRoute({ method: "post", path: "/projects/{project}/queue/reorder", tags, summary: "Put the project's queue in a new order", request: { params: projectParam, body: jsonBody(QueueReorder) }, responses: { 200: jsonRes(QueueList), ...errorResponses } });

export function registerItemWorkRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(start, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		return c.json(await startWork(deps, row, auth.user, c.req.valid("json")), 200);
	});

	v1.openapi(stop, async (c) => {
		const { row } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		return c.json(await stopWork(deps, row), 200);
	});

	v1.openapi(hand, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		return c.json(await handTo(deps, row, auth.user, c.req.valid("json")), 200);
	});

	v1.openapi(approve, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		return c.json(await approvePlan(deps, row, auth.user, c.req.valid("json").note), 200);
	});

	v1.openapi(changes, async (c) => {
		const { row, auth } = await itemAccess(c, db, c.req.valid("param").id, "edit");
		return c.json(await requestPlanChanges(deps, row, auth.user, c.req.valid("json").note), 200);
	});

	v1.openapi(queue, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json({ entries: await projectQueue(deps, scope.workspace.id) }, 200);
	});

	v1.openapi(unqueue, async (c) => {
		const [entry] = await db.select().from(itemQueue).where(eq(itemQueue.id, c.req.valid("param").id));
		if (!entry) throw notFound("queue_entry_not_found");
		// A project the caller cannot open answers like an entry that does not exist.
		await requireWorkspace(c, entry.projectId, "edit").catch((err) => {
			throw err?.status === 404 ? notFound("queue_entry_not_found") : err;
		});
		await cancelEntry(deps, entry);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(reorder, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		return c.json({ entries: await reorderQueue(deps, scope.workspace.id, c.req.valid("json").ids) }, 200);
	});
}

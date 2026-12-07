import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { EntityKeyString, isSubscribableKey, Ok, SubscriptionDto, UnreadDto } from "@yard/shared/contract";
import { and, eq, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import type { Db } from "../db/client.ts";
import { container, cycle, searchDocument, task } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { docHome } from "../lib/sheets.ts";
import { markSeen, setSubscribed, subscriptionOf, unreadFor } from "../lib/subscriptions.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["subscriptions"];
const WsParam = z.object({ ws: z.string() });
const KeyParam = z.object({ ws: z.string(), key: EntityKeyString });

const unread = createRoute({ method: "get", path: "/workspaces/{ws}/unread", tags, summary: "What I follow in a workspace, and what is new in it for me", request: { params: WsParam }, responses: { 200: jsonRes(UnreadDto), ...errorResponses } });
const get = createRoute({ method: "get", path: "/workspaces/{ws}/subscriptions/{key}", tags, summary: "My subscription to a doc, task, cycle or project", request: { params: KeyParam }, responses: { 200: jsonRes(SubscriptionDto), ...errorResponses } });
const subscribe = createRoute({ method: "put", path: "/workspaces/{ws}/subscriptions/{key}", tags, summary: "Subscribe to a doc, task, cycle or project", request: { params: KeyParam }, responses: { 200: jsonRes(SubscriptionDto), ...errorResponses } });
const unsubscribe = createRoute({ method: "delete", path: "/workspaces/{ws}/subscriptions/{key}", tags, summary: "Unsubscribe from a doc, task, cycle or project", request: { params: KeyParam }, responses: { 200: jsonRes(SubscriptionDto), ...errorResponses } });
const seen = createRoute({ method: "post", path: "/workspaces/{ws}/subscriptions/{key}/seen", tags, summary: "Mark a thing read for me", request: { params: KeyParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Whether the thing `key` names is in the workspace: anything else is a 404, as for another tenant's. */
async function existsIn(db: Db, workspaceId: string, key: string): Promise<boolean> {
	if (!isSubscribableKey(key)) throw new RequestError(400, "not_subscribable", "Only docs, tasks, cycles and projects can be followed.");
	const kind = key.slice(0, key.indexOf(":"));
	const id = key.slice(key.indexOf(":") + 1);
	const found =
		kind === "task"
			? await db.select({ id: task.id }).from(task).where(and(eq(task.id, id), eq(task.workspaceId, workspaceId)))
			: kind === "cycle"
				? await db.select({ id: cycle.id }).from(cycle).where(and(eq(cycle.id, id), eq(cycle.workspaceId, workspaceId)))
				: kind === "project"
					? await db.select({ id: container.id }).from(container).where(and(eq(container.id, id), eq(container.workspaceId, workspaceId), isNull(container.deletedAt)))
					: await db.select({ id: searchDocument.entityKey }).from(searchDocument).where(and(eq(searchDocument.entityKey, key), eq(searchDocument.workspaceId, workspaceId)));
	return found.length > 0;
}

/** A doc the search index has not caught up with yet (one moved into docs a moment ago, say): whether the workspace's docs hold it. */
async function docKept(deps: Pick<AppDeps, "db" | "rooms">, ws: { id: string; runnerId: string | null }, key: string): Promise<boolean> {
	if (!key.startsWith("doc:") || !ws.runnerId) return false;
	return !!(await docHome(deps.db, deps.rooms, ws.runnerId, ws.id, key.slice(4)).catch(() => null));
}

/**
 * Read state of what a person follows (`subscription`, `entity_activity`): the sidebar's and the tabs' unread dots and
 * `@` counts, the Linked panel's Subscribe, and marking a thing read when it is opened. Every route acts on the
 * caller's own rows only.
 */
export function registerSubscriptionRoutes(v1: App, deps: AppDeps): void {
	const { db, broker } = deps;
	const changed = (userId: string, workspaceId: string, key: string) => broker.publish(`user:${userId}`, "unread.changed", { workspaceId, keys: [key] });

	v1.openapi(unread, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ items: await unreadFor(db, scope.workspace.id, scope.auth.user.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { ws, key } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		// A doc is found through the search index, which a doc made a moment ago is not in yet: reading its
		// subscription then answers "not followed" from the caller's own rows, which says nothing about the doc.
		if (!(await existsIn(db, scope.workspace.id, key)) && !key.startsWith("doc:")) throw notFound("not_found");
		return c.json(await subscriptionOf(db, scope.workspace.id, scope.auth.user.id, key), 200);
	});

	for (const [route, on] of [
		[subscribe, true],
		[unsubscribe, false],
	] as const) {
		v1.openapi(route, async (c) => {
			const { ws, key } = c.req.valid("param");
			const scope = await requireWorkspace(c, ws);
			if (!(await existsIn(db, scope.workspace.id, key)) && !(await docKept(deps, scope.workspace, key))) throw notFound("not_found");
			await setSubscribed(db, scope.workspace.id, scope.auth.user.id, key, on);
			changed(scope.auth.user.id, scope.workspace.id, key);
			return c.json(await subscriptionOf(db, scope.workspace.id, scope.auth.user.id, key), 200);
		});
	}

	v1.openapi(seen, async (c) => {
		const { ws, key } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		if (!(await existsIn(db, scope.workspace.id, key))) {
			// A doc not indexed yet (just made) has nothing to be unread: nothing is marked.
			if (key.startsWith("doc:")) return c.json({ ok: true as const }, 200);
			throw notFound("not_found");
		}
		if (await markSeen(db, scope.workspace.id, scope.auth.user.id, key)) changed(scope.auth.user.id, scope.workspace.id, key);
		return c.json({ ok: true as const }, 200);
	});
}

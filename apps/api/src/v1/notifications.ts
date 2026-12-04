import { createRoute, z } from "@hono/zod-openapi";
import { Notification, Ok } from "@yard/shared/contract";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { notification } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { toNotification } from "../lib/notify.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["notifications"];

const list = createRoute({ method: "get", path: "/notifications", tags, summary: "The caller's recent notifications", responses: { 200: jsonRes(z.object({ notifications: z.array(Notification), unread: z.number().int() })), ...errorResponses } });
const read = createRoute({ method: "post", path: "/notifications/{id}/read", tags, summary: "Mark a notification as read", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const clear = createRoute({ method: "post", path: "/notifications/clear", tags, summary: "Remove every notification of the caller", responses: { 200: jsonRes(Ok), ...errorResponses } });
const seen = createRoute({
	method: "post",
	path: "/notifications/seen",
	tags,
	summary: "The caller opened a page: their unread notifications that point at it become read",
	description: "Matches on the path alone: a notification for `/o/w/ws/c/proj?tab=changes` is read once `/o/w/ws/c/proj` is opened. Answers the ids it marked; the caller's other tabs hear `notification.read`.",
	request: { body: { content: { "application/json": { schema: z.object({ path: z.string().min(1).max(2000) }) } }, required: true } },
	responses: { 200: jsonRes(z.object({ ids: z.array(z.string()), readAt: z.string() })), ...errorResponses },
});
const readAll = createRoute({ method: "post", path: "/notifications/read-all", tags, summary: "Mark every notification as read", responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerNotificationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const auth = requireAuth(c);
		const rows = await db.select().from(notification).where(eq(notification.userId, auth.user.id)).orderBy(desc(notification.createdAt)).limit(50);
		return c.json({ notifications: rows.map(toNotification), unread: rows.filter((r) => !r.readAt).length }, 200);
	});

	v1.openapi(readAll, async (c) => {
		const auth = requireAuth(c);
		await db.update(notification).set({ readAt: new Date() }).where(and(eq(notification.userId, auth.user.id), isNull(notification.readAt)));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(seen, async (c) => {
		const auth = requireAuth(c);
		const path = pagePath(c.req.valid("json").path);
		const now = new Date();
		const rows = await db
			.update(notification)
			.set({ readAt: now })
			.where(and(eq(notification.userId, auth.user.id), isNull(notification.readAt), sql`coalesce(nullif(rtrim(regexp_replace(${notification.href}, '[?#].*$', ''), '/'), ''), '/') = ${path}`))
			.returning({ id: notification.id });
		const ids = rows.map((r) => r.id);
		if (ids.length) deps.broker.publish(`user:${auth.user.id}`, "notification.read", { ids, readAt: now.toISOString() });
		return c.json({ ids, readAt: now.toISOString() }, 200);
	});

	v1.openapi(clear, async (c) => {
		const auth = requireAuth(c);
		await db.delete(notification).where(eq(notification.userId, auth.user.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(read, async (c) => {
		const auth = requireAuth(c);
		// Scoped to the caller: someone else's id changes nothing.
		await db.update(notification).set({ readAt: new Date() }).where(and(eq(notification.id, c.req.valid("param").id), eq(notification.userId, auth.user.id)));
		return c.json({ ok: true as const }, 200);
	});
}

/** A page's path as notifications are matched on it: no query, no fragment, no trailing slash (`/` stays `/`). */
export function pagePath(href: string): string {
	const path = href.split(/[?#]/)[0] ?? "";
	return path.replace(/\/+$/, "") || "/";
}

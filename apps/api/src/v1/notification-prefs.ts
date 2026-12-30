import { createRoute } from "@hono/zod-openapi";
import { NotificationPrefs, UpdateNotificationPrefsBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import type { Db } from "../db/client.ts";
import { notificationPref, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { categoryColumns, NOTIFICATION_EVENT_IDS, NOTIFICATION_EVENTS, toNotificationPrefs } from "../lib/email-preferences.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["auth"];

const get = createRoute({ method: "get", path: "/me/notification-prefs", tags, summary: "What the signed-in person is told about, and where (Inbox, email)", responses: { 200: jsonRes(NotificationPrefs), ...errorResponses } });
const put = createRoute({ method: "put", path: "/me/notification-prefs", tags, summary: "Change notification choices, the digest, or unsubscribe from all email", request: { body: jsonBody(UpdateNotificationPrefsBody) }, responses: { 200: jsonRes(NotificationPrefs), ...errorResponses } });

async function read(db: Db, userId: string) {
	const [u] = await db.select().from(user).where(eq(user.id, userId));
	const rows = await db.select().from(notificationPref).where(eq(notificationPref.userId, userId));
	return toNotificationPrefs(u!, rows);
}

export function registerNotificationPrefRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(get, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		return c.json(await read(db, auth.user.id), 200);
	});

	v1.openapi(put, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const body = c.req.valid("json");
		const set = [...(body.set ?? [])];
		if (body.unsubscribeAll) for (const event of NOTIFICATION_EVENT_IDS) set.push({ event, channel: "email", enabled: false });
		// A channel an event does not have (the Inbox of security notices) is not stored.
		const rows = set.filter((s) => !(s.channel === "inbox" && NOTIFICATION_EVENTS[s.event].inbox === null));
		await db.transaction(async (tx) => {
			for (const r of rows) {
				await tx
					.insert(notificationPref)
					.values({ userId: auth.user.id, event: r.event, channel: r.channel, enabled: r.enabled })
					.onConflictDoUpdate({ target: [notificationPref.userId, notificationPref.event, notificationPref.channel], set: { enabled: r.enabled, updatedAt: new Date() } });
			}
			if (body.digest) await tx.update(user).set({ emailDigest: body.digest }).where(eq(user.id, auth.user.id));
		});
		const prefs = await read(db, auth.user.id);
		// The old switches follow, so mail sent by category agrees with this table.
		if (rows.some((r) => r.channel === "email")) await db.update(user).set(categoryColumns(prefs)).where(eq(user.id, auth.user.id));
		return c.json(prefs, 200);
	});
}

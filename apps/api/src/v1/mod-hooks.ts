/**
 * `POST /v1/hooks/<id>`: where a service delivers a mod's webhook (plan 04). A plain route: it is authenticated by the
 * signature over the raw body, not a session. It answers as soon as the call is checked and kept; the mod's system
 * runs after (`lib/mods/webhooks.ts`).
 */
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { processWebhookEvent, receiveWebhook } from "../lib/mods/webhooks.ts";
import { eventOutbox } from "../db/schema/index.ts";
import { eq } from "drizzle-orm";

export function registerModHookRoutes(v1: App, deps: AppDeps): void {
	v1.post("/hooks/:id", async (c) => {
		const id = c.req.param("id");
		if (!/^hk_[\w-]{10,60}$/.test(id)) return c.json({ error: "No such webhook", code: "webhook_not_found" }, 404);
		const length = Number(c.req.header("content-length") ?? 0);
		if (length > 1024 * 1024) return c.json({ error: "The body is over 1 MB", code: "too_large" }, 413);
		const raw = await c.req.text();
		const result = await receiveWebhook(deps, id, raw, (name) => c.req.header(name), new URL(c.req.url));
		if (result.status !== 200) return c.json({ error: result.error ?? "refused", code: result.status === 401 ? "bad_signature" : result.status === 413 ? "too_large" : "webhook_not_found" }, result.status);
		// The service has its answer; the system runs now, and the worker tries it again if it fails.
		if (deps.env.NODE_ENV !== "test" && result.eventId !== undefined) {
			const eventId = result.eventId;
			queueMicrotask(() => {
				void deps.db
					.select()
					.from(eventOutbox)
					.where(eq(eventOutbox.id, eventId))
					.then(([row]) => (row ? processWebhookEvent(deps, row) : undefined))
					.catch((err: unknown) => console.error(JSON.stringify({ tag: "mod_webhook_failed", event: eventId, error: String(err) })));
			});
		}
		return c.json({ ok: true }, 200);
	});
}

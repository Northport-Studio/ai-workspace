import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";

/**
 * Endpoints for end-to-end tests only. Registered when YARD_TEST_ENDPOINTS
 * is set, which the env loader refuses in production. Not part of the
 * OpenAPI document.
 */
export function registerTestSupportRoutes(v1: App, deps: AppDeps): void {
	if (!deps.env.YARD_TEST_ENDPOINTS) return;
	v1.get("/test/outbox", (c) => c.json({ messages: deps.mailer.list(c.req.query("to") ?? undefined) }));
	// The workspace's running turns end as ones their runner lost and Yard no longer carries on by itself.
	v1.post("/test/chats/lose-turns", async (c) => c.json({ lost: await deps.chats.loseTurns(c.req.query("workspace") ?? "") }));
}

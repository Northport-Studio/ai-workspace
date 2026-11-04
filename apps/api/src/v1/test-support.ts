import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { workspace } from "../db/schema/index.ts";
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
	// Puts a workspace in a setup state, as if setup started `ago` seconds ago: the setup screen's journeys.
	v1.post("/test/workspaces/setup-state", async (c) => {
		const id = c.req.query("workspace") ?? "";
		const status = c.req.query("status") === "error" ? "error" : c.req.query("status") === "ready" ? "ready" : "provisioning";
		const ago = Number(c.req.query("ago") ?? 0) * 1000;
		const [row] = await deps.db.update(workspace).set({ status, error: c.req.query("error") ?? null, updatedAt: new Date(Date.now() - ago) }).where(eq(workspace.id, id)).returning();
		if (row) deps.workspaces.announce(row);
		return c.json({ ok: !!row });
	});
}

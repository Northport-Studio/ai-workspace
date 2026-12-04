import { createRoute } from "@hono/zod-openapi";
import { Health } from "@yard/shared/contract";
import type { App } from "../app.ts";
import { API_VERSION } from "../version.ts";

const healthRoute = createRoute({
	method: "get",
	path: "/health",
	tags: ["meta"],
	summary: "Liveness and version",
	responses: {
		200: { description: "The API is up", content: { "application/json": { schema: Health } } },
	},
});

export function registerHealthRoutes(v1: App, webUrl?: string): void {
	v1.openapi(healthRoute, (c) =>
		c.json({ ok: true, version: API_VERSION, time: new Date().toISOString(), ...(webUrl ? { webUrl } : {}) }, 200),
	);
}

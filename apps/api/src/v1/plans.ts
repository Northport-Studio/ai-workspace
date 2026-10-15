import { createHash } from "node:crypto";
import { createRoute } from "@hono/zod-openapi";
import { PlanList } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { jsonRes } from "../lib/openapi.ts";
import { plansOf, publicPlans } from "../lib/plans.ts";

const list = createRoute({
	method: "get",
	path: "/plans",
	tags: ["billing"],
	summary: "The plans people can choose, with prices, limits and when they last changed (no sign-in; honours If-None-Match)",
	responses: { 200: jsonRes(PlanList), 304: { description: "Unchanged since the ETag sent" } },
});

/** The public plans (docs/public/features/billing.md): what the pricing page, the docs and Settings → Billing show. */
export function registerPlanRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(list, async (c) => {
		const body = publicPlans(await plansOf(deps.db));
		const etag = `"${createHash("sha256").update(JSON.stringify(body)).digest("base64url").slice(0, 27)}"`;
		c.header("etag", etag);
		c.header("cache-control", "public, max-age=60, stale-while-revalidate=600");
		const sent = c.req.header("if-none-match");
		if (sent && sent.split(",").some((t) => t.trim().replace(/^W\//, "") === etag)) return c.body(null, 304);
		return c.json(body, 200);
	});
}

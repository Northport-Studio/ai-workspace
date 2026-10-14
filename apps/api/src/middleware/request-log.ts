import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";
import type { Env } from "../env.ts";

/** One JSON line per request: method, path, status and how long it took. Never the query string: signed URLs carry tokens there. */
export function requestLog(env: Env): MiddlewareHandler<AppEnv> {
	const on = env.LOG_REQUESTS && env.NODE_ENV !== "test";
	return async (c, next) => {
		if (!on || c.req.method === "OPTIONS") return next();
		const path = new URL(c.req.url).pathname;
		if (path === "/health") return next();
		const started = performance.now();
		await next();
		console.log(JSON.stringify({ tag: "request", method: c.req.method, path, status: c.res.status, ms: Math.round(performance.now() - started) }));
	};
}

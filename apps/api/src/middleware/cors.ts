import { KEEPALIVE_HEADER } from "@yard/shared/client";
import { cors } from "hono/cors";
import type { MiddlewareHandler } from "hono";
import type { Env } from "../env.ts";

/** The browser calls this API cross-origin with cookies, so origins are an explicit allowlist. */
export function corsMiddleware(env: Env): MiddlewareHandler {
	const allowed = new Set(env.WEB_ORIGINS);
	return cors({
		origin: (origin) => (allowed.has(origin) ? origin : null),
		credentials: true,
		allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
		allowHeaders: ["Content-Type", "Authorization", KEEPALIVE_HEADER],
		maxAge: 600,
	});
}

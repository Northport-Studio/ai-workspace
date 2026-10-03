import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";
import { type Env, isProduction } from "../env.ts";

/**
 * Response headers every API answer carries. The API serves JSON and
 * workspace files, never pages, so nothing it returns should be framed,
 * sniffed into another type, or leak the URL it was fetched from.
 */
export function securityHeaders(env: Env): MiddlewareHandler<AppEnv> {
	const https = env.PUBLIC_API_URL.startsWith("https://");
	return async (c, next) => {
		await next();
		const h = c.res.headers;
		h.set("X-Content-Type-Options", "nosniff");
		h.set("Referrer-Policy", "no-referrer");
		h.set("X-Frame-Options", "DENY");
		// Responses that set their own policy (workspace files are sandboxed more tightly) keep it.
		if (!h.has("Content-Security-Policy")) h.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
		if (https && isProduction(env)) h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
		// Answers depend on the session cookie; a shared cache must never hand one person's to another.
		if (!h.has("Cache-Control")) h.set("Cache-Control", "no-store");
	};
}

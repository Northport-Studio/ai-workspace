import { RequestError } from "@horus/shared";
import type { MiddlewareHandler } from "hono";
import type { Env } from "../env.ts";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Routes called by other servers with their own authentication (signatures, bearer tokens). */
const EXEMPT_PREFIXES = ["/v1/github/webhook"];

/**
 * Cookie sessions are sent cross-origin, so a mutating request must come
 * from an allowed origin. Requests with no `Origin` (curl, servers) pass:
 * a browser always sends it on cross-origin writes.
 */
export function originGuard(env: Env): MiddlewareHandler {
	const allowed = new Set(env.WEB_ORIGINS);
	return async (c, next) => {
		if (SAFE.has(c.req.method)) return next();
		const path = new URL(c.req.url).pathname;
		if (EXEMPT_PREFIXES.some((p) => path.startsWith(p))) return next();
		const origin = c.req.header("origin");
		if (origin && !allowed.has(origin)) throw new RequestError(403, "bad_origin");
		return next();
	};
}

export function isAllowedOrigin(env: Env, origin: string | null | undefined): boolean {
	return !!origin && env.WEB_ORIGINS.includes(origin);
}

import { RequestError } from "@horus/shared";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../app.ts";
import { resolveSessionToken, SESSION_COOKIE, type AuthContext } from "../auth/session.ts";
import type { AppDeps } from "../deps.ts";

/** Loads the session (if any) for every request. Never rejects; routes decide what they require. */
export function sessionLoader(deps: AppDeps): MiddlewareHandler<AppEnv> {
	return async (c, next) => {
		c.set("auth", await resolveSessionToken(deps.db, getCookie(c, SESSION_COOKIE)));
		await next();
	};
}

/** The signed-in user, or 401. Unverified accounts are refused when the instance requires verification. */
export function requireAuth(c: Context<AppEnv>, options: { allowUnverified?: boolean } = {}): AuthContext {
	const auth = c.get("auth");
	if (!auth) throw new RequestError(401, "unauthorized", "Sign in to continue.");
	const { env } = c.get("deps");
	if (env.REQUIRE_EMAIL_VERIFICATION && !auth.user.emailVerifiedAt && !options.allowUnverified) {
		throw new RequestError(403, "email_unverified", "Verify your email to continue.");
	}
	return auth;
}

export function requireInstanceAdmin(c: Context<AppEnv>): AuthContext {
	const auth = requireAuth(c);
	const { env } = c.get("deps");
	if (!auth.user.isAdmin && !env.ADMIN_EMAILS.includes(auth.user.email)) throw new RequestError(403, "forbidden");
	return auth;
}

export const clientIp = (c: Context<AppEnv>): string => c.env?.ip ?? "unknown";

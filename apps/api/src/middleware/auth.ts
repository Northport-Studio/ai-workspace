import { RequestError } from "@yard/shared";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../app.ts";
import { resolveSessionToken, SESSION_COOKIE, type AuthContext } from "../auth/session.ts";
import type { AppDeps } from "../deps.ts";
import { keyAuth, keyRefusal, resolveApiKey, touchApiKey } from "../lib/api-keys.ts";
import { isPendingApproval, pendingApproval } from "../lib/early-access.ts";

/** The `yard_…` key in `Authorization: Bearer`, if the request carries one. */
export const bearerKey = (header: string | undefined | null): string | undefined => header?.match(/^Bearer\s+(yard_\S+)$/i)?.[1];

/**
 * Loads the session (if any) for every request. Never rejects; routes decide
 * what they require. A request with a session cookie is a browser and is
 * authenticated by the cookie alone; one without a cookie may carry an API
 * key instead.
 */
export function sessionLoader(deps: AppDeps): MiddlewareHandler<AppEnv> {
	return async (c, next) => {
		const cookie = getCookie(c, SESSION_COOKIE);
		const key = cookie ? undefined : bearerKey(c.req.header("authorization"));
		if (key) {
			const found = await resolveApiKey(deps.db, key);
			if (!found) throw new RequestError(401, "invalid_api_key", "This API key is not valid: it was revoked, expired or never existed.");
			const auth: AuthContext = { user: found.user, sessionId: "", apiKey: keyAuth(found.key) };
			// Before any route runs (and before its input is even validated): what a key may call is decided here, once.
			const refusal = keyRefusal(auth.apiKey!, isInstanceAdmin(auth), c.req.method, c.req.path);
			if (refusal) throw refusal;
			await deps.limiter.hit(`key:${found.key.id}`, { max: 600, windowMs: 60_000 });
			await touchApiKey(deps.db, found.key, clientIp(c));
			c.set("auth", auth);
		} else c.set("auth", await resolveSessionToken(deps.db, cookie));
		await next();
	};
}

/**
 * The signed-in user, or 401. Unverified accounts are refused unless the route allows them, and so are accounts on the
 * early access (`pending_approval`). A route that lets an unverified person in is about their own account, so it lets a
 * waiting one in too; `allowPending` does that for the account routes that need a verified email.
 */
export function requireAuth(c: Context<AppEnv>, options: { allowUnverified?: boolean; allowPending?: boolean } = {}): AuthContext {
	const auth = c.get("auth");
	if (!auth) throw new RequestError(401, "unauthorized", "Sign in to continue.");
	if (!auth.user.emailVerifiedAt && !options.allowUnverified) throw new RequestError(403, "email_unverified", "Verify your email to continue.");
	if (!options.allowUnverified && !options.allowPending && isPendingApproval(auth.user)) throw pendingApproval();
	return auth;
}

export function requireInstanceAdmin(c: Context<AppEnv>): AuthContext {
	const auth = requireAuth(c);
	if (!isInstanceAdmin(auth)) throw new RequestError(403, "forbidden");
	return auth;
}

export const isInstanceAdmin = (auth: AuthContext): boolean => auth.user.isAdmin;

export const clientIp = (c: Context<AppEnv>): string => c.env?.ip ?? "unknown";

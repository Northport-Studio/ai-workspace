import { randomToken, sha256Hex } from "@yard/shared";
import { eq, lt } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Db } from "../db/client.ts";
import { session, user } from "../db/schema/index.ts";
import type { Env } from "../env.ts";
import type { ApiKeyAuth } from "../lib/api-keys.ts";

export const SESSION_COOKIE = "yard_session";
const TTL_MS = 30 * 24 * 3600_000;
const RENEW_AFTER_MS = 3600_000;

export type UserRow = typeof user.$inferSelect;

export interface AuthContext {
	user: UserRow;
	/** The session's id; empty for a request authenticated by an API key. */
	sessionId: string;
	/** Set when the request carried `Authorization: Bearer yard_…` instead of a session cookie. */
	apiKey?: ApiKeyAuth;
}

export function cookieOptions(env: Env) {
	const secure = !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(env.PUBLIC_API_URL);
	return {
		httpOnly: true,
		sameSite: "Lax" as const,
		secure,
		path: "/",
		domain: env.COOKIE_DOMAIN,
	};
}

/** Creates a session and sets the cookie. Only the token's hash is stored. */
export async function startSession(c: Context, db: Db, env: Env, userId: string): Promise<void> {
	const token = randomToken(32);
	const now = Date.now();
	await db.insert(session).values({
		id: await sha256Hex(token),
		userId,
		expiresAt: new Date(now + TTL_MS),
		lastSeenAt: new Date(now),
		userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
		ip: (c.env as { ip?: string } | undefined)?.ip ?? null,
	});
	setCookie(c, SESSION_COOKIE, token, { ...cookieOptions(env), maxAge: Math.floor(TTL_MS / 1000) });
}

/** Ends the request's session. Returns whose it was, so their sockets on it can be closed (`accessChanged`). */
export async function endSession(c: Context, db: Db, env: Env): Promise<string | null> {
	const token = getCookie(c, SESSION_COOKIE);
	const [ended] = token ? await db.delete(session).where(eq(session.id, await sha256Hex(token))).returning({ userId: session.userId }) : [];
	deleteCookie(c, SESSION_COOKIE, cookieOptions(env));
	return ended?.userId ?? null;
}

export async function endAllSessions(db: Db, userId: string): Promise<void> {
	await db.delete(session).where(eq(session.userId, userId));
}

/** Resolves a session token (from a cookie) to its user, renewing it when it is getting old. */
export async function resolveSessionToken(db: Db, token: string | undefined): Promise<AuthContext | null> {
	if (!token) return null;
	const id = await sha256Hex(token);
	const [row] = await db.select({ s: session, u: user }).from(session).innerJoin(user, eq(user.id, session.userId)).where(eq(session.id, id));
	if (!row || row.u.disabledAt) return null;
	const now = Date.now();
	if (row.s.expiresAt.getTime() < now) {
		await db.delete(session).where(eq(session.id, id));
		return null;
	}
	if (now - row.s.lastSeenAt.getTime() > RENEW_AFTER_MS) {
		await db
			.update(session)
			.set({ lastSeenAt: new Date(now), expiresAt: new Date(now + TTL_MS) })
			.where(eq(session.id, id));
	}
	return { user: row.u, sessionId: id };
}

export const sessionTokenFromCookieHeader = (header: string | null): string | undefined =>
	header
		?.split(";")
		.map((p) => p.trim())
		.find((p) => p.startsWith(`${SESSION_COOKIE}=`))
		?.slice(SESSION_COOKIE.length + 1);

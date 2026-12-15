import { createRoute, z } from "@hono/zod-openapi";
import { notFound, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { HandoffRedeem, HandoffRedeemBody, HandoffRequest, HandoffStart, Ok } from "@yard/shared/contract";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { App } from "../app.ts";
import { startSession } from "../auth/session.ts";
import { signInHandoff, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { toUser } from "../lib/dto.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";

const tags = ["auth"];
const CodeParam = z.object({ code: z.string() });
/** How long the browser has to confirm. */
const PENDING_TTL_MS = 10 * 60_000;
/** How long the window has to redeem once the browser confirmed: the one-time hand-off token's life. */
export const REDEEM_TTL_MS = 60_000;

const start = createRoute({ method: "post", path: "/auth/handoff/start", tags, summary: "Yard for desktop: start signing the window in through the system browser", responses: { 200: jsonRes(HandoffStart), ...errorResponses } });
const redeem = createRoute({ method: "post", path: "/auth/handoff", tags, summary: "Yard for desktop: redeem a confirmed hand-off for a session, once, within 60 seconds", request: { body: jsonBody(HandoffRedeemBody) }, responses: { 200: jsonRes(HandoffRedeem), ...errorResponses } });
const show = createRoute({ method: "get", path: "/auth/handoff/{code}", tags, summary: "A pending desktop sign-in, to confirm in the browser", request: { params: CodeParam }, responses: { 200: jsonRes(HandoffRequest), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/auth/handoff/{code}/approve", tags, summary: "Confirm a desktop sign-in: the window may then sign in as you", request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const deny = createRoute({ method: "post", path: "/auth/handoff/{code}/deny", tags, summary: "Refuse a desktop sign-in", request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** No 0/O or 1/I/L: the code is compared by eye between the window and the browser. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = (): string => {
	const chars = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
	return `${chars.slice(0, 4)}-${chars.slice(4)}`;
};
const normalCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");

type Row = typeof signInHandoff.$inferSelect;
type Status = "pending" | "approved" | "denied" | "expired";

/**
 * The window's sign-in through the system browser (decision 029, phase 5). Passkeys and GitHub do not work in every
 * window engine (WKWebView without the entitlement, WebKitGTK), so the window starts a hand-off and opens its page in
 * the browser; the person, signed in there, compares the code and confirms; the window, which alone holds the secret,
 * redeems it once within 60 seconds and gets a session of its own. The browser's session is never copied.
 *
 * Every route here is refused to API keys (`NEVER` in lib/api-keys.ts): a key must not confirm a sign-in.
 */
export function registerHandoffRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter } = deps;

	const statusOf = (row: Row, now = Date.now()): Status => {
		if (row.deniedAt) return "denied";
		if (row.redeemedAt) return "expired";
		if (row.approvedAt) return row.approvedAt.getTime() + REDEEM_TTL_MS < now ? "expired" : "approved";
		return row.expiresAt.getTime() < now ? "expired" : "pending";
	};

	const byCode = async (code: string) => {
		const [row] = await db.select().from(signInHandoff).where(eq(signInHandoff.codeHash, await sha256Hex(normalCode(code))));
		if (!row) throw notFound("not_found");
		return row;
	};

	const sweep = () => db.delete(signInHandoff).where(lt(signInHandoff.expiresAt, new Date(Date.now() - 5 * 60_000)));

	v1.openapi(start, async (c) => {
		await limiter.hit(`handoff:${clientIp(c)}`, { max: 20, windowMs: 3600_000 });
		void sweep().catch(() => {});
		const code = newCode();
		const secret = randomToken(32);
		const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
		await db.insert(signInHandoff).values({ codeHash: await sha256Hex(code), secretHash: await sha256Hex(secret), expiresAt });
		return c.json({ code, secret, verifyUrl: `${env.PUBLIC_WEB_URL}/desktop/signin?code=${code}`, interval: 2, expiresAt: expiresAt.toISOString() }, 200);
	});

	v1.openapi(redeem, async (c) => {
		await limiter.hit(`handoff-redeem:${clientIp(c)}`, { max: 400, windowMs: 10 * 60_000 });
		const [row] = await db.select().from(signInHandoff).where(eq(signInHandoff.secretHash, await sha256Hex(c.req.valid("json").secret)));
		if (!row) throw notFound("not_found");
		const status = statusOf(row);
		if (status !== "approved" || !row.userId) return c.json({ status }, 200);
		// Once: the row is marked first, so two attempts racing cannot both get a session.
		const [claimed] = await db.update(signInHandoff).set({ redeemedAt: new Date() }).where(and(eq(signInHandoff.id, row.id), isNull(signInHandoff.redeemedAt))).returning();
		if (!claimed) return c.json({ status: "expired" as const }, 200);
		const [who] = await db.select().from(user).where(eq(user.id, row.userId));
		if (!who || who.disabledAt) return c.json({ status: "expired" as const }, 200);
		await startSession(c, db, env, who.id);
		return c.json({ status: "approved" as const, user: toUser(who) }, 200);
	});

	v1.openapi(show, async (c) => {
		requireAuth(c);
		await limiter.hit(`handoff-show:${clientIp(c)}`, { max: 60, windowMs: 3600_000 });
		const row = await byCode(c.req.valid("param").code);
		return c.json({ code: normalCode(c.req.valid("param").code), status: statusOf(row), expiresAt: row.expiresAt.toISOString() }, 200);
	});

	v1.openapi(approve, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`handoff-approve:${auth.user.id}`, { max: 30, windowMs: 3600_000 });
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) !== "pending") throw new RequestError(409, "handoff_closed", "This sign-in was already answered or has expired. Start again in Yard for desktop.");
		const [done] = await db
			.update(signInHandoff)
			.set({ approvedAt: new Date(), userId: auth.user.id })
			.where(and(eq(signInHandoff.id, row.id), isNull(signInHandoff.approvedAt), isNull(signInHandoff.deniedAt)))
			.returning();
		if (!done) throw new RequestError(409, "handoff_closed", "This sign-in was already answered.");
		await audit(deps, c, { actorId: auth.user.id, action: "desktop_signin.approved", targetKind: "user", targetId: auth.user.id, payload: {} });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(deny, async (c) => {
		requireAuth(c);
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) === "pending") await db.update(signInHandoff).set({ deniedAt: new Date() }).where(eq(signInHandoff.id, row.id));
		return c.json({ ok: true as const }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { accessChanged } from "../lib/access-changed.ts";
import { notFound, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CliLoginPoll, CliLoginRequest, CliLoginStart, CliLoginStartBody, Ok } from "@yard/shared/contract";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { App } from "../app.ts";
import { apiKey, cliLogin } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { clientIp, isInstanceAdmin, requireAuth } from "../middleware/auth.ts";

const tags = ["cli"];
const CodeParam = z.object({ code: z.string() });
const LOGIN_TTL_MS = 10 * 60_000;
const SECRET_NAME = "cli-login-key";

const start = createRoute({ method: "post", path: "/cli/login/start", tags, summary: "Start signing the yard CLI in: a code to confirm in the browser", request: { body: jsonBody(CliLoginStartBody) }, responses: { 200: jsonRes(CliLoginStart), ...errorResponses } });
const poll = createRoute({ method: "post", path: "/cli/login/poll", tags, summary: "Whether the person confirmed the code; the key, once", request: { body: jsonBody(z.object({ deviceToken: z.string().min(10) })) }, responses: { 200: jsonRes(CliLoginPoll), ...errorResponses } });
const show = createRoute({ method: "get", path: "/cli/login/{code}", tags, summary: "A pending CLI sign-in, to confirm", request: { params: CodeParam }, responses: { 200: jsonRes(CliLoginRequest), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/cli/login/{code}/approve", tags, summary: "Confirm a CLI sign-in: mints a personal key for that CLI", request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const deny = createRoute({ method: "post", path: "/cli/login/{code}/deny", tags, summary: "Refuse a CLI sign-in", request: { params: CodeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const logout = createRoute({ method: "post", path: "/cli/logout", tags, summary: "Revoke the API key this request is made with (yard logout)", responses: { 200: jsonRes(Ok), ...errorResponses } });

/** No 0/O or 1/I/L: the code is read off a terminal and typed. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = (): string => {
	const bytes = crypto.getRandomValues(new Uint8Array(8));
	const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
	return `${chars.slice(0, 4)}-${chars.slice(4)}`;
};
const normalCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");

/**
 * `yard server connect`: the device-code flow. The CLI starts a sign-in and shows a
 * code and a link; the person opens `/cli/login?code=…` in a browser where
 * they are signed in and confirms; the CLI, polling with its device token,
 * receives a personal API key named after its machine exactly once.
 */
export function registerCliLoginRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter, secrets } = deps;

	const statusOf = (row: typeof cliLogin.$inferSelect): "pending" | "approved" | "denied" | "expired" =>
		row.deniedAt ? "denied" : row.approvedAt ? "approved" : row.expiresAt < new Date() ? "expired" : "pending";

	const byCode = async (code: string) => {
		const [row] = await db.select().from(cliLogin).where(eq(cliLogin.codeHash, await sha256Hex(normalCode(code))));
		if (!row) throw notFound("not_found");
		return row;
	};

	/**
	 * Sign-ins nobody finished: the row goes, and a key that was approved but never picked up is revoked and its
	 * sealed copy deleted, so it cannot linger.
	 */
	const sweep = async () => {
		const stale = await db.select().from(cliLogin).where(lt(cliLogin.expiresAt, new Date(Date.now() - 5 * 60_000)));
		for (const row of stale) {
			if (row.keyId && !row.pickedUpAt) await db.update(apiKey).set({ revokedAt: new Date() }).where(and(eq(apiKey.id, row.keyId), isNull(apiKey.revokedAt)));
			await secrets.delete("instance", row.id, SECRET_NAME).catch(() => {});
			await db.delete(cliLogin).where(eq(cliLogin.id, row.id));
		}
	};

	v1.openapi(start, async (c) => {
		await limiter.hit(`cli-login:${clientIp(c)}`, { max: 20, windowMs: 3600_000 });
		void sweep().catch(() => {});
		const body = c.req.valid("json");
		const code = newCode();
		const deviceToken = randomToken(32);
		const expiresAt = new Date(Date.now() + LOGIN_TTL_MS);
		await db.insert(cliLogin).values({ codeHash: await sha256Hex(code), deviceTokenHash: await sha256Hex(deviceToken), hostname: body.hostname, scopes: [...new Set(body.scopes)], expiresAt });
		return c.json({ code, deviceToken, verifyUrl: `${env.PUBLIC_WEB_URL}/cli/login?code=${code}`, interval: 2, expiresAt: expiresAt.toISOString() }, 200);
	});

	v1.openapi(poll, async (c) => {
		await limiter.hit(`cli-poll:${clientIp(c)}`, { max: 240, windowMs: 10 * 60_000 });
		const [row] = await db.select().from(cliLogin).where(eq(cliLogin.deviceTokenHash, await sha256Hex(c.req.valid("json").deviceToken)));
		if (!row) throw notFound("not_found");
		const status = statusOf(row);
		if (status !== "approved" || row.pickedUpAt) return c.json({ status: row.pickedUpAt ? "expired" : status }, 200);
		// Picked up once: the row is marked first, so two polls racing cannot both receive the key.
		const [claimed] = await db.update(cliLogin).set({ pickedUpAt: new Date() }).where(and(eq(cliLogin.id, row.id), isNull(cliLogin.pickedUpAt))).returning();
		if (!claimed) return c.json({ status: "expired" as const }, 200);
		const key = await secrets.get("instance", row.id, SECRET_NAME);
		await secrets.delete("instance", row.id, SECRET_NAME);
		if (!key) return c.json({ status: "expired" as const }, 200);
		return c.json({ status: "approved" as const, key, keyId: row.keyId ?? undefined }, 200);
	});

	v1.openapi(show, async (c) => {
		requireAuth(c);
		const row = await byCode(c.req.valid("param").code);
		return c.json({ code: normalCode(c.req.valid("param").code), hostname: row.hostname, scopes: row.scopes as z.infer<typeof CliLoginRequest>["scopes"], status: statusOf(row), expiresAt: row.expiresAt.toISOString() }, 200);
	});

	v1.openapi(approve, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`cli-approve:${auth.user.id}`, { max: 30, windowMs: 3600_000 });
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) !== "pending") throw new RequestError(409, "cli_login_closed", "This sign-in was already answered or has expired. Run `yard server connect` again.");
		const scopes = row.scopes.filter((s) => s !== "admin" || isInstanceAdmin(auth));
		const minted = await deps.mintApiKey({ userId: auth.user.id, name: `yard CLI on ${row.hostname}`, scopes });
		await secrets.put("instance", row.id, SECRET_NAME, minted.secret);
		await audit(deps, c, { actorId: auth.user.id, action: "cli_login.approved", targetKind: "api_key", targetId: minted.id, payload: { hostname: row.hostname, scopes } });
		const [done] = await db.update(cliLogin).set({ approvedAt: new Date(), userId: auth.user.id, keyId: minted.id }).where(and(eq(cliLogin.id, row.id), isNull(cliLogin.approvedAt), isNull(cliLogin.deniedAt))).returning();
		if (!done) {
			await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, minted.id));
			await secrets.delete("instance", row.id, SECRET_NAME);
			throw new RequestError(409, "cli_login_closed", "This sign-in was already answered.");
		}
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(deny, async (c) => {
		requireAuth(c);
		const row = await byCode(c.req.valid("param").code);
		if (statusOf(row) === "pending") await db.update(cliLogin).set({ deniedAt: new Date() }).where(eq(cliLogin.id, row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(logout, async (c) => {
		const auth = requireAuth(c);
		if (!auth.apiKey) throw new RequestError(400, "invalid_request", "Sign out of the app from the app; this signs out the CLI's API key.");
		await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, auth.apiKey.id));
		accessChanged(deps.broker, { userId: auth.user.id });
		return c.json({ ok: true as const }, 200);
	});
}

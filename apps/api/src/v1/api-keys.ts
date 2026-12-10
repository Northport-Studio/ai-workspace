import { createRoute, z } from "@hono/zod-openapi";
import { accessChanged } from "../lib/access-changed.ts";
import { notFound, RequestError } from "@yard/shared";
import { ApiKey, CreateApiKeyBody, CreatedApiKey, Ok, RotateApiKeyBody } from "@yard/shared/contract";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { apiKey, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { type ApiKeyRow, checkOrgKeyRole, hashKey, mintKey } from "../lib/api-keys.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { isInstanceAdmin, requireAuth } from "../middleware/auth.ts";

const tags = ["api-keys"];
const IdParam = z.object({ id: z.string() });
const OrgParam = z.object({ org: z.string() });
const Keys = z.object({ keys: z.array(ApiKey) });

const listMine = createRoute({ method: "get", path: "/me/api-keys", tags, summary: "The caller's personal API keys", responses: { 200: jsonRes(Keys), ...errorResponses } });
const createMine = createRoute({ method: "post", path: "/me/api-keys", tags, summary: "Create a personal API key; the secret is shown once", request: { body: jsonBody(CreateApiKeyBody) }, responses: { 200: jsonRes(CreatedApiKey), ...errorResponses } });
const revokeMine = createRoute({ method: "delete", path: "/me/api-keys/{id}", tags, summary: "Revoke a personal API key", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rotateMine = createRoute({ method: "post", path: "/me/api-keys/{id}/rotate", tags, summary: "Give a personal API key a new secret; the old one works for a grace period", request: { params: IdParam, body: jsonBody(RotateApiKeyBody) }, responses: { 200: jsonRes(CreatedApiKey), ...errorResponses } });
const listOrg = createRoute({ method: "get", path: "/orgs/{org}/api-keys", tags, summary: "The organization's API keys (org admins)", request: { params: OrgParam }, responses: { 200: jsonRes(Keys), ...errorResponses } });
const createOrg = createRoute({ method: "post", path: "/orgs/{org}/api-keys", tags, summary: "Create an organization API key (org admins); the secret is shown once", request: { params: OrgParam, body: jsonBody(CreateApiKeyBody) }, responses: { 200: jsonRes(CreatedApiKey), ...errorResponses } });
const revokeOrg = createRoute({ method: "delete", path: "/orgs/{org}/api-keys/{id}", tags, summary: "Revoke an organization API key (org admins)", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rotateOrg = createRoute({ method: "post", path: "/orgs/{org}/api-keys/{id}/rotate", tags, summary: "Give an organization API key a new secret (org admins)", request: { params: OrgParam.extend({ id: z.string() }), body: jsonBody(RotateApiKeyBody) }, responses: { 200: jsonRes(CreatedApiKey), ...errorResponses } });

/**
 * API keys for scripts, CI and the `yard` CLI. None of these routes can be
 * called with a key (see `keyRefusal`): keys are made and revoked by a person
 * signed in to the app.
 */
export function registerApiKeyRoutes(v1: App, deps: AppDeps): void {
	const { db, limiter } = deps;

	const toDto = (row: ApiKeyRow, creator: { id: string; name: string } | null): z.infer<typeof ApiKey> => ({
		id: row.id,
		kind: row.ownerKind,
		name: row.name,
		prefix: row.prefix,
		scopes: row.scopes as z.infer<typeof ApiKey>["scopes"],
		role: row.role ?? null,
		createdBy: creator,
		createdAt: row.createdAt.toISOString(),
		expiresAt: row.expiresAt?.toISOString() ?? null,
		lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
		lastUsedIp: row.lastUsedIp,
		previousExpiresAt: row.previousExpiresAt && row.previousExpiresAt > new Date() ? row.previousExpiresAt.toISOString() : null,
	});

	const live = (where: ReturnType<typeof and>) =>
		db
			.select({ key: apiKey, creator: { id: user.id, name: user.name } })
			.from(apiKey)
			.leftJoin(user, eq(user.id, apiKey.userId))
			.where(and(where, isNull(apiKey.revokedAt)))
			.orderBy(desc(apiKey.createdAt));

	const expiry = (days: number | undefined) => (days ? new Date(Date.now() + days * 86_400_000) : null);

	/** Mints and stores a key; also used by the CLI sign-in. */
	const mint = async (input: { kind: "user" | "org"; userId: string; orgId: string | null; name: string; scopes: string[]; role: "admin" | "member" | null; expiresAt: Date | null }) => {
		await limiter.hit(`api-key:create:${input.userId}`, { max: 30, windowMs: 3600_000 });
		const { secret, prefix } = mintKey(input.kind);
		const [row] = await db
			.insert(apiKey)
			.values({ ownerKind: input.kind, userId: input.userId, orgId: input.orgId, name: input.name, prefix, tokenHash: await hashKey(secret), scopes: [...new Set(input.scopes)], role: input.role, expiresAt: input.expiresAt })
			.returning();
		return { row: row!, secret };
	};
	// Keys the CLI signs in with expire after 90 days: `yard server connect` again then (Eye of Horus's CLI tokens last a day at most).
	deps.mintApiKey = async (input) => {
		const { row, secret } = await mint({ kind: "user", orgId: null, role: null, expiresAt: new Date(Date.now() + 90 * 86_400_000), ...input });
		return { id: row.id, secret };
	};

	const rotate = async (row: ApiKeyRow, graceHours: number) => {
		const { secret, prefix } = mintKey(row.ownerKind);
		const [next] = await db
			.update(apiKey)
			.set({ tokenHash: await hashKey(secret), prefix, previousTokenHash: graceHours > 0 ? row.tokenHash : null, previousExpiresAt: graceHours > 0 ? new Date(Date.now() + graceHours * 3600_000) : null })
			.where(eq(apiKey.id, row.id))
			.returning();
		return { next: next!, secret };
	};

	const mine = async (userId: string, id: string): Promise<ApiKeyRow> => {
		const [row] = await db.select().from(apiKey).where(and(eq(apiKey.id, id), eq(apiKey.ownerKind, "user"), eq(apiKey.userId, userId), isNull(apiKey.revokedAt)));
		if (!row) throw notFound("not_found");
		return row;
	};
	const ofOrg = async (orgId: string, id: string): Promise<ApiKeyRow> => {
		const [row] = await db.select().from(apiKey).where(and(eq(apiKey.id, id), eq(apiKey.ownerKind, "org"), eq(apiKey.orgId, orgId), isNull(apiKey.revokedAt)));
		if (!row) throw notFound("not_found");
		return row;
	};
	const self = (u: { id: string; name: string }) => ({ id: u.id, name: u.name });

	v1.openapi(listMine, async (c) => {
		const auth = requireAuth(c);
		const rows = await live(and(eq(apiKey.ownerKind, "user"), eq(apiKey.userId, auth.user.id)));
		return c.json({ keys: rows.map((r) => toDto(r.key, r.creator)) }, 200);
	});

	v1.openapi(createMine, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		if (body.scopes.includes("admin") && !isInstanceAdmin(auth)) throw new RequestError(403, "forbidden", "Only instance admins can create keys with the admin scope.");
		const { row, secret } = await mint({ kind: "user", userId: auth.user.id, orgId: null, name: body.name, scopes: body.scopes, role: null, expiresAt: expiry(body.expiresInDays) });
		await audit(deps, c, { actorId: auth.user.id, action: "api_key.created", targetKind: "api_key", targetId: row.id, payload: { name: row.name, scopes: row.scopes } });
		return c.json({ key: toDto(row, self(auth.user)), secret }, 200);
	});

	v1.openapi(revokeMine, async (c) => {
		const auth = requireAuth(c);
		const row = await mine(auth.user.id, c.req.valid("param").id);
		await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, row.id));
		// A shell opened with it (`yard workspace shell`) ends now (`ws/terminal.ts`).
		accessChanged(deps.broker, { userId: row.userId });
		await audit(deps, c, { actorId: auth.user.id, action: "api_key.revoked", targetKind: "api_key", targetId: row.id });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rotateMine, async (c) => {
		const auth = requireAuth(c);
		const row = await mine(auth.user.id, c.req.valid("param").id);
		const { next, secret } = await rotate(row, c.req.valid("json").graceHours);
		await audit(deps, c, { actorId: auth.user.id, action: "api_key.rotated", targetKind: "api_key", targetId: row.id });
		return c.json({ key: toDto(next, self(auth.user)), secret }, 200);
	});

	v1.openapi(listOrg, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const rows = await live(and(eq(apiKey.ownerKind, "org"), eq(apiKey.orgId, scope.org.id)));
		return c.json({ keys: rows.map((r) => toDto(r.key, r.creator)) }, 200);
	});

	v1.openapi(createOrg, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (body.scopes.includes("admin")) throw new RequestError(400, "invalid_request", "Organization keys cannot have the admin scope.");
		checkOrgKeyRole(scope.role, body.role);
		const { row, secret } = await mint({ kind: "org", userId: scope.auth.user.id, orgId: scope.org.id, name: body.name, scopes: body.scopes, role: body.role, expiresAt: expiry(body.expiresInDays) });
		await audit(deps, c, { actorId: scope.auth.user.id, action: "api_key.created", targetKind: "api_key", targetId: row.id, payload: { name: row.name, scopes: row.scopes, org: scope.org.id } });
		return c.json({ key: toDto(row, self(scope.auth.user)), secret }, 200);
	});

	v1.openapi(revokeOrg, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgAdmin(c, params.org);
		const row = await ofOrg(scope.org.id, params.id);
		await db.update(apiKey).set({ revokedAt: new Date() }).where(eq(apiKey.id, row.id));
		accessChanged(deps.broker, { userId: row.userId });
		await audit(deps, c, { actorId: scope.auth.user.id, action: "api_key.revoked", targetKind: "api_key", targetId: row.id });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rotateOrg, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgAdmin(c, params.org);
		const row = await ofOrg(scope.org.id, params.id);
		const { next, secret } = await rotate(row, c.req.valid("json").graceHours);
		const [creator] = await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, next.userId));
		return c.json({ key: toDto(next, creator ?? null), secret }, 200);
	});
}

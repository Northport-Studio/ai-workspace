import { createRoute, z } from "@hono/zod-openapi";
import { randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CreatedHoster, CreateOfficialHosterBody, CreateRunnerBody, Hoster, Ok } from "@yard/shared/contract";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { hoster, org } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { hosterDomain } from "../lib/hoster-domain.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["hosters"];
const OrgParam = z.object({ org: z.string() });
const OrgId = OrgParam.extend({ id: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/hosters", tags, summary: "Hosters this organization can use: its own and the official ones", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ hosters: z.array(Hoster) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/hosters", tags, summary: "Register a hoster for this organization (org admins); the token is shown once", request: { params: OrgParam, body: jsonBody(CreateRunnerBody) }, responses: { 200: jsonRes(CreatedHoster), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/orgs/{org}/hosters/{id}", tags, summary: "Remove an organization's hoster (org admins)", request: { params: OrgId }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rotate = createRoute({ method: "post", path: "/orgs/{org}/hosters/{id}/rotate-token", tags, summary: "Give a hoster a new token; the old one stops working (org admins)", request: { params: OrgId }, responses: { 200: jsonRes(CreatedHoster), ...errorResponses } });
const reset = createRoute({ method: "post", path: "/orgs/{org}/hosters/{id}/reset-device", tags, summary: "Forget the hoster's machine; the next one to connect is pinned (org admins)", request: { params: OrgId }, responses: { 200: jsonRes(Hoster), ...errorResponses } });
const adminList = createRoute({ method: "get", path: "/admin/hosters", tags, summary: "Every hoster, official and organizations' (instance admins)", responses: { 200: jsonRes(z.object({ hosters: z.array(Hoster.extend({ org: z.object({ id: z.string(), name: z.string() }).nullable() })) })), ...errorResponses } });

const AdminId = z.object({ id: z.string() });
const adminCreate = createRoute({ method: "post", path: "/admin/hosters", tags, summary: "Register an official hoster for a domain every organization can use (instance admins); the token is shown once", request: { body: jsonBody(CreateOfficialHosterBody) }, responses: { 200: jsonRes(CreatedHoster), ...errorResponses } });
const adminRotate = createRoute({ method: "post", path: "/admin/hosters/{id}/rotate-token", tags, summary: "Give an official hoster a new token; the old one stops working (instance admins)", request: { params: AdminId }, responses: { 200: jsonRes(CreatedHoster), ...errorResponses } });
const adminReset = createRoute({ method: "post", path: "/admin/hosters/{id}/reset-device", tags, summary: "Forget an official hoster's machine; the next one to connect is pinned (instance admins)", request: { params: AdminId }, responses: { 200: jsonRes(Hoster), ...errorResponses } });
const adminRemove = createRoute({ method: "delete", path: "/admin/hosters/{id}", tags, summary: "Remove an official hoster (instance admins)", request: { params: AdminId }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/**
 * Hosters, the first slice (hoster.md, Order of work 1): registering one,
 * its token, its machine. Apps, builds and previews come next.
 */
export function registerHosterRoutes(v1: App, deps: AppDeps): void {
	const { db, env } = deps;
	type Row = typeof hoster.$inferSelect;

	const toDto = (row: Row): z.infer<typeof Hoster> => ({
		id: row.id,
		name: row.name,
		kind: row.scope,
		online: deps.hosters.isOnline(row.id),
		domain: row.domain,
		tls: row.tlsMode,
		version: row.version,
		hostname: row.deviceHostname ?? row.capabilities?.hostname ?? null,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		device: row.devicePublicKey ? "pinned" : "unpinned",
		createdAt: row.createdAt.toISOString(),
	});
	const command = (token: string, domain?: string | null) => `yard hoster up --api ${env.PUBLIC_API_URL} --token ${token} --domain ${domain ?? "<your-domain>"}`;

	// Scoped to `org` rows: an official hoster is simply not found here, so org admins cannot touch it.
	const ofOrg = async (orgId: string, id: string) => {
		const [row] = await db.select().from(hoster).where(and(eq(hoster.id, id), eq(hoster.orgId, orgId), eq(hoster.scope, "org")));
		if (!row) throw new RequestError(404, "not_found");
		return row;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db.select().from(hoster).where(or(eq(hoster.orgId, scope.org.id), eq(hoster.scope, "official"))).orderBy(hoster.scope, hoster.createdAt);
		return c.json({ hosters: rows.map(toDto) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const { name } = c.req.valid("json");
		const [clash] = await db.select({ id: hoster.id }).from(hoster).where(and(eq(hoster.orgId, scope.org.id), eq(hoster.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "A hoster with this name already exists.");
		const token = `yhs_${randomToken(32)}`;
		const [row] = await db.insert(hoster).values({ scope: "org", orgId: scope.org.id, name, tokenHash: await sha256Hex(token), createdBy: scope.auth.user.id }).returning();
		return c.json({ hoster: toDto(row!), token, command: command(token) }, 200);
	});

	v1.openapi(remove, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const row = await ofOrg(scope.org.id, id);
		await db.delete(hoster).where(eq(hoster.id, row.id));
		deps.hosters.disconnect(row.id, "hoster removed");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rotate, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const row = await ofOrg(scope.org.id, id);
		const token = `yhs_${randomToken(32)}`;
		const [next] = await db.update(hoster).set({ tokenHash: await sha256Hex(token) }).where(eq(hoster.id, row.id)).returning();
		deps.hosters.disconnect(row.id, "token rotated");
		return c.json({ hoster: toDto(next!), token, command: command(token) }, 200);
	});

	v1.openapi(reset, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const row = await ofOrg(scope.org.id, id);
		const [next] = await db.update(hoster).set({ devicePublicKey: null, deviceMachineIdHash: null, deviceHostname: null, devicePinnedAt: null }).where(eq(hoster.id, row.id)).returning();
		await audit(deps, c, { actorId: scope.auth.user.id, action: "hoster.device_reset", targetKind: "hoster", targetId: row.id });
		return c.json(toDto(next!), 200);
	});

	v1.openapi(adminList, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select({ h: hoster, orgName: org.name }).from(hoster).leftJoin(org, eq(org.id, hoster.orgId));
		return c.json({ hosters: rows.map(({ h, orgName }) => ({ ...toDto(h), org: h.orgId ? { id: h.orgId, name: orgName ?? "" } : null })) }, 200);
	});

	const official = async (id: string) => {
		const [row] = await db.select().from(hoster).where(and(eq(hoster.id, id), eq(hoster.scope, "official")));
		if (!row) throw new RequestError(404, "not_found");
		return row;
	};

	v1.openapi(adminCreate, async (c) => {
		const auth = requireInstanceAdmin(c);
		const body = c.req.valid("json");
		const domain = hosterDomain(env, body.domain);
		if (!domain) throw new RequestError(400, "invalid_domain", "Use a domain of its own, not this app's domain or a parent of it.");
		const [nameClash] = await db.select({ id: hoster.id }).from(hoster).where(and(isNull(hoster.orgId), eq(hoster.name, body.name)));
		if (nameClash) throw new RequestError(409, "name_taken", "An official hoster with this name already exists.");
		const [domainClash] = await db.select({ id: hoster.id }).from(hoster).where(sql`lower(${hoster.domain}) = ${domain}`);
		if (domainClash) throw new RequestError(409, "domain_taken", "Another hoster already serves this domain.");
		const token = `yhs_${randomToken(32)}`;
		const [row] = await db.insert(hoster).values({ scope: "official", orgId: null, name: body.name, domain, tokenHash: await sha256Hex(token), createdBy: auth.user.id }).returning();
		await audit(deps, c, { actorId: auth.user.id, action: "hoster.official_created", targetKind: "hoster", targetId: row!.id, payload: { name: body.name, domain } });
		return c.json({ hoster: toDto(row!), token, command: command(token, domain) }, 200);
	});

	v1.openapi(adminRotate, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await official(c.req.valid("param").id);
		const token = `yhs_${randomToken(32)}`;
		const [next] = await db.update(hoster).set({ tokenHash: await sha256Hex(token) }).where(eq(hoster.id, row.id)).returning();
		deps.hosters.disconnect(row.id, "token rotated");
		await audit(deps, c, { actorId: auth.user.id, action: "hoster.token_rotated", targetKind: "hoster", targetId: row.id });
		return c.json({ hoster: toDto(next!), token, command: command(token, row.domain) }, 200);
	});

	v1.openapi(adminReset, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await official(c.req.valid("param").id);
		const [next] = await db.update(hoster).set({ devicePublicKey: null, deviceMachineIdHash: null, deviceHostname: null, devicePinnedAt: null }).where(eq(hoster.id, row.id)).returning();
		await audit(deps, c, { actorId: auth.user.id, action: "hoster.device_reset", targetKind: "hoster", targetId: row.id });
		return c.json(toDto(next!), 200);
	});

	v1.openapi(adminRemove, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await official(c.req.valid("param").id);
		await db.delete(hoster).where(eq(hoster.id, row.id));
		deps.hosters.disconnect(row.id, "hoster removed");
		await audit(deps, c, { actorId: auth.user.id, action: "hoster.removed", targetKind: "hoster", targetId: row.id, payload: { name: row.name, domain: row.domain } });
		return c.json({ ok: true as const }, 200);
	});
}

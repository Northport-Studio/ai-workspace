import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, RequestError, slugify } from "@yard/shared";
import { CreateOrgBody, Member, Ok, Org, PrivateContentCheck, SetPrivateContentBody, UpdateMemberBody, UpdateOrgBody } from "@yard/shared/contract";
import { and, count, eq, inArray, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import type { Db } from "../db/client.ts";
import { org, orgMember, runner, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { toMember, toOrg } from "../lib/dto.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { checkPrivateContent } from "../lib/private-content.ts";
import { requireOrgAdmin, requireOrgMember, requireOrgOwner } from "../lib/scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["orgs"];
const OrgParam = z.object({ org: z.string().openapi({ description: "Organization id or slug" }) });
const MemberParam = OrgParam.extend({ userId: z.string() });

/** Names that would collide with app routes. */
const RESERVED_SLUGS = new Set(["signin", "signup", "verify", "invite", "setup", "account", "design-system", "docs", "api", "admin", "new", "settings", "share"]);

const list = createRoute({ method: "get", path: "/orgs", tags, summary: "Organizations the caller belongs to", responses: { 200: jsonRes(z.object({ orgs: z.array(Org) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs", tags, summary: "Create an organization", request: { body: jsonBody(CreateOrgBody) }, responses: { 200: jsonRes(Org), ...errorResponses } });
const get = createRoute({ method: "get", path: "/orgs/{org}", tags, summary: "One organization", request: { params: OrgParam }, responses: { 200: jsonRes(Org), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/orgs/{org}", tags, summary: "Update organization settings", request: { params: OrgParam, body: jsonBody(UpdateOrgBody) }, responses: { 200: jsonRes(Org), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/orgs/{org}", tags, summary: "Delete an organization", request: { params: OrgParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const privateCheck = createRoute({ method: "get", path: "/orgs/{org}/private", tags, summary: "Whether private content can be turned on", request: { params: OrgParam }, responses: { 200: jsonRes(PrivateContentCheck), ...errorResponses } });
const setPrivate = createRoute({ method: "put", path: "/orgs/{org}/private", tags, summary: "Turn private content on or off", request: { params: OrgParam, body: jsonBody(SetPrivateContentBody) }, responses: { 200: jsonRes(Org), ...errorResponses } });
const members = createRoute({ method: "get", path: "/orgs/{org}/members", tags, summary: "Members of an organization", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ members: z.array(Member) })), ...errorResponses } });
const updateMember = createRoute({ method: "patch", path: "/orgs/{org}/members/{userId}", tags, summary: "Change a member's role", request: { params: MemberParam, body: jsonBody(UpdateMemberBody) }, responses: { 200: jsonRes(Member), ...errorResponses } });
const removeMember = createRoute({ method: "delete", path: "/orgs/{org}/members/{userId}", tags, summary: "Remove a member, or leave", request: { params: MemberParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

async function memberCount(db: Db, orgId: string): Promise<number> {
	const [row] = await db.select({ n: count() }).from(orgMember).where(eq(orgMember.orgId, orgId));
	return row?.n ?? 0;
}

async function ownerCount(db: Db, orgId: string): Promise<number> {
	const [row] = await db.select({ n: count() }).from(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.role, "owner")));
	return row?.n ?? 0;
}

async function slugTaken(db: Db, slug: string, exceptOrgId?: string): Promise<boolean> {
	const where = exceptOrgId ? and(eq(org.slug, slug), ne(org.id, exceptOrgId)) : eq(org.slug, slug);
	const [row] = await db.select({ id: org.id }).from(org).where(where);
	return !!row;
}

async function freeSlug(db: Db, base: string): Promise<string> {
	const root = slugify(base, 34) || "org";
	for (let i = 0; i < 50; i++) {
		const candidate = i === 0 ? root : `${root}-${i + 1}`;
		if (!RESERVED_SLUGS.has(candidate) && !(await slugTaken(db, candidate))) return candidate;
	}
	return `${root}-${Date.now().toString(36)}`;
}

export function registerOrgRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const auth = requireAuth(c);
		const rows = await db.select({ org, role: orgMember.role }).from(orgMember).innerJoin(org, eq(org.id, orgMember.orgId)).where(eq(orgMember.userId, auth.user.id)).orderBy(org.createdAt);
		const orgs = await Promise.all(rows.map(async (r) => toOrg(r.org, r.role, await memberCount(db, r.org.id))));
		return c.json({ orgs }, 200);
	});

	v1.openapi(create, async (c) => {
		const auth = requireAuth(c);
		const body = c.req.valid("json");
		let slug: string;
		if (body.slug) {
			if (RESERVED_SLUGS.has(body.slug) || (await slugTaken(db, body.slug))) throw new RequestError(409, "slug_taken", "That URL is already in use.");
			slug = body.slug;
		} else {
			slug = await freeSlug(db, body.name);
		}
		const [row] = await db.insert(org).values({ name: body.name, slug, createdBy: auth.user.id }).returning();
		await db.insert(orgMember).values({ orgId: row!.id, userId: auth.user.id, role: "owner" });
		return c.json(toOrg(row!, "owner", 1), 200);
	});

	v1.openapi(get, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(toOrg(scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(update, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (body.slug && body.slug !== scope.org.slug && (RESERVED_SLUGS.has(body.slug) || (await slugTaken(db, body.slug, scope.org.id)))) {
			throw new RequestError(409, "slug_taken", "That URL is already in use.");
		}
		// Nothing that can be changed here (an old client sending a field that moved elsewhere): nothing to do.
		if (Object.keys(body).length === 0) return c.json(toOrg(scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
		const [row] = await db.update(org).set(body).where(eq(org.id, scope.org.id)).returning();
		return c.json(toOrg(row ?? scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		await db.delete(org).where(eq(org.id, scope.org.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(privateCheck, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		return c.json(await checkPrivateContent(db, deps.storage, scope.org.id), 200);
	});

	v1.openapi(setPrivate, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const { enabled } = c.req.valid("json");
		if (enabled && !scope.org.privateContent) {
			const check = await checkPrivateContent(db, deps.storage, scope.org.id);
			if (!check.ok) throw new RequestError(409, check.reason!, check.message!);
		}
		const [row] = await db.update(org).set({ privateContent: enabled }).where(eq(org.id, scope.org.id)).returning();
		return c.json(toOrg(row ?? scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select({ userId: user.id, name: user.name, email: user.email, role: orgMember.role, createdAt: orgMember.createdAt })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, scope.org.id))
			.orderBy(orgMember.createdAt);
		return c.json({ members: rows.map(toMember) }, 200);
	});

	v1.openapi(updateMember, async (c) => {
		const { org: orgRef, userId } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const { role } = c.req.valid("json");
		const [target] = await db.select().from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!target) throw new RequestError(404, "member_not_found");
		// Only owners hand out or take away ownership.
		if ((role === "owner" || target.role === "owner") && scope.role !== "owner") throw new RequestError(403, "forbidden", "Only an owner can change ownership.");
		if (target.role === "owner" && role !== "owner" && (await ownerCount(db, scope.org.id)) <= 1) {
			throw new RequestError(409, "last_owner", "An organization needs at least one owner.");
		}
		await db.update(orgMember).set({ role }).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		const [row] = await db
			.select({ userId: user.id, name: user.name, email: user.email, role: orgMember.role, createdAt: orgMember.createdAt })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		return c.json(toMember(row!), 200);
	});

	v1.openapi(removeMember, async (c) => {
		const { org: orgRef, userId } = c.req.valid("param");
		const scope = await requireOrgMember(c, orgRef);
		const leaving = userId === scope.auth.user.id;
		if (!leaving && !isOrgAdmin(scope.role)) throw new RequestError(403, "forbidden");
		const [target] = await db.select().from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!target) throw new RequestError(404, "member_not_found");
		if (target.role === "owner") {
			if (!leaving) throw new RequestError(403, "forbidden", "An owner cannot be removed.");
			if ((await ownerCount(db, scope.org.id)) <= 1) throw new RequestError(409, "last_owner", "Transfer ownership before leaving.");
		}
		if (!leaving && target.role === "admin" && scope.role !== "owner") throw new RequestError(403, "forbidden", "Only an owner can remove an admin.");
		await db.delete(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		// What the person hosts on their personal runners stays out of reach of everyone else (they are capped to viewing), so
		// it is archived: that uploads a final copy, and an admin can put it back on another runner.
		const theirs = (await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "personal"), eq(runner.ownerId, userId)))).map((r) => r.id);
		if (theirs.length) {
			for (const ws of await db.select().from(workspace).where(and(eq(workspace.orgId, scope.org.id), ne(workspace.status, "archived"), inArray(workspace.runnerId, theirs)))) {
				await deps.workspaces.archive(ws).catch((err) => console.error(JSON.stringify({ tag: "member_left_archive_failed", workspaceId: ws.id, error: String(err) })));
			}
		}
		return c.json({ ok: true as const }, 200);
	});
}

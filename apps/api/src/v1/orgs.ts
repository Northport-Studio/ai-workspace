import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, RequestError, slugify } from "@yard/shared";
import { CreateOrgBody, DeleteOrgBody, Member, Ok, Org, TransferOrgBody, UpdateMemberBody, UpdateOrgBody } from "@yard/shared/contract";
import { and, count, eq, inArray, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged } from "../lib/access-changed.ts";
import type { Db } from "../db/client.ts";
import { org, orgMember, runner, user, workspace, workspaceMember } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { toMember, toOrg } from "../lib/dto.ts";
import { revokeOrgShares } from "./doc-shares.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { findByPreviousSlug, requireOrgAdmin, requireOrgMember, requireOrgOwner, type OrgScope } from "../lib/scope.ts";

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
const remove = createRoute({ method: "delete", path: "/orgs/{org}", tags, summary: "Delete an organization (its slug typed back)", request: { params: OrgParam, body: { content: { "application/json": { schema: DeleteOrgBody } }, required: false } }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const transfer = createRoute({ method: "post", path: "/orgs/{org}/transfer", tags, summary: "Hand the organization to another member", request: { params: OrgParam, body: jsonBody(TransferOrgBody) }, responses: { 200: jsonRes(Org), ...errorResponses } });
const members = createRoute({ method: "get", path: "/orgs/{org}/members", tags, summary: "Members of an organization", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ members: z.array(Member) })), ...errorResponses } });
const updateMember = createRoute({ method: "patch", path: "/orgs/{org}/members/{userId}", tags, summary: "Change a member's role", request: { params: MemberParam, body: jsonBody(UpdateMemberBody) }, responses: { 200: jsonRes(Member), ...errorResponses } });
const removeMember = createRoute({ method: "delete", path: "/orgs/{org}/members/{userId}", tags, summary: "Remove a member, or leave", request: { params: MemberParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Seats: guests are free and not counted. */
async function memberCount(db: Db, orgId: string): Promise<number> {
	const [row] = await db.select({ n: count() }).from(orgMember).where(and(eq(orgMember.orgId, orgId), ne(orgMember.role, "guest")));
	return row?.n ?? 0;
}

/** How many slugs an org remembers after renames. */
const PREVIOUS_SLUGS = 10;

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
		// Every org's member count in one query, not one per org.
		const ids = rows.map((r) => r.org.id);
		const counts = new Map(ids.length ? (await db.select({ orgId: orgMember.orgId, n: count() }).from(orgMember).where(and(inArray(orgMember.orgId, ids), ne(orgMember.role, "guest"))).groupBy(orgMember.orgId)).map((r) => [r.orgId, r.n]) : []);
		const orgs = rows.map((r) => toOrg(r.org, r.role, counts.get(r.org.id) ?? 0));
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
		const ref = c.req.valid("param").org;
		let scope: Pick<OrgScope, "org" | "role">;
		try {
			scope = await requireOrgMember(c, ref);
		} catch (err) {
			// A slug from before a rename still finds the org (for its members): the answer carries the current slug.
			const moved = err instanceof RequestError && err.status === 404 && !requireAuth(c).apiKey ? await findByPreviousSlug(db, requireAuth(c).user.id, ref) : null;
			if (!moved) throw err;
			scope = moved;
		}
		return c.json(toOrg(scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(update, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (body.slug && body.slug !== scope.org.slug && (RESERVED_SLUGS.has(body.slug) || (await slugTaken(db, body.slug, scope.org.id)))) {
			throw new RequestError(409, "slug_taken", "That URL is already in use.");
		}
		if (body.timeZone !== undefined && body.timeZone !== scope.org.timeZone && scope.role !== "owner") throw new RequestError(403, "forbidden", "Only an owner can change the time zone.");
		if (body.startMembersIn) {
			const [ws] = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.id, body.startMembersIn), eq(workspace.orgId, scope.org.id)));
			if (!ws) throw new RequestError(404, "workspace_not_found");
		}
		// Nothing that can be changed here (an old client sending a field that moved elsewhere): nothing to do.
		if (Object.keys(body).length === 0) return c.json(toOrg(scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
		const set: Partial<typeof org.$inferInsert> = { ...body };
		// A rename keeps the old slug so links and bookmarks still find the org.
		if (body.slug && body.slug !== scope.org.slug) set.slugPrevious = [scope.org.slug, ...scope.org.slugPrevious.filter((s) => s !== scope.org.slug && s !== body.slug)].slice(0, PREVIOUS_SLUGS);
		const [row] = await db.update(org).set(set).where(eq(org.id, scope.org.id)).returning();
		// Turning public links to docs off ends every one of them now; turning it on again does not bring them back.
		if (body.allowPublicDocLinks === false && scope.org.allowPublicDocLinks) {
			const ended = await revokeOrgShares(deps, scope.org.id);
			await audit(deps, c, { actorId: scope.auth.user.id, action: "doc_share.disabled", targetKind: "org", targetId: scope.org.id, payload: { ended } });
		}
		return c.json(toOrg(row ?? scope.org, scope.role, await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		// Checked after the owner check, so a refusal never depends on the body.
		if ((c.req.valid("json")?.confirm ?? "").trim().toLowerCase() !== scope.org.slug) throw new RequestError(400, "confirm_mismatch", `Type ${scope.org.slug} to delete the organization.`);
		const gone = await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.orgId, scope.org.id));
		await db.delete(org).where(eq(org.id, scope.org.id));
		// What was open in its workspaces (shells, live channels) ends: nobody has access to them any more.
		accessChanged(deps.broker, { orgId: scope.org.id });
		for (const ws of gone) accessChanged(deps.broker, { workspaceId: ws.id });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(transfer, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		const { userId } = c.req.valid("json");
		if (userId === scope.auth.user.id) throw new RequestError(400, "invalid_request", "You already own it.");
		const [target] = await db.select().from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!target) throw new RequestError(404, "member_not_found");
		if (target.role === "guest") throw new RequestError(409, "guest_owner", "Make the guest a member before handing them the org.");
		await db.transaction(async (tx) => {
			await tx.update(orgMember).set({ role: "owner" }).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
			await tx.update(orgMember).set({ role: "admin" }).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, scope.auth.user.id)));
		});
		await audit(deps, c, { actorId: scope.auth.user.id, action: "org.transferred", targetKind: "org", targetId: scope.org.id, payload: { to: userId } });
		accessChanged(deps.broker, { userId, orgId: scope.org.id });
		accessChanged(deps.broker, { userId: scope.auth.user.id, orgId: scope.org.id });
		return c.json(toOrg(scope.org, "admin", await memberCount(db, scope.org.id)), 200);
	});

	v1.openapi(members, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select({ userId: user.id, name: user.name, email: user.email, role: orgMember.role, createdAt: orgMember.createdAt })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, scope.org.id))
			.orderBy(orgMember.createdAt);
		// A guest sees the people who run the org and the ones they share a project with, not the whole roster.
		if (scope.role === "guest") {
			const mine = db.select({ id: workspaceMember.workspaceId }).from(workspaceMember).where(eq(workspaceMember.userId, scope.auth.user.id));
			const near = new Set((await db.select({ userId: workspaceMember.userId }).from(workspaceMember).where(inArray(workspaceMember.workspaceId, mine))).map((r) => r.userId));
			return c.json({ members: rows.filter((r) => r.userId === scope.auth.user.id || isOrgAdmin(r.role) || near.has(r.userId)).map(toMember) }, 200);
		}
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

		accessChanged(deps.broker, { userId, orgId: scope.org.id });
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

		accessChanged(deps.broker, { userId, orgId: scope.org.id });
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

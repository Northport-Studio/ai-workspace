import { isOrgAdmin, notFound, RequestError, type OrgRole } from "@yard/shared";
import { and, eq, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import type { AuthContext } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { org, orgMember } from "../db/schema/index.ts";
import { requireAuth } from "../middleware/auth.ts";
import { roleThroughKey } from "./api-keys.ts";
import { requireFeatureOn } from "./features.ts";

export type OrgRow = typeof org.$inferSelect;

export interface OrgScope {
	auth: AuthContext;
	org: OrgRow;
	role: OrgRole;
}

/** Membership lookup by org id or slug. Returns null when the user is not a member (or the org does not exist). */
export async function findMembership(db: Db, userId: string, orgRef: string): Promise<{ org: OrgRow; role: OrgRole } | null> {
	const [row] = await db
		.select({ org, role: orgMember.role })
		.from(org)
		.innerJoin(orgMember, and(eq(orgMember.orgId, org.id), eq(orgMember.userId, userId)))
		.where(or(eq(org.id, orgRef), eq(org.slug, orgRef)));
	return row ?? null;
}

/** The org an old slug pointed to before a rename, if the caller belongs to it. */
export async function findByPreviousSlug(db: Db, userId: string, slug: string): Promise<{ org: OrgRow; role: OrgRole } | null> {
	const [row] = await db
		.select({ org, role: orgMember.role })
		.from(org)
		.innerJoin(orgMember, and(eq(orgMember.orgId, org.id), eq(orgMember.userId, userId)))
		.where(sql`${org.slugPrevious} @> ${JSON.stringify([slug])}::jsonb`)
		.limit(1);
	return row ?? null;
}

/**
 * The caller must belong to the org. A non-member gets 404, the same as a
 * missing org, so org names and ids cannot be probed.
 */
export async function requireOrgMember(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const auth = requireAuth(c);
	const found = await findMembership(c.get("deps").db, auth.user.id, orgRef);
	const role = found && roleThroughKey(auth.apiKey, found.org.id, found.role);
	if (!found || !role) throw notFound("org_not_found");
	// An org route of a feature (`/orgs/{org}/doc-shares`) goes with the org's and the person's installs.
	await requireFeatureOn(c, { orgId: found.org.id, workspaceId: "", userId: auth.user.id });
	return { auth, org: found.org, role };
}

/** The caller may change things at the org level (create a workspace, connect a repository): anyone but a viewer. */
export async function requireOrgEditor(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (scope.role === "viewer") throw new RequestError(403, "forbidden", "Viewers can look at everything but not change it.");
	if (scope.role === "guest") throw new RequestError(403, "forbidden", "Guests work only in the projects shared with them.");
	return scope;
}

export async function requireOrgAdmin(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (!isOrgAdmin(scope.role)) throw new RequestError(403, "forbidden", "Only org admins can do this.");
	return scope;
}

export async function requireOrgOwner(c: Context<AppEnv>, orgRef: string): Promise<OrgScope> {
	const scope = await requireOrgMember(c, orgRef);
	if (scope.role !== "owner") throw new RequestError(403, "forbidden", "Only the org owner can do this.");
	return scope;
}

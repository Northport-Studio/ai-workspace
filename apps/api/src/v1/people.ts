import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { People } from "@yard/shared/contract";
import { and, eq, inArray, max } from "drizzle-orm";
import type { App } from "../app.ts";
import { orgMember, session, user, workspace, workspaceMember } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";

const tags = ["orgs"];
const OrgParam = z.object({ org: z.string().openapi({ description: "Organization id or slug" }) });

const people = createRoute({ method: "get", path: "/orgs/{org}/people", tags, summary: "Everyone in an organization, with their projects (the People page)", request: { params: OrgParam }, responses: { 200: jsonRes(People), ...errorResponses } });

export function registerPeopleRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(people, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		// A guest sees the people of their own projects through the members list, not the org's roster.
		if (scope.role === "guest") throw new RequestError(403, "forbidden", "Guests see only the projects shared with them.");
		const rows = await db
			.select({ userId: user.id, name: user.name, email: user.email, role: orgMember.role, createdAt: orgMember.createdAt })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, scope.org.id))
			.orderBy(orgMember.createdAt);
		const ids = rows.map((r) => r.userId);
		const seen = new Map(
			ids.length ? (await db.select({ userId: session.userId, at: max(session.lastSeenAt) }).from(session).where(inArray(session.userId, ids)).groupBy(session.userId)).map((r) => [r.userId, r.at]) : [],
		);
		const grants = ids.length
			? await db
					.select({ userId: workspaceMember.userId, id: workspace.id, name: workspace.name, role: workspaceMember.role })
					.from(workspaceMember)
					.innerJoin(workspace, eq(workspace.id, workspaceMember.workspaceId))
					.where(and(eq(workspace.orgId, scope.org.id), inArray(workspaceMember.userId, ids)))
					.orderBy(workspace.name)
			: [];
		const byUser = new Map<string, { id: string; name: string; role: "editor" | "viewer" }[]>();
		for (const g of grants) byUser.set(g.userId, [...(byUser.get(g.userId) ?? []), { id: g.id, name: g.name, role: g.role }]);
		const list = rows.map((r) => ({
			userId: r.userId,
			name: r.name,
			email: r.email,
			role: r.role,
			joinedAt: r.createdAt.toISOString(),
			lastActiveAt: seen.get(r.userId) ? new Date(seen.get(r.userId)!).toISOString() : null,
			projects: byUser.get(r.userId) ?? [],
		}));
		const guests = list.filter((p) => p.role === "guest").length;
		return c.json({ people: list, seats: list.length - guests, guests }, 200);
	});
}

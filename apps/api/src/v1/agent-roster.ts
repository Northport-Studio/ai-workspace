import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AgentRoster, type AgentRosterEntry } from "@yard/shared/contract";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { agentAccount, agentAccountWorkspace, orgMember, user, workspace, workspaceAgent } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { monthSpend, overCap } from "../lib/agent-usage.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";

const tags = ["agent accounts"];
const OrgParam = z.object({ org: z.string().openapi({ description: "Organization id or slug" }) });

const roster = createRoute({
	method: "get",
	path: "/orgs/{org}/agent-roster",
	tags,
	summary: "The org's agents page: every member's agent accounts (no credentials) with this month's spend and the projects each is pinned to, and the crew presets by project",
	request: { params: OrgParam },
	responses: { 200: jsonRes(AgentRoster), ...errorResponses },
});

export function registerAgentRosterRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(roster, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		if (scope.role === "guest") throw new RequestError(403, "forbidden", "Guests see only the projects shared with them.");
		// Members' accounts only: a guest's own accounts are theirs, not the org's.
		const rows = await db
			.select({ account: agentAccount, ownerName: user.name })
			.from(agentAccount)
			.innerJoin(orgMember, and(eq(orgMember.userId, agentAccount.userId), eq(orgMember.orgId, scope.org.id), ne(orgMember.role, "guest")))
			.innerJoin(user, eq(user.id, agentAccount.userId))
			.orderBy(agentAccount.provider, user.name, agentAccount.createdAt);
		const ids = rows.map((r) => r.account.id);
		const [spent, pins] = await Promise.all([
			monthSpend(db, ids),
			ids.length
				? db
						.select({ accountId: agentAccountWorkspace.accountId, id: workspace.id, name: workspace.name })
						.from(agentAccountWorkspace)
						.innerJoin(workspace, eq(workspace.id, agentAccountWorkspace.workspaceId))
						.where(and(inArray(agentAccountWorkspace.accountId, ids), eq(workspace.orgId, scope.org.id)))
						.orderBy(workspace.name)
				: [],
		]);
		const pinned = new Map<string, { id: string; name: string }[]>();
		for (const p of pins) pinned.set(p.accountId, [...(pinned.get(p.accountId) ?? []), { id: p.id, name: p.name }]);
		const accounts: AgentRosterEntry[] = rows.map(({ account: a, ownerName }) => {
			const month = spent.get(a.id) ?? 0;
			return {
				id: a.id,
				provider: a.provider,
				label: a.label,
				status: a.status,
				owner: { userId: a.userId, name: ownerName },
				isDefault: a.isActive,
				monthlyCapCents: a.monthlyCapCents ?? null,
				monthSpentCents: month,
				overCap: overCap(a, month),
				projects: pinned.get(a.id) ?? [],
			};
		});
		const crew = await db
			.select({ name: workspaceAgent.name, provider: workspaceAgent.provider, model: workspaceAgent.model, id: workspace.id, project: workspace.name })
			.from(workspaceAgent)
			.innerJoin(workspace, eq(workspace.id, workspaceAgent.workspaceId))
			.where(and(eq(workspace.orgId, scope.org.id), ne(workspace.status, "archived")))
			.orderBy(workspaceAgent.provider, workspaceAgent.name, workspace.name);
		const presets = new Map<string, AgentRoster["presets"][number]>();
		for (const r of crew) {
			const key = `${r.provider}\u0000${r.model ?? ""}\u0000${r.name}`;
			const p = presets.get(key) ?? { name: r.name, provider: r.provider, model: r.model, projects: [] };
			if (!p.projects.some((x) => x.id === r.id)) p.projects.push({ id: r.id, name: r.project });
			presets.set(key, p);
		}
		return c.json({ accounts, presets: [...presets.values()] }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { type OrgRole } from "@yard/shared";
import { OrgHome, ProjectOrder, ProjectOrderBody, type OrgHomeProject } from "@yard/shared/contract";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { agent, automation, integration, item, machine, object, orgMember, project, run } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { countsFor } from "../lib/counts.ts";
import { visibleProjects } from "../lib/object-search.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";

import { requireOrgEditor, requireOrgMember } from "../lib/scope.ts";

const tags = ["projects"];
const OrgParam = z.object({ org: z.string() });

const home = createRoute({
	method: "get",
	path: "/orgs/{org}/home",
	tags,
	summary: "The org home in one call: project cards with counts, the org-wide tiles, agents, next runs, machines and recent activity (only projects the caller can open)",
	request: { params: OrgParam },
	responses: { 200: jsonRes(OrgHome), ...errorResponses },
});

const order = createRoute({
	method: "patch",
	path: "/orgs/{org}/projects/order",
	tags,
	summary: "Reorder the org home's project cards: the ids given come first, in that order",
	request: { params: OrgParam, body: jsonBody(ProjectOrderBody) },
	responses: { 200: jsonRes(ProjectOrder), ...errorResponses },
});

/**
 * A guest sees only the projects granted to them and none of the org-wide tiles. There is no guest org role yet (the
 * People step adds it); until then an org viewer with no project open to the whole org reads as one.
 */
export function isGuestView(role: OrgRole, grantedOnly: boolean): boolean {
	return (role as string) === "guest" || (role === "viewer" && grantedOnly);
}

const ITEM_WAITS = ["needs_you"] as const;

/** The org home (plan O, O2). */
export function registerOrgHomeRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(home, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const orgId = scope.org.id;
		const caller = { orgId, userId: scope.auth.user.id, orgRole: scope.role };
		const visible = await visibleProjects(db, caller);
		const ids = [...visible.keys()];
		const rows = ids.length ? await db.select().from(project).where(and(inArray(project.id, ids), ne(project.status, "archived"))).orderBy(asc(project.position), asc(project.createdAt)) : [];
		// Granted only: not one of them is open to the whole org, so all the caller has are their own grants.
		const grantedOnly = rows.length > 0 && rows.every((r) => r.orgAccess === "none");
		const guest = isGuestView(scope.role, grantedOnly);

		const machineIds = [...new Set(rows.map((r) => r.runnerId).filter((id): id is string => !!id))];
		const orgMachines = await db.select().from(machine).where(eq(machine.orgId, orgId)).orderBy(asc(machine.name));
		const projectMachines = machineIds.length ? await db.select().from(machine).where(inArray(machine.id, machineIds)) : [];
		const byId = new Map([...orgMachines, ...projectMachines].map((m) => [m.id, m]));
		const nameOf = (m: typeof machine.$inferSelect) => m.displayName ?? m.name;

		const perProject = async <T extends { projectId: string | null; n: number }>(q: Promise<T[]>) => new Map((await q).map((r) => [r.projectId, Number(r.n)]));
		const today = new Date();
		today.setUTCHours(0, 0, 0, 0);
		const [open, waits, docs, runsToday, running] = ids.length
			? await Promise.all([
					perProject(db.select({ projectId: item.projectId, n: count() }).from(item).where(and(inArray(item.projectId, ids), isNull(item.deletedAt), ne(item.derivedStatus, "done"))).groupBy(item.projectId)),
					perProject(db.select({ projectId: item.projectId, n: count() }).from(item).where(and(inArray(item.projectId, ids), isNull(item.deletedAt), inArray(item.derivedStatus, [...ITEM_WAITS]))).groupBy(item.projectId)),
					perProject(db.select({ projectId: object.projectId, n: count() }).from(object).where(and(inArray(object.projectId, ids), eq(object.kind, "doc"), isNull(object.deletedAt))).groupBy(object.projectId)),
					perProject(db.select({ projectId: run.projectId, n: count() }).from(run).where(and(eq(run.orgId, orgId), inArray(run.projectId, ids), gte(run.createdAt, today))).groupBy(run.projectId)),
					perProject(db.select({ projectId: run.projectId, n: count() }).from(run).where(and(eq(run.orgId, orgId), inArray(run.projectId, ids), inArray(run.status, ["queued", "running"]))).groupBy(run.projectId)),
				])
			: [new Map(), new Map(), new Map(), new Map(), new Map()];

		const projects: OrgHomeProject[] = rows.map((r) => {
			const m = r.runnerId ? byId.get(r.runnerId) : undefined;
			return {
				id: r.id,
				slug: r.slug,
				key: r.key,
				name: r.name,
				colour: r.colour,
				position: r.position,
				status: r.status === "archived" ? "ready" : r.status,
				machine: m ? { id: m.id, name: nameOf(m), online: deps.links.isOnline(m.id) } : null,
				counts: { openItems: open.get(r.id) ?? 0, needsYou: waits.get(r.id) ?? 0, docs: docs.get(r.id) ?? 0, runsToday: runsToday.get(r.id) ?? 0, running: running.get(r.id) ?? 0 },
				updatedAt: r.updatedAt.toISOString(),
			};
		});
		const keyOf = new Map(rows.map((r) => [r.id, r.key]));

		const machines = guest
			? []
			: orgMachines.map((m) => ({ id: m.id, name: nameOf(m), kind: m.kind ?? "computer", online: deps.links.isOnline(m.id), lastSeenAt: m.lastSeenAt?.toISOString() ?? null }));

		let shared = null;
		let agents: { id: string; name: string; provider: string; model: string }[] = [];
		if (!guest) {
			const [people, integrations, inbox] = await Promise.all([
				db.select({ n: count() }).from(orgMember).where(eq(orgMember.orgId, orgId)),
				db.select({ n: count() }).from(integration).where(eq(integration.orgId, orgId)),
				countsFor(db, caller, "all", "inbox"),
			]);
			agents = (await db.select().from(agent).where(and(eq(agent.orgId, orgId), eq(agent.isCrew, false))).orderBy(asc(agent.name))).map((a) => ({ id: a.id, name: a.name, provider: a.provider, model: a.model }));
			shared = {
				inbox: inbox?.inbox?.[""] ?? 0,
				people: Number(people[0]?.n ?? 0),
				agents: agents.length,
				integrations: Number(integrations[0]?.n ?? 0),
				machines: { online: machines.filter((m) => m.online).length, total: machines.length },
			};
		}

		const nextRuns = ids.length
			? (
					await db
						.select({ objectId: automation.objectId, slug: automation.slug, projectId: automation.projectId, at: automation.nextRunAt, title: object.title })
						.from(automation)
						.innerJoin(object, eq(object.id, automation.objectId))
						.where(and(eq(automation.orgId, orgId), inArray(automation.projectId, ids), eq(automation.enabled, true), eq(automation.draft, false), isNotNull(automation.nextRunAt)))
						.orderBy(asc(automation.nextRunAt))
						.limit(5)
				).map((r) => ({ automationId: r.objectId, slug: r.slug, title: r.title ?? r.slug, projectKey: r.projectId ? (keyOf.get(r.projectId) ?? null) : null, at: r.at!.toISOString() }))
			: [];

		const activity = ids.length
			? (
					await db
						.select({ projectId: item.projectId, number: item.number, title: item.title, status: item.derivedStatus, at: item.updatedAt })
						.from(item)
						.where(and(inArray(item.projectId, ids), isNull(item.deletedAt)))
						.orderBy(desc(item.updatedAt))
						.limit(8)
				).flatMap((r) => {
					const key = keyOf.get(r.projectId);
					return key ? [{ kind: "item" as const, ref: `${key}-${r.number}`, title: r.title, projectKey: key, status: r.status, at: r.at.toISOString() }] : [];
				})
			: [];

		return c.json(
			{
				org: { id: orgId, slug: scope.org.slug, name: scope.org.name },
				guest,
				projects,
				shared,
				agents,
				nextRuns,
				machines,
				activity,
				needsYou: projects.reduce((sum, p) => sum + p.counts.needsYou, 0),
			},
			200,
		);
	});

	v1.openapi(order, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const wanted = [...new Set(c.req.valid("json").order)];
		const visible = await visibleProjects(db, { orgId: scope.org.id, userId: scope.auth.user.id, orgRole: scope.role });
		const rows = await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), ne(project.status, "archived"))).orderBy(asc(project.position), asc(project.createdAt));
		// Only projects of this org that the caller can open; anything else reads as not there.
		const moved = wanted.filter((id) => visible.has(id) && rows.some((r) => r.id === id));
		const rest = rows.map((r) => r.id).filter((id) => !moved.includes(id));
		const final = [...moved, ...rest];
		await db.transaction(async (tx) => {
			for (const [i, id] of final.entries()) await tx.update(project).set({ position: i }).where(and(eq(project.id, id), eq(project.orgId, scope.org.id)));
		});

		return c.json({ order: final.filter((id) => visible.has(id)) }, 200);
	});
}

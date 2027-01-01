import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, type OrgRole } from "@yard/shared";
import { OrgHome, ProjectOrder, ProjectOrderBody, type OrgHomeProject } from "@yard/shared/contract";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { agent, app, automation, conversation, cycle, githubInstallation, integration, item, loginVaultEntry, machine, object, orgMember, project, projectRepo, repo, run, secretName, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { countsFor } from "../lib/counts.ts";
import { listTemplates } from "../lib/project-templates.ts";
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
		// The org research library project (`kind: library`) is not one of the org's projects to show.
		const rows = ids.length ? await db.select().from(project).where(and(inArray(project.id, ids), ne(project.status, "archived"), isNull(project.kind))).orderBy(asc(project.position), asc(project.createdAt)) : [];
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
		// What else is in each project (the card's other stats and its foot): prototypes, automations, apps, repos, the
		// cycle running today, the latest test run's failures, apps live now.
		const todayIso = today.toISOString().slice(0, 10);
		const [protos, autos, apps, repos, live, cycles, tests] = ids.length
			? await Promise.all([
					perProject(db.select({ projectId: object.projectId, n: count() }).from(object).where(and(inArray(object.projectId, ids), eq(object.kind, "prototype"), isNull(object.deletedAt))).groupBy(object.projectId)),
					perProject(db.select({ projectId: automation.projectId, n: count() }).from(automation).where(and(eq(automation.orgId, orgId), inArray(automation.projectId, ids), eq(automation.draft, false))).groupBy(automation.projectId)),
					perProject(db.select({ projectId: app.projectId, n: count() }).from(app).where(inArray(app.projectId, ids)).groupBy(app.projectId)),
					perProject(db.select({ projectId: projectRepo.workspaceId, n: count() }).from(projectRepo).where(inArray(projectRepo.workspaceId, ids)).groupBy(projectRepo.workspaceId)),
					perProject(db.select({ projectId: app.projectId, n: count() }).from(app).where(and(inArray(app.projectId, ids), eq(app.status, "live"))).groupBy(app.projectId)),
					db
						.select({ projectId: cycle.workspaceId, name: cycle.name, endsOn: cycle.endsOn })
						.from(cycle)
						.where(and(inArray(cycle.workspaceId, ids), eq(cycle.kind, "cycle"), isNull(cycle.archivedAt), lte(cycle.startsOn, todayIso), gte(cycle.endsOn, todayIso)))
						.orderBy(asc(cycle.endsOn)),
					db
						.selectDistinctOn([run.projectId], { projectId: run.projectId, failed: run.testsFailed })
						.from(run)
						.where(and(eq(run.orgId, orgId), inArray(run.projectId, ids), eq(run.kind, "test"), isNotNull(run.testsFailed)))
						.orderBy(run.projectId, desc(run.createdAt)),
				])
			: [new Map(), new Map(), new Map(), new Map(), new Map(), [], []];
		const cycleOf = new Map<string, { name: string; endsOn: string }>();
		for (const r of cycles) if (!cycleOf.has(r.projectId)) cycleOf.set(r.projectId, { name: r.name, endsOn: String(r.endsOn) });
		const failingOf = new Map(tests.map((r) => [r.projectId, Number(r.failed ?? 0)]));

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
				counts: {
					openItems: open.get(r.id) ?? 0,
					needsYou: waits.get(r.id) ?? 0,
					docs: docs.get(r.id) ?? 0,
					runsToday: runsToday.get(r.id) ?? 0,
					running: running.get(r.id) ?? 0,
					prototypes: protos.get(r.id) ?? 0,
					automations: autos.get(r.id) ?? 0,
					apps: apps.get(r.id) ?? 0,
					repos: repos.get(r.id) ?? 0,
				},
				cycle: cycleOf.get(r.id) ?? null,
				failingTests: failingOf.get(r.id) ?? 0,
				liveApps: live.get(r.id) ?? 0,
				updatedAt: r.updatedAt.toISOString(),
			};
		});
		const keyOf = new Map(rows.map((r) => [r.id, r.key]));

		const machines = guest
			? []
			: orgMachines.map((m) => {
					const online = deps.links.isOnline(m.id);
					const cpu = online ? deps.links.health(m.id)?.host?.cpuPercent : null;
					return { id: m.id, name: nameOf(m), kind: m.kind ?? "computer", online, lastSeenAt: m.lastSeenAt?.toISOString() ?? null, cpuPercent: typeof cpu === "number" ? cpu : null, canManage: m.scope === "org" ? isOrgAdmin(scope.role) : m.ownerId === scope.auth.user.id };
				});

		let shared = null;
		let agents: OrgHome["agents"] = [];
		let github: OrgHome["github"] = null;
		let members: NonNullable<OrgHome["members"]> = [];
		let templates: NonNullable<OrgHome["templates"]> = [];
		if (!guest) {
			const [people, guests, integrations, inbox, channels, logins, secrets, installs, repoCount, memberRows, templateRows] = await Promise.all([
				db.select({ n: count() }).from(orgMember).where(eq(orgMember.orgId, orgId)),
				db.select({ n: count() }).from(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.role, "guest"))),
				db.select({ n: count() }).from(integration).where(eq(integration.orgId, orgId)),
				countsFor(db, caller, "all", "inbox"),
				db.select({ visibility: conversation.visibility, n: count() }).from(conversation).where(and(eq(conversation.orgId, orgId), eq(conversation.kind, "channel"), isNull(conversation.archivedAt))).groupBy(conversation.visibility),
				db.select({ state: loginVaultEntry.state, n: count() }).from(loginVaultEntry).where(eq(loginVaultEntry.orgId, orgId)).groupBy(loginVaultEntry.state),
				db.select({ n: count() }).from(secretName).where(eq(secretName.orgId, orgId)),
				db.select({ login: githubInstallation.accountLogin }).from(githubInstallation).where(and(eq(githubInstallation.orgId, orgId), isNull(githubInstallation.suspendedAt))).orderBy(asc(githubInstallation.createdAt)).limit(1),
				db.select({ n: count() }).from(repo).where(eq(repo.orgId, orgId)),
				db.select({ id: user.id, name: user.name }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(and(eq(orgMember.orgId, orgId), ne(orgMember.role, "guest"))).orderBy(asc(orgMember.createdAt)).limit(8),
				listTemplates(db, orgId),
			]);
			const agentRows = await db.select().from(agent).where(and(eq(agent.orgId, orgId), eq(agent.isCrew, false))).orderBy(asc(agent.name));
			// What each agent is on now: an item assigned to it whose agent is running, in a project the caller can open.
			const busy = agentRows.length && ids.length
				? await db
						.select({ agentId: item.assigneeAgentId, projectId: item.projectId, number: item.number, title: item.title, machineId: item.remoteMachineId })
						.from(item)
						.where(and(inArray(item.assigneeAgentId, agentRows.map((a) => a.id)), inArray(item.projectId, ids), eq(item.agentState, "running"), isNull(item.deletedAt)))
						.orderBy(desc(item.agentEventAt))
				: [];
			const taskOf = new Map<string, NonNullable<OrgHome["agents"][number]["task"]>>();
			for (const b of busy) {
				const key = keyOf.get(b.projectId);
				if (!b.agentId || !key || taskOf.has(b.agentId)) continue;
				const where = b.machineId ? byId.get(b.machineId) : rows.find((r) => r.id === b.projectId)?.runnerId ? byId.get(rows.find((r) => r.id === b.projectId)!.runnerId!) : undefined;
				taskOf.set(b.agentId, { ref: `${key}-${b.number}`, title: b.title, projectKey: key, machine: where ? nameOf(where) : null });
			}
			agents = agentRows.map((a) => ({ id: a.id, name: a.name, provider: a.provider, model: a.model, task: taskOf.get(a.id) ?? null }));
			github = installs[0] ? { login: installs[0].login, repos: Number(repoCount[0]?.n ?? 0) } : null;
			members = memberRows.map((m) => ({ id: m.id, name: m.name }));
			templates = templateRows.map((t) => ({ slug: t.slug, name: t.name }));
			const channelsBy = (v: string[]) => channels.filter((r) => v.includes(r.visibility)).reduce((n, r) => n + Number(r.n), 0);
			const loginTotal = logins.reduce((n, r) => n + Number(r.n), 0);
			shared = {
				inbox: inbox?.inbox?.[""] ?? 0,
				people: Number(people[0]?.n ?? 0),
				agents: agents.length,
				integrations: Number(integrations[0]?.n ?? 0),
				machines: { online: machines.filter((m) => m.online).length, total: machines.length },
				chat: { org: channelsBy(["org"]), project: channelsBy(["members", "project", "client_shared"]) },
				logins: { total: loginTotal, expired: logins.filter((r) => r.state !== "ok").reduce((n, r) => n + Number(r.n), 0) },
				secrets: Number(secrets[0]?.n ?? 0),
				guests: Number(guests[0]?.n ?? 0),
			};
		}

		const nextRuns = ids.length
			? (
					await db
						.select({ objectId: automation.objectId, slug: automation.slug, projectId: automation.projectId, at: automation.nextRunAt, title: object.title, trigger: automation.trigger, health: automation.lastHealth, runsOn: automation.runsOn })
						.from(automation)
						.innerJoin(object, eq(object.id, automation.objectId))
						.where(and(eq(automation.orgId, orgId), inArray(automation.projectId, ids), eq(automation.enabled, true), eq(automation.draft, false), isNotNull(automation.nextRunAt)))
						.orderBy(asc(automation.nextRunAt))
						.limit(5)
				).map((r) => {
					const on = r.runsOn ? byId.get(r.runsOn) : undefined;
					return {
						automationId: r.objectId,
						slug: r.slug,
						title: r.title ?? r.slug,
						projectKey: r.projectId ? (keyOf.get(r.projectId) ?? null) : null,
						at: r.at!.toISOString(),
						trigger: r.trigger[0]?.type ?? null,
						health: r.health ?? null,
						machine: on ? nameOf(on) : null,
					};
				})
			: [];
		const automations = ids.length
			? Number((await db.select({ n: count() }).from(automation).where(and(eq(automation.orgId, orgId), inArray(automation.projectId, ids), eq(automation.enabled, true), eq(automation.draft, false))))[0]?.n ?? 0)
			: 0;

		const activity = ids.length
			? (
					await db
						.select({ id: item.id, projectId: item.projectId, number: item.number, title: item.title, status: item.derivedStatus, at: item.updatedAt, setBy: user.name, agentName: agent.name, agentState: item.agentState })
						.from(item)
						.leftJoin(user, eq(user.id, item.statusSetBy))
						.leftJoin(agent, eq(agent.id, item.assigneeAgentId))
						.where(and(inArray(item.projectId, ids), isNull(item.deletedAt)))
						.orderBy(desc(item.updatedAt))
						.limit(8)
				).flatMap((r) => {
					const key = keyOf.get(r.projectId);
					// The agent when it is the one working it, else the person who last set its status.
					const actor = r.agentName && r.agentState ? { name: r.agentName, agent: true } : r.setBy ? { name: r.setBy, agent: false } : r.agentName ? { name: r.agentName, agent: true } : null;
					return key ? [{ kind: "item" as const, id: r.id, ref: `${key}-${r.number}`, title: r.title, projectKey: key, status: r.status, at: r.at.toISOString(), actor }] : [];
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
				github,
				members,
				templates,
				automations,
				runDefault: scope.org.runDefault,
			},
			200,
		);
	});

	v1.openapi(order, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const wanted = [...new Set(c.req.valid("json").order)];
		const visible = await visibleProjects(db, { orgId: scope.org.id, userId: scope.auth.user.id, orgRole: scope.role });
		const rows = await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), ne(project.status, "archived"), isNull(project.kind))).orderBy(asc(project.position), asc(project.createdAt));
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

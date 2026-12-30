/**
 * The project home (plan O, O6): every card of `/[org]/[key]` in one call. Only for someone who can open the project;
 * anyone else, from this org or another, gets the same 404 as a project that does not exist (`requireWorkspace`).
 * The org's own automations (no project) come along flagged `fromOrg`; they are edited in org settings.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace } from "@yard/shared";
import { ProjectHome, type ProjectHomeApp, type ProjectHomeMachine } from "@yard/shared/contract";
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { agent, app, automation, container, cycle, item, itemRepo, machine, object, projectMember, projectRepo, repo, run, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const home = createRoute({
	method: "get",
	path: "/projects/{project}/home",
	tags: ["projects"],
	summary: "The project home in one call: prototypes, items and the current cycle, docs, worktrees, automations (the org's too, flagged), apps, runs, activity and where it runs locally",
	request: { params: z.object({ project: z.string() }) },
	responses: { 200: jsonRes(ProjectHome), ...errorResponses },
});

const ROWS = 4;
type MachineRow = typeof machine.$inferSelect;
type AppStatus = ProjectHomeApp["status"];

/** The project's first app comes first: a live one, else the newest. */
export function primaryApp(apps: ProjectHomeApp[]): ProjectHomeApp | null {
	return apps.find((a) => a.status === "live") ?? apps[0] ?? null;
}

/**
 * Where "Run locally" and "Run on box" go: a computer of the org's the caller set up (online first), and an org box
 * that hosts apps (online first).
 */
export function runTargets(machines: MachineRow[], userId: string, isOnline: (id: string) => boolean): { local: MachineRow | null; box: MachineRow | null } {
	const byOnline = (rows: MachineRow[]) => [...rows].sort((a, b) => Number(isOnline(b.id)) - Number(isOnline(a.id)))[0] ?? null;
	const local = byOnline(machines.filter((m) => (m.kind ?? "computer") === "computer" && (m.ownerId === userId || m.createdBy === userId)));
	const box = byOnline(machines.filter((m) => m.kind === "box" && m.hostingEnabled));
	return { local, box };
}

export function registerProjectHomeRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	v1.openapi(home, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const p = scope.workspace;
		const orgId = scope.org.id;
		const userId = scope.auth.user.id;
		const keyed = (n: number) => (p.key ? `${p.key}-${n}` : `#${n}`);
		const liveObjects = (kind: "doc" | "prototype") => and(eq(object.projectId, p.id), eq(object.kind, kind), isNull(object.deletedAt));

		const orgMachines = await db.select().from(machine).where(eq(machine.orgId, orgId));
		const own = p.runnerId ? (orgMachines.find((m) => m.id === p.runnerId) ?? (await db.select().from(machine).where(eq(machine.id, p.runnerId)))[0]) : undefined;
		const asMachine = (m: MachineRow | null | undefined): ProjectHomeMachine | null =>
			m ? { id: m.id, name: m.displayName ?? m.name, kind: m.kind ?? "computer", online: links.isOnline(m.id), hosting: m.hostingEnabled } : null;
		const machineOf = new Map(orgMachines.map((m) => [m.id, m]));
		const domain = orgMachines.find((m) => m.hostingEnabled && m.hostingDomain)?.hostingDomain ?? null;

		const today = new Date().toISOString().slice(0, 10);
		const [protoCount, protoRows, docCount, docRows, openCount, itemRows, cycles, memberRows, creator, treeRows, autoRows, appRows, runRows, recentItems, recentObjects] = await Promise.all([
			db.select({ n: count() }).from(object).where(liveObjects("prototype")),
			db.select().from(object).where(liveObjects("prototype")).orderBy(desc(object.updatedAt)).limit(ROWS),
			db.select({ n: count() }).from(object).where(liveObjects("doc")),
			db.select().from(object).where(liveObjects("doc")).orderBy(desc(object.updatedAt)).limit(ROWS),
			db.select({ n: count() }).from(item).where(and(eq(item.projectId, p.id), isNull(item.deletedAt), ne(item.derivedStatus, "done"))),
			db
				.select({ id: item.id, number: item.number, title: item.title, status: item.derivedStatus, userId: item.assigneeUserId, userName: user.name, agentId: item.assigneeAgentId, agentName: agent.name })
				.from(item)
				.leftJoin(user, eq(user.id, item.assigneeUserId))
				.leftJoin(agent, eq(agent.id, item.assigneeAgentId))
				.where(and(eq(item.projectId, p.id), isNull(item.deletedAt), ne(item.derivedStatus, "done")))
				.orderBy(desc(item.updatedAt))
				.limit(6),
			db
				.select()
				.from(cycle)
				.where(and(eq(cycle.workspaceId, p.id), eq(cycle.kind, "cycle"), isNull(cycle.archivedAt), lte(cycle.startsOn, today), gte(cycle.endsOn, today)))
				.orderBy(asc(cycle.endsOn))
				.limit(1),
			db.select({ id: user.id, name: user.name, role: projectMember.role }).from(projectMember).innerJoin(user, eq(user.id, projectMember.userId)).where(eq(projectMember.workspaceId, p.id)).orderBy(asc(user.name)).limit(12),
			p.createdBy ? db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, p.createdBy)) : Promise.resolve([]),
			db
				.select({ tree: itemRepo, repoSlug: repo.slug, number: item.number, container: container.slug })
				.from(itemRepo)
				.innerJoin(item, eq(item.id, itemRepo.itemId))
				.innerJoin(container, eq(container.id, itemRepo.containerId))
				.innerJoin(repo, eq(repo.id, itemRepo.repoId))
				.where(and(eq(item.projectId, p.id), isNull(item.deletedAt), eq(itemRepo.mode, "worktree")))
				.orderBy(desc(item.updatedAt))
				.limit(20),
			db
				.select({ a: automation, title: object.title })
				.from(automation)
				.innerJoin(object, eq(object.id, automation.objectId))
				.where(and(eq(automation.orgId, orgId), or(eq(automation.projectId, p.id), isNull(automation.projectId)), isNull(object.deletedAt)))
				.orderBy(asc(automation.slug)),
			db.select({ a: app, title: object.title, path: object.path }).from(app).innerJoin(object, eq(object.id, app.objectId)).where(and(eq(app.projectId, p.id), isNull(object.deletedAt))).orderBy(desc(app.updatedAt)),
			db.select().from(run).where(and(eq(run.orgId, orgId), eq(run.projectId, p.id))).orderBy(desc(run.createdAt)).limit(5),
			db.select({ id: item.id, number: item.number, title: item.title, at: item.updatedAt }).from(item).where(and(eq(item.projectId, p.id), isNull(item.deletedAt))).orderBy(desc(item.updatedAt)).limit(8),
			db
				.select({ id: object.id, kind: object.kind, title: object.title, path: object.path, at: object.updatedAt })
				.from(object)
				.where(and(eq(object.projectId, p.id), inArray(object.kind, ["doc", "prototype", "app"]), isNull(object.deletedAt)))
				.orderBy(desc(object.updatedAt))
				.limit(8),
		]);

		const repoRows = await db.select({ id: repo.id, slug: repo.slug, defaultBranch: repo.defaultBranch }).from(projectRepo).innerJoin(repo, eq(repo.id, projectRepo.repoId)).where(eq(projectRepo.workspaceId, p.id)).orderBy(asc(repo.slug));
		const current = cycles[0];
		let cycleDto = null;
		if (current) {
			const [tally] = await db
				.select({ total: count(), done: sql<number>`count(*) filter (where ${item.derivedStatus} = 'done')` })
				.from(item)
				.where(and(eq(item.projectId, p.id), eq(item.milestoneId, current.id), isNull(item.deletedAt)));
			cycleDto = { id: current.id, name: current.name, startsOn: String(current.startsOn), endsOn: String(current.endsOn), done: Number(tally?.done ?? 0), total: Number(tally?.total ?? 0) };
		}

		const nameOf = (path: string | null) => (path ?? "").split("/").at(-1) || "Untitled";
		const objectRow = (o: typeof object.$inferSelect) => ({ id: o.id, title: o.title ?? nameOf(o.path), path: o.path ?? "", updatedAt: o.updatedAt.toISOString() });

		const apps: ProjectHomeApp[] = appRows.map(({ a, title, path }) => {
			const on = a.runsOn ? machineOf.get(a.runsOn) : undefined;
			const online = on ? links.isOnline(on.id) : false;
			const status: AppStatus = (a.status === "live" || a.status === "deploying") && on && !online ? "waiting" : a.status;
			const name = (path ?? "").split("/").at(-1)?.replace(/\.app$/, "") || a.subdomain;
			return { id: a.objectId, title: title ?? name, subdomain: a.subdomain, url: domain ? `https://${a.subdomain}.${domain}` : null, status, runsOn: on ? { id: on.id, name: on.displayName ?? on.name, online } : null };
		});

		const members = [
			...creator.map((u) => ({ id: u.id, name: u.name, role: "owner" as const })),
			...memberRows.filter((m) => m.id !== p.createdBy).map((m) => ({ id: m.id, name: m.name, role: m.role })),
		];

		const targets = runTargets(orgMachines, userId, (id) => links.isOnline(id));
		const activity = [
			...recentItems.map((r) => ({ kind: "item" as const, id: r.id, ref: keyed(r.number), title: r.title, at: r.at })),
			...recentObjects.map((o) => ({ kind: o.kind as "doc" | "prototype" | "app", id: o.id, ref: null, title: o.title ?? nameOf(o.path), at: o.at })),
		]
			.sort((a, b) => b.at.getTime() - a.at.getTime())
			.slice(0, 8)
			.map((a) => ({ ...a, at: a.at.toISOString() }));

		return c.json(
			{
				project: { id: p.id, key: p.key, slug: p.slug, name: p.name, colour: p.colour, defaultAgent: p.defaultAgent ?? null, canEdit: canEditWorkspace(scope.role) },
				org: { id: orgId, slug: scope.org.slug, name: scope.org.name },
				machine: asMachine(own),
				storage: { folder: `${p.slug}/`, yardFolder: `${p.slug}/.yard/`, docs: Number(docCount[0]?.n ?? 0), prototypes: Number(protoCount[0]?.n ?? 0), apps: apps.length },
				members,
				prototypes: { count: Number(protoCount[0]?.n ?? 0), rows: protoRows.map(objectRow) },
				items: {
					count: Number(openCount[0]?.n ?? 0),
					cycle: cycleDto,
					rows: itemRows.map((r) => ({
						id: r.id,
						ref: keyed(r.number),
						title: r.title,
						status: r.status,
						assignee: r.agentId ? { kind: "agent" as const, id: r.agentId, name: r.agentName ?? "Agent" } : r.userId ? { kind: "user" as const, id: r.userId, name: r.userName ?? "Someone" } : null,
					})),
				},
				docs: { count: Number(docCount[0]?.n ?? 0), rows: docRows.map(objectRow) },
				worktrees: treeRows
					.filter((r) => !r.tree.stats?.removed)
					.map(({ tree, repoSlug, number, container: dir }) => ({
						id: tree.id,
						repo: repoSlug,
						container: dir,
						branch: tree.branch,
						base: tree.base,
						itemRef: keyed(number),
						ahead: tree.stats?.aheadBase ?? tree.stats?.commits ?? 0,
						dirty: tree.stats?.dirty ?? 0,
						pr: tree.prNumber ? { number: tree.prNumber, url: tree.prUrl, state: tree.prState } : null,
					})),
				repos: repoRows.map((r) => ({ id: r.id, slug: r.slug, defaultBranch: r.defaultBranch })),
				automations: autoRows.map(({ a, title }) => ({
					id: a.objectId,
					slug: a.slug,
					title: title ?? a.slug,
					enabled: a.enabled && !a.draft,
					nextRunAt: a.nextRunAt?.toISOString() ?? null,
					lastHealth: a.lastHealth ?? null,
					fromOrg: a.projectId === null,
				})),
				apps,
				runs: runRows.map((r) => ({ id: r.id, number: r.number, kind: r.kind, status: r.status, location: r.location ?? "remote", startedAt: (r.startedAt ?? r.createdAt).toISOString() })),
				run: { local: asMachine(targets.local), box: asMachine(targets.box), app: primaryApp(apps) },
				activity,
			},
			200,
		);
	});
}

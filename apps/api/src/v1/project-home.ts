/**
 * The project home (plan O, O6): every card of `/[org]/[key]` in one call. Only for someone who can open the project;
 * anyone else, from this org or another, gets the same 404 as a project that does not exist (`requireWorkspace`).
 * The org's own automations (no project) come along flagged `fromOrg`; they are edited in org settings.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace } from "@yard/shared";
import { ProjectHome, type ProjectHomeActivity, type ProjectHomeActor, type ProjectHomeApp, type ProjectHomeMachine } from "@yard/shared/contract";
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { App } from "../app.ts";
import {
	agent,
	app,
	appUptimeBucket,
	automation,
	commentThread,
	container,
	conversation,
	conversationMember,
	cycle,
	docMeta,
	item,
	itemRepo,
	machine,
	object,
	objectLink,
	project,
	projectMember,
	projectRepo,
	repo,
	run,
	user,
} from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { ensureObject } from "../lib/objects.ts";
import { visibleProjects } from "../lib/object-search.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { UPTIME_DAYS, uptimeDays } from "./hosted-apps.ts";

const home = createRoute({
	method: "get",
	path: "/projects/{project}/home",
	tags: ["projects"],
	summary: "The project home in one call: prototypes, items and the current cycle, docs, worktrees, automations (the org's too, flagged), apps, runs, activity and where it runs locally",
	request: { params: z.object({ project: z.string() }) },
	responses: { 200: jsonRes(ProjectHome), ...errorResponses },
});

const ROWS = 4;
/** Links from another project's object that count as a mention of something here. */
const MENTIONS = ["mentions", "references", "relates"] as const;
const fromObject = alias(object, "from_object");
const toObject = alias(object, "to_object");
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
		// Archived objects (a doc whose research moved to the org) stay out of the counts and lists.
		const liveObjects = (kind: "doc" | "prototype") => and(eq(object.projectId, p.id), eq(object.kind, kind), isNull(object.deletedAt), isNull(object.archivedAt));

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
				.select({ tree: itemRepo, repoSlug: repo.slug, number: item.number, container: container.slug, agentName: agent.name, agentProvider: agent.provider })
				.from(itemRepo)
				.innerJoin(item, eq(item.id, itemRepo.itemId))
				.innerJoin(container, eq(container.id, itemRepo.containerId))
				.innerJoin(repo, eq(repo.id, itemRepo.repoId))
				.leftJoin(agent, eq(agent.id, item.assigneeAgentId))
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
			db
				.select({ id: item.id, number: item.number, title: item.title, at: item.updatedAt, status: item.derivedStatus, agentName: agent.name })
				.from(item)
				.leftJoin(agent, eq(agent.id, item.assigneeAgentId))
				.where(and(eq(item.projectId, p.id), isNull(item.deletedAt))).orderBy(desc(item.updatedAt)).limit(8),
			db
				.select({ id: object.id, kind: object.kind, title: object.title, path: object.path, at: object.updatedAt })
				.from(object)
				.where(and(eq(object.projectId, p.id), inArray(object.kind, ["doc", "prototype", "app"]), isNull(object.deletedAt), isNull(object.archivedAt)))
				.orderBy(desc(object.updatedAt))
				.limit(8),
		]);

		const repoRows = await db
			.select({ id: repo.id, slug: repo.slug, defaultBranch: repo.defaultBranch, description: repo.description })
			.from(projectRepo)
			.innerJoin(repo, eq(repo.id, projectRepo.repoId))
			.where(eq(projectRepo.workspaceId, p.id))
			.orderBy(asc(repo.slug));
		const repoIds = repoRows.map((r) => r.id);
		const docPaths = docRows.map((o) => o.path).filter((path): path is string => !!path);
		const shownIds = [...protoRows, ...docRows].map((o) => o.id);
		const appIds = appRows.map((r) => r.a.objectId);
		const since = new Date(Date.now() - UPTIME_DAYS * 86_400_000);
		const [ownObject, docAuthors, madeRows, sharing, channels, uptimeRows, linkRows, visible] = await Promise.all([
			db
				.select({ id: object.id })
				.from(object)
				.where(and(eq(object.orgId, orgId), eq(object.kind, "project"), eq(object.refId, p.id))),
			docPaths.length
				? db
						.select({ bundle: docMeta.bundle, name: user.name })
						.from(docMeta)
						.innerJoin(user, eq(user.id, docMeta.updatedBy))
						.where(and(eq(docMeta.workspaceId, p.id), inArray(docMeta.bundle, docPaths)))
				: Promise.resolve([]),
			shownIds.length
				? db
						.select({ from: objectLink.fromObjectId, number: item.number, name: user.name })
						.from(objectLink)
						.innerJoin(toObject, eq(toObject.id, objectLink.toObjectId))
						.innerJoin(item, eq(item.id, toObject.refId))
						.leftJoin(user, eq(user.id, objectLink.createdBy))
						.where(and(inArray(objectLink.fromObjectId, shownIds), eq(objectLink.relation, "made_by"), eq(toObject.kind, "item"), eq(item.projectId, p.id)))
				: Promise.resolve([]),
			repoIds.length
				? db
						.selectDistinct({ id: project.id, key: project.key, slug: project.slug, name: project.name, colour: project.colour })
						.from(projectRepo)
						.innerJoin(project, eq(project.id, projectRepo.workspaceId))
						.where(and(inArray(projectRepo.repoId, repoIds), ne(projectRepo.workspaceId, p.id), eq(project.orgId, orgId)))
				: Promise.resolve([]),
			db
				.select({ id: conversation.id, name: conversation.name, visibility: conversation.visibility, member: conversationMember.userId })
				.from(conversation)
				.leftJoin(conversationMember, and(eq(conversationMember.conversationId, conversation.id), eq(conversationMember.userId, userId)))
				.where(and(eq(conversation.workspaceId, p.id), eq(conversation.kind, "channel"), isNull(conversation.archivedAt)))
				.orderBy(asc(conversation.createdAt)),
			appIds.length
				? db
						.select({
							appId: appUptimeBucket.appId,
							day: sql<string>`to_char(date_trunc('day', ${appUptimeBucket.hour} at time zone 'UTC'), 'YYYY-MM-DD')`,
							up: sql<number>`sum(${appUptimeBucket.upSeconds})::int`,
							hours: sql<number>`count(*) filter (where ${appUptimeBucket.checks} > 0)::int`,
						})
						.from(appUptimeBucket)
						.where(and(inArray(appUptimeBucket.appId, appIds), gte(appUptimeBucket.hour, since)))
						.groupBy(appUptimeBucket.appId, sql`2`)
				: Promise.resolve([]),
			db
				.select({ at: objectLink.createdAt, id: toObject.id, kind: toObject.kind, title: toObject.title, path: toObject.path, number: item.number, fromProject: fromObject.projectId, name: user.name })
				.from(objectLink)
				.innerJoin(toObject, eq(toObject.id, objectLink.toObjectId))
				.innerJoin(fromObject, eq(fromObject.id, objectLink.fromObjectId))
				.leftJoin(item, and(eq(toObject.kind, "item"), eq(item.id, toObject.refId)))
				.leftJoin(user, eq(user.id, objectLink.createdBy))
				.where(and(eq(toObject.projectId, p.id), isNull(toObject.deletedAt), isNull(fromObject.deletedAt), ne(fromObject.projectId, p.id), inArray(objectLink.relation, [...MENTIONS])))
				.orderBy(desc(objectLink.createdAt))
				.limit(ROWS),
			visibleProjects(db, { orgId, userId, orgRole: scope.orgRole }),
		]);
		// The project's own object, for the right panel's comments: made once, the first time its home is opened.
		const projectObjectId = ownObject[0]?.id ?? (await ensureObject(db, { kind: "project", refId: p.id, orgId, projectId: p.id, title: p.name }));
		const [threads] = await db
			.select({ n: count() })
			.from(commentThread)
			.where(and(eq(commentThread.objectId, projectObjectId), isNull(commentThread.resolvedAt)));
		const otherIds = [...new Set(linkRows.map((l) => l.fromProject).filter((id): id is string => !!id && visible.has(id)))];
		const others = new Map(
			(otherIds.length ? await db.select({ id: project.id, key: project.key, slug: project.slug, name: project.name, colour: project.colour }).from(project).where(inArray(project.id, otherIds)) : []).map((o) => [o.id, o]),
		);
		const authorOf = new Map<string, ProjectHomeActor>(docAuthors.filter((d) => d.bundle).map((d) => [d.bundle!, { kind: "user", name: d.name }]));
		const madeFor = new Map(madeRows.map((m) => [m.from, m]));
		const channel = channels.find((ch) => ch.visibility !== "members" || ch.member) ?? null;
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
		/** A doc's author is who last saved it; a prototype's, who made it for its item. */
		const authorFor = (o: typeof object.$inferSelect): ProjectHomeActor | null => {
			const made = madeFor.get(o.id);
			return (o.path ? authorOf.get(o.path) : undefined) ?? (made?.name ? { kind: "user", name: made.name } : null);
		};
		const objectRow = (o: typeof object.$inferSelect) => {
			const made = madeFor.get(o.id);
			return { id: o.id, title: o.title ?? nameOf(o.path), path: o.path ?? "", updatedAt: o.updatedAt.toISOString(), author: authorFor(o), madeFor: made ? keyed(made.number) : null };
		};
		const uptimeOf = (id: string) =>
			uptimeDays(uptimeRows.filter((r) => r.appId === id).map((r) => ({ day: r.day, up: Number(r.up), hours: Number(r.hours) }))).days;

		const apps: ProjectHomeApp[] = appRows.map(({ a, title, path }) => {
			const on = a.runsOn ? machineOf.get(a.runsOn) : undefined;
			const online = on ? links.isOnline(on.id) : false;
			const status: AppStatus = (a.status === "live" || a.status === "deploying") && on && !online ? "waiting" : a.status;
			const name = (path ?? "").split("/").at(-1)?.replace(/\.app$/, "") || a.subdomain;
			return { id: a.objectId, title: title ?? name, subdomain: a.subdomain, url: domain ? `https://${a.subdomain}.${domain}` : null, status, runsOn: on ? { id: on.id, name: on.displayName ?? on.name, online } : null, uptime: uptimeOf(a.objectId) };
		});

		const members = [
			...creator.map((u) => ({ id: u.id, name: u.name, role: "owner" as const })),
			...memberRows.filter((m) => m.id !== p.createdBy).map((m) => ({ id: m.id, name: m.name, role: m.role })),
		];

		const targets = runTargets(orgMachines, userId, (id) => links.isOnline(id));
		const fromOf = (id: string | null) => {
			const o = id && visible.has(id) ? others.get(id) : undefined;
			return o ? { key: o.key, name: o.name, colour: o.colour } : null;
		};
		const lines: (Omit<ProjectHomeActivity, "at"> & { at: Date })[] = [
			// An agent working an item is the one changing it; otherwise who did is not known here.
			...recentItems.map((r) => ({ kind: "item" as const, id: r.id, ref: keyed(r.number), title: r.title, at: r.at, actor: r.status === "agents_working" && r.agentName ? { kind: "agent" as const, name: r.agentName } : null, from: null })),
			...recentObjects.map((o) => ({
				kind: o.kind as "doc" | "prototype" | "app",
				id: o.id,
				ref: null,
				title: o.title ?? nameOf(o.path),
				at: o.at,
				actor: (o.path ? authorOf.get(o.path) : undefined) ?? (madeFor.get(o.id)?.name ? { kind: "user" as const, name: madeFor.get(o.id)!.name! } : null),
				from: null,
			})),
			// Mentions from projects the caller can open: the line shows that project's key.
			...linkRows
				.filter((l) => fromOf(l.fromProject))
				.map((l) => ({ kind: "link" as const, id: l.id, ref: l.number != null ? keyed(l.number) : null, title: l.title ?? nameOf(l.path), at: l.at, actor: l.name ? { kind: "user" as const, name: l.name } : null, from: fromOf(l.fromProject) })),
		];
		const activity = lines
			.sort((a, b) => b.at.getTime() - a.at.getTime())
			.slice(0, 8)
			.map((a) => ({ ...a, at: a.at.toISOString() }));

		return c.json(
			{
				project: { id: p.id, key: p.key, slug: p.slug, name: p.name, colour: p.colour, defaultAgent: p.defaultAgent ?? null, canEdit: canEditWorkspace(scope.role),
					description: repoRows.find((r) => r.description?.trim())?.description?.trim() ?? null,
					objectId: projectObjectId,
					comments: Number(threads?.n ?? 0),
				},
				channel: channel ? { id: channel.id, name: channel.name ?? "channel" } : null,
				usedBy: sharing.filter((s) => visible.has(s.id)),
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
					.map(({ tree, repoSlug, number, container: dir, agentName, agentProvider }) => ({
						id: tree.id,
						repo: repoSlug,
						container: dir,
						branch: tree.branch,
						base: tree.base,
						itemRef: keyed(number),
						ahead: tree.stats?.aheadBase ?? tree.stats?.commits ?? 0,
						dirty: tree.stats?.dirty ?? 0,
						pr: tree.prNumber ? { number: tree.prNumber, url: tree.prUrl, state: tree.prState } : null,
						agent: agentName ? { name: agentName, provider: agentProvider ?? null } : null,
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

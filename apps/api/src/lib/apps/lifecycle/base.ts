import { createHmac } from "node:crypto";
import { fullSlug, RequestError } from "@yard/shared";
import type { AppInstance, HostingRunnerChoice, ProjectApps, ProjectPreview, ResolvedApp, WorkspaceApps, WorkspaceAppsDomain } from "@yard/shared/contract";
import { type AppSpec, channels, parseAppRef, validEdgeLabel } from "@yard/shared/protocol";
import { and, count, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { appEnvironmentSource, container, containerRepo, hostedInstance, org, publicHost, repo, runner, workspace, workspaceRepo } from "../../../db/schema/index.ts";
import type { AppDeps } from "../../../deps.ts";
import type { SealedForRunner } from "../../vault.ts";
import { layerRows, type MergedApp, mergeLayers, plannedHosts, portVisibility, publicPorts, renderDeviceLinks, requiredPaths, type SiblingInfo } from "../resolve.ts";
import {
	type Addressing,
	type AppDbCredentials,
	type AppsOwner,
	type AppTarget,
	type ContainerRow,
	hostingProblem,
	type InstanceRow,
	labelKey,
	LINK_LABEL_CHARS,
	ownEnvironment,
	ownWorkspace,
	type Place,
	type ProjectContext,
	randomLabelPart,
	type RunnerRow,
	type WorkspaceRow,
} from "./helpers.ts";

/** The apps' state, where they run and under which names, and what the Apps page shows; starting them is `run.ts`. */
export abstract class AppsBase {
	protected readonly ticketKey: Buffer;
	/** instance id → where it belongs, for log events (they come often). */
	protected readonly placeOf = new Map<string, Place>();
	/** workspace and repository → the restart that follows its copy's head, so two fetches do not restart at once. */
	protected readonly following = new Map<string, Promise<void>>();

	constructor(
		protected readonly deps: AppDeps,
		masterKey: Buffer,
	) {
		this.ticketKey = createHmac("sha256", masterKey).update("yard-hosted-ticket:v1").digest();
	}

	/** Starting apps and their env: `run.ts`. */
	protected abstract siblings(ctx: ProjectContext, repoId: string, creds: Map<string, AppDbCredentials | null>, sealedOut: Record<string, SealedForRunner>): SiblingInfo[];
	protected abstract envIssues(ctx: ProjectContext): Promise<Map<string, number>>;
	abstract start(owner: AppsOwner, target: AppTarget | null, actor: { id: string } | null, options?: { restart?: boolean; renameHost?: boolean }): Promise<ProjectApps>;

	protected async place(instanceId: string, runnerId: string | null) {
		const [found] = await this.deps.db
			.select({ i: hostedInstance, repo: repo.slug, ws: container.workspaceId })
			.from(hostedInstance)
			.innerJoin(repo, eq(repo.id, hostedInstance.repoId))
			.leftJoin(container, eq(container.id, hostedInstance.containerId))
			.where(and(eq(hostedInstance.id, instanceId), runnerId ? eq(hostedInstance.runnerId, runnerId) : undefined));
		if (!found) return null;
		const place: Place = { containerId: found.i.containerId, workspaceId: found.i.workspaceId ?? found.ws, environmentId: found.i.environmentId, repo: found.repo, name: found.i.appName };
		this.placeOf.set(instanceId, place);
		return place;
	}

	/**
	 * Rows that belong to this owner: a project's by its id, an environment's by its id, the workspace's own by the
	 * workspace's with neither.
	 */
	protected owned(table: { containerId: AnyPgColumn; workspaceId: AnyPgColumn; environmentId: AnyPgColumn }, ctx: Pick<ProjectContext, "row" | "ws" | "environment">) {
		if (ctx.row) return eq(table.containerId, ctx.row.id);
		if (ctx.environment) return and(isNull(table.containerId), eq(table.workspaceId, ctx.ws.id), eq(table.environmentId, ctx.environment.id));
		return and(isNull(table.containerId), eq(table.workspaceId, ctx.ws.id), isNull(table.environmentId));
	}

	// ---- reading ----

	/**
	 * A runner may host this workspace's apps: never the edge; an org's only for that org; a personal one only for its
	 * owner's workspaces; an official one (official hosting) for any workspace.
	 */
	protected async mayHost(r: RunnerRow, ws: WorkspaceRow): Promise<boolean> {
		if (r.hostingEdge) return false;
		if (r.scope === "official") return true;
		if (r.scope === "org") return r.orgId === ws.orgId;
		return ws.runnerId === r.id || (!!r.ownerId && ws.createdBy === r.ownerId);
	}

	protected async hostable(rows: RunnerRow[], ws: WorkspaceRow): Promise<RunnerRow[]> {
		const ok = await Promise.all(rows.map((r) => this.mayHost(r, ws)));
		return rows.filter((_, i) => ok[i]);
	}

	/**
	 * The runner a workspace's apps run on: its choice; else its own runner when that hosts; else an org runner with
	 * hosting, one that can run apps right now first; last an official runner with hosting (official hosting). The edge is never chosen. None: null, and `blockedReason` asks for hosting on a runner.
	 */
	async hostingRunnerFor(ws: WorkspaceRow): Promise<RunnerRow | null> {
		const { db, hosting } = this.deps;
		if (ws.appsRunnerId) {
			const [chosen] = await db.select().from(runner).where(eq(runner.id, ws.appsRunnerId));
			if (chosen && (await this.mayHost(chosen, ws))) return chosen;
		}
		if (ws.runnerId) {
			const [own] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			if (own?.hostingEnabled && (await this.mayHost(own, ws))) return own;
		}
		const usable = (r: RunnerRow) => hosting.canHost(r) && (hosting.state(r.id)?.docker ?? r.hostingCapabilities?.docker ?? false);
		// One whose proxy is up first: Docker alone does not serve an app.
		const serving = (r: RunnerRow) => usable(r) && hosting.state(r.id)?.proxy === "up";
		const rows = await this.hostable(await db.select().from(runner).where(and(eq(runner.orgId, ws.orgId), eq(runner.scope, "org"), eq(runner.hostingEnabled, true))).orderBy(runner.createdAt), ws);
		const ofOrg = rows.find(serving) ?? rows.find(usable) ?? rows[0];
		if (ofOrg) return ofOrg;
		// Official hosting, the last resort: only one that can run apps now, so an org with none of its own is not pinned to an offline one.
		const official = await this.hostable(await db.select().from(runner).where(and(eq(runner.scope, "official"), eq(runner.hostingEnabled, true), eq(runner.hostingEdge, false))).orderBy(runner.createdAt), ws);
		return official.find(serving) ?? official.find(usable) ?? null;
	}

	/** Runners a workspace may run its apps on: the org's with hosting, the person's own personal ones, and official ones with hosting. */
	async hostingChoices(ws: WorkspaceRow, userId: string): Promise<RunnerRow[]> {
		const rows = await this.deps.db
			.select()
			.from(runner)
			.where(
				and(
					eq(runner.hostingEnabled, true),
					eq(runner.hostingEdge, false),
					or(and(eq(runner.scope, "org"), eq(runner.orgId, ws.orgId)), and(eq(runner.scope, "personal"), eq(runner.ownerId, userId)), eq(runner.scope, "official")),
				),
			)
			.orderBy(runner.scope, runner.createdAt);
		return this.hostable(rows, ws);
	}

	/** How the Apps tab and the settings list a hosting runner. */
	async choiceDto(r: RunnerRow): Promise<HostingRunnerChoice> {
		const { hosting, links } = this.deps;
		return { id: r.id, name: r.name, kind: r.scope, online: links.isOnline(r.id), domain: await hosting.usableDomain(r), edgeDomain: r.hostingPublicSubdomains ? await hosting.edgeDomain() : null };
	}

	/**
	 * What a workspace's apps are served under on the runner that hosts them. Without a choice (or with one that is no
	 * longer on offer): the runner's default domain, and a name on the edge as well when the runner gives those out.
	 * With one: that domain alone, be it one of the runner's or the edge's.
	 */
	async addressing(ws: WorkspaceRow, host: RunnerRow | null): Promise<Addressing> {
		const { hosting } = this.deps;
		if (!host) return { domain: null, edge: null, current: null, options: [] };
		const own = await hosting.usableDomains(host);
		const edgeDomain = host.hostingPublicSubdomains ? await hosting.edgeDomain() : null;
		const edgeRunner = edgeDomain ? await hosting.edgeRow() : null;
		const options: WorkspaceAppsDomain[] = own.map((domain) => ({ domain, runnerId: host.id, runnerName: host.name, reach: "direct" as const, proxiedBy: null }));
		// The edge's domain belongs to another runner than the one hosting: the edge passes every request on.
		if (edgeDomain && edgeRunner) options.push({ domain: edgeDomain, runnerId: edgeRunner.id, runnerName: edgeRunner.name, reach: host.hostingPublicMode === "tunnel" ? "tunnel" : "direct", proxiedBy: edgeRunner.name });
		const chosen = ws.appsDomain && options.some((o) => o.domain === ws.appsDomain) ? ws.appsDomain : null;
		if (!chosen) return { domain: own[0] ?? null, edge: edgeDomain, current: own[0] ?? edgeDomain, options };
		return chosen === edgeDomain ? { domain: null, edge: edgeDomain, current: chosen, options } : { domain: chosen, edge: null, current: chosen, options };
	}

	protected async context(owner: AppsOwner): Promise<ProjectContext> {
		const { db } = this.deps;
		const own = ownWorkspace(owner);
		const environment = ownEnvironment(owner);
		const row = own ? null : (owner as ContainerRow);
		const [ws] = own ? [own] : await db.select().from(workspace).where(eq(workspace.id, row!.workspaceId));
		const repos: ProjectContext["repos"] = row
			? await db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.dir, ""))).orderBy(repo.slug)
			: (await db.select({ repo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws!.id)).orderBy(repo.slug)).map((r) => ({ repo: r.repo, link: null }));
		// The workspace's own apps are the workspace layer over the org defaults: a project's own layer is that project's.
		const rows = await layerRows(db, { orgId: ws!.orgId, workspaceId: ws!.id, containerId: row?.id ?? null, repoIds: repos.map((r) => r.repo.id) });
		const { apps, hidden } = mergeLayers(rows);
		const mine = { row, ws: ws!, environment };
		const branches = new Map<string, string>();
		if (environment) for (const src of await db.select().from(appEnvironmentSource).where(eq(appEnvironmentSource.environmentId, environment.id))) if (src.branch) branches.set(src.repoId, src.branch);
		const instances = await db.select().from(hostedInstance).where(this.owned(hostedInstance, mine));
		const host = await this.hostingRunnerFor(ws!);
		const { domain, edge: edgeDomain, options } = await this.addressing(ws!, host);
		const labels = new Map((await db.select().from(publicHost).where(and(this.owned(publicHost, mine), isNull(publicHost.publishedPortId)))).flatMap((l) => (l.repoId && l.appName && l.port ? [[labelKey(l.repoId, l.appName, l.port), l.label] as const] : [])));
		const [o] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, ws!.orgId));

		return {
			row,
			environment,
			branches,
			key: row?.id ?? environment?.id ?? ws!.id,

			ws: ws!,
			repos,
			merged: apps.sort((a, b) => a.name.localeCompare(b.name)),
			hidden,
			instances,
			host,
			domain,
			edge: edgeDomain ? { domain: edgeDomain, https: this.deps.hosting.edgeHttps(edgeDomain) } : null,
			domains: options.map((o) => o.domain),
			labels,
			orgSlug: o?.slug ?? "org",
		};
	}

	protected slugOf(ctx: ProjectContext, repoId: string): string {
		return ctx.repos.find((r) => r.repo.id === repoId)?.repo.slug ?? "";
	}

	/** Finds a repository of these apps by its slug, for `<repo>/<name>` references. */
	protected repoIdOf(ctx: ProjectContext): (slug: string) => string | undefined {
		return (slug) => ctx.repos.find((r) => r.repo.slug === slug)?.repo.id;
	}

	/**
	 * An app's hosts: under the runner's verified domain only (a pending one never gives URLs), and its edge names.
	 *
	 * An app that already runs under an address the naming rules no longer make (`api-useyard-app`, which browsers flag
	 * as a lookalike) keeps it until someone renames it: the old address would stop working, so it is never changed
	 * silently (`hostRenameOf`, and the Rename action).
	 */
	protected hostsOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }) {
		const domain = ctx.domain;
		// `<app>-<workspace>` for the workspace's own; the repository goes in only when two of them have an app of that name.
		const names = this.plainNames(ctx, app);
		const fresh = plannedHosts(app.spec, names);
		const instance = ctx.instances.find((i) => i.repoId === app.repoId && i.appName === app.name);
		if (!instance || !domain) return fresh;
		const legacy = plannedHosts(app.spec, { ...names, legacy: true });
		const running = new Set(instance.urls.map((u) => u.host));
		return fresh.map((h, i) => {
			const old = legacy[i];
			return old && old.host !== h.host && old.kind === "domain" && running.has(old.host) ? old : h;
		});
	}

	/** An app's device links, filled in while it and the apps they name run (`renderDeviceLinks`). */
	protected deviceLinksOf(ctx: ProjectContext, app: MergedApp): { deviceLinks: { label: string; url: string }[]; deviceLinksPending: boolean } {
		const runs = (repoId: string | undefined, name: string) => !!repoId && ctx.instances.some((i) => i.repoId === repoId && i.appName === name && i.state === "running");
		const running = (ref: string) => {
			const { repo, name } = parseAppRef(ref);
			return runs(repo === null ? app.repoId : this.repoIdOf(ctx)(repo), name);
		};
		const { links, pending } = renderDeviceLinks(app.spec, app.name, this.siblings(ctx, app.repoId, new Map(), {}), running);
		return { deviceLinks: links, deviceLinksPending: pending };
	}

	/**
	 * A `link` address under a domain whose certificates are issued one host at a time (`http01`) is written in public
	 * Certificate Transparency logs, so its random name is no secret: said on the app's row and in `yard app list`.
	 */
	protected linkWarningOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): string | null {
		if (ctx.host?.hostingTls !== "http01") return null;
		const listed = this.hostsOf(ctx, app).filter((h) => h.visibility === "link" && h.kind === "domain");
		return listed.length ? `${listed.map((h) => h.host).join(", ")} is listed publicly in certificate logs; use the ${ctx.edge?.domain ?? "yrd.sh"} name or a wildcard certificate.` : null;
	}

	/** The address an app keeps and the one a rename would give it, when they differ (a domain-shaped label); else null. */
	protected hostRenameOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): { from: string; to: string } | null {
		const kept = this.hostsOf(ctx, app);
		const instance = ctx.instances.find((i) => i.repoId === app.repoId && i.appName === app.name);
		if (!instance || !ctx.domain) return null;
		const names = this.plainNames(ctx, app);
		const fresh = plannedHosts(app.spec, names);
		const i = kept.findIndex((h, n) => fresh[n] && fresh[n]!.host !== h.host);
		return i < 0 ? null : { from: kept[i]!.host, to: fresh[i]!.host };
	}

	protected plainNames(ctx: ProjectContext, app: { repoId: string; name: string }) {
		const twin = !ctx.row && ctx.merged.some((m) => m.name === app.name && m.repoId !== app.repoId);
		return {
			app: app.name,
			project: ctx.row?.slug ?? null,
			repo: ctx.row || twin ? this.slugOf(ctx, app.repoId) : null,
			workspace: ctx.ws.slug,
			// An environment's apps: `<app>-<environment>-<workspace>`.
			environment: ctx.environment?.slug ?? null,
			defaultVisibility: ctx.row ? ctx.ws.appsPreviewVisibility : ("team" as const),
			domain: ctx.domain,
			https: !!ctx.domain && !/(^|\.)localhost$/.test(ctx.domain),
			edge: ctx.edge ? { ...ctx.edge, label: (port: string) => ctx.labels.get(labelKey(app.repoId, app.name, port)) ?? null } : null,
			label: (port: string) => ctx.labels.get(labelKey(app.repoId, app.name, port)) ?? null,
		};
	}

	/** Gives an app the address the naming rules make, in place of the one it kept: its stored hosts are replaced. */
	protected async renameHosts(ctx: ProjectContext, app: MergedApp): Promise<void> {
		const rename = this.hostRenameOf(ctx, app);
		if (!rename) return;
		const instance = ctx.instances.find((i) => i.repoId === app.repoId && i.appName === app.name)!;
		const urls = instance.urls.map((u) => (u.host === rename.from ? { ...u, host: rename.to, url: u.url.replace(rename.from, rename.to) } : u));
		await this.deps.db.update(hostedInstance).set({ urls }).where(eq(hostedInstance.id, instance.id));
		instance.urls = urls;
	}

	/**
	 * Gives each public port of an app its name on the edge, once: `<app>-<random id>`, or `<app>-<repo>-<org>` when the
	 * org opted into readable names. Refused past the org's cap of public names. A `link` port always gets
	 * `<app>-<10 random characters>`, also without an edge: it is its address under the runner's domain too.
	 */
	protected async ensureLabels(ctx: ProjectContext, app: MergedApp): Promise<void> {
		const isLink = (p: AppSpec["ports"][number]) => portVisibility(app.spec, p, ctx.row ? ctx.ws.appsPreviewVisibility : "team") === "link";
		const wanted = publicPorts(app.spec).filter((p) => ctx.edge || isLink(p));
		if (!wanted.length) return;
		const { db, hosting } = this.deps;
		const missing = wanted.filter((p) => !ctx.labels.has(labelKey(app.repoId, app.name, p.name)));
		const [o] = await db.select({ readable: org.publicReadableNames, suspended: org.publicSuspendedAt }).from(org).where(eq(org.id, ctx.ws.orgId));
		if (ctx.edge && o?.suspended) throw new RequestError(409, "public_suspended", `This organization's free names on ${ctx.edge.domain} are suspended by the instance's admins.`);
		if (missing.length === 0) return;
		if (ctx.edge) {
			const limits = await hosting.limits();
			const [held] = await db.select({ n: count() }).from(publicHost).where(eq(publicHost.orgId, ctx.ws.orgId));
			if ((held?.n ?? 0) + missing.length > limits.orgLabels) {
				throw new RequestError(409, "public_name_limit", `This organization already has ${held?.n ?? 0} of its ${limits.orgLabels} free names on ${ctx.edge.domain}. Reset an app that has one, or give the computer a domain of your own.`);
			}
		}
		const repoSlug = this.slugOf(ctx, app.repoId);
		const several = publicPorts(app.spec).length > 1;
		for (const p of missing) {
			const base = fullSlug([app.name, several ? p.name : null].filter(Boolean).join("-"));
			// An app of the workspace itself asks for `<app>-<workspace>` first, as under a domain of its own; taken, it gets a suffix.
			const readable = !ctx.row ? fullSlug([base, ctx.environment?.slug, ctx.ws.slug].filter(Boolean).join("-")) : o?.readable ? fullSlug([base, repoSlug, ctx.orgSlug].join("-")) : null;
			const link = isLink(p);
			for (let attempt = 0; attempt < 8; attempt++) {
				const suffix = randomLabelPart(link ? LINK_LABEL_CHARS : attempt < 4 ? 8 : 12);
				const label = link
					? `${fullSlug(base.slice(0, 63 - suffix.length - 1)) || "app"}-${suffix}`
					: fullSlug(readable && attempt === 0 ? readable.slice(0, 63) : readable && attempt < 4 ? `${readable.slice(0, 54)}-${suffix.slice(0, 4)}` : `${base.slice(0, 63 - suffix.length - 1)}-${suffix}`);
				if (!validEdgeLabel(label)) continue;
				const [made] = await db.insert(publicHost).values({ label, orgId: ctx.ws.orgId, containerId: ctx.row?.id ?? null, workspaceId: ctx.row ? null : ctx.ws.id, environmentId: ctx.environment?.id ?? null, repoId: app.repoId, appName: app.name, port: p.name }).onConflictDoNothing().returning();
				const kept = made ?? (await db.select().from(publicHost).where(and(this.owned(publicHost, ctx), eq(publicHost.repoId, app.repoId), eq(publicHost.appName, app.name), eq(publicHost.port, p.name))))[0];
				// Taken by another app: try another name. Given to this port by a start running alongside: that one is kept.
				if (kept) {
					ctx.labels.set(labelKey(app.repoId, app.name, p.name), kept.label);
					break;
				}
			}
		}
	}

	instanceDto(row: InstanceRow): AppInstance {
		return {
			id: row.id,
			state: row.state,
			urls: row.urls.map((u) => ({ port: u.port, url: u.url, visibility: u.visibility, kind: u.kind ?? "domain" })),
			sourceSha: row.sourceSha,
			runnerId: row.runnerId,
			startedBy: row.startedBy,
			error: row.error,
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	/** Which paths each app misses on this project's branch (or in the workspace's own copy), asked of the runner; unknown (offline, or a runner too old to look) counts as present. */
	protected async missingPaths(ctx: ProjectContext): Promise<Map<string, string[]>> {
		const out = new Map<string, string[]>();
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !this.deps.links.isOnline(runnerId) || ctx.row?.closedAt) return out;
		await Promise.all(
			ctx.repos.map(async ({ repo: r, link }) => {
				if (link?.stats?.removed) return;
				const apps = ctx.merged.filter((a) => a.repoId === r.id);
				const paths = [...new Set(apps.flatMap((a) => requiredPaths(a.spec)))];
				if (paths.length === 0) return;
				const branch = ctx.branches.get(r.id);
				const result = await this.deps.links.call(runnerId, "container.pathsExist", { workspaceId: ctx.ws.id, slug: ctx.row?.slug ?? null, repo: r.slug, paths, ...(branch ? { branch } : {}) }).catch(() => null);
				if (!result) return;
				for (const a of apps) out.set(`${a.repoId}\u0000${a.name}`, requiredPaths(a.spec).filter((p) => result.missing.includes(p)));
			}),
		);
		return out;
	}



	protected blockedReason(ctx: ProjectContext): string | null {
		const h = ctx.host;
		const { hosting, links } = this.deps;
		if (!h) return "No computer of this organization runs apps. Turn on hosting on one of your computers (Settings → Computers → Hosting).";
		if (!h.hostingEnabled) return `Hosting is off on the computer ${h.name}. Turn it on in the computer's settings, or choose another computer for apps.`;
		if (!links.isOnline(h.id)) return `The computer ${h.name} is offline.`;
		if (!hosting.supported(h)) return `The computer ${h.name} is too old to run apps: update it (yard update).`;
		const problem = hostingProblem(h.name, hosting.state(h.id), h.hostingCapabilities?.docker ?? false);
		if (problem) return problem;
		return null;
	}

	async view(owner: AppsOwner): Promise<ProjectApps> {
		const ctx = await this.context(owner);
		return this.render(ctx, await this.missingPaths(ctx), await this.envIssues(ctx));
	}

	/** The workspace's Apps page: its own apps, and the apps of its open projects that are not stopped. */
	async workspaceView(ws: WorkspaceRow): Promise<WorkspaceApps> {
		return { ...(await this.view({ workspace: ws })), previews: await this.previews(ws) };
	}

	protected async previews(ws: WorkspaceRow): Promise<ProjectPreview[]> {
		const rows = await this.deps.db
			.select({ inst: hostedInstance, ctr: container, repo: repo.slug })
			.from(hostedInstance)
			.innerJoin(container, eq(container.id, hostedInstance.containerId))
			.innerJoin(repo, eq(repo.id, hostedInstance.repoId))
			.where(and(eq(container.workspaceId, ws.id), isNull(container.deletedAt), isNull(container.closedAt), ne(hostedInstance.state, "stopped")))
			.orderBy(container.createdAt, hostedInstance.appName);
		return rows.map((r) => ({ containerId: r.ctr.id, slug: r.ctr.slug, title: r.ctr.title, repo: r.repo, name: r.inst.appName, instance: this.instanceDto(r.inst) }));
	}

	/** How many of the workspace's own apps run right now: the number beside Apps in the sidebar. */
	async runningCount(workspaceId: string): Promise<number> {
		const [found] = await this.deps.db.select({ n: count() }).from(hostedInstance).where(and(isNull(hostedInstance.containerId), eq(hostedInstance.workspaceId, workspaceId), eq(hostedInstance.state, "running")));
		return found?.n ?? 0;
	}

	protected render(ctx: ProjectContext, missing: Map<string, string[]>, envIssues: Map<string, number>): ProjectApps {
		const apps: ResolvedApp[] = ctx.merged.map((a) => {
			const link = ctx.repos.find((r) => r.repo.id === a.repoId)?.link;
			const instance = ctx.instances.find((i) => i.repoId === a.repoId && i.appName === a.name);
			return {
				repo: this.slugOf(ctx, a.repoId),
				repoId: a.repoId,
				name: a.name,
				source: a.row.scope === "container" ? "project" : a.row.scope,
				spec: a.spec,
				overrides: a.overrides,
				missing: missing.get(`${a.repoId}\u0000${a.name}`) ?? [],
				// The workspace's own copy is always there; a project may have dropped its checkout.
				noWorktree: ctx.row ? !link || !!link.stats?.removed : false,
				envIssues: envIssues.get(`${a.repoId}\u0000${a.name}`) ?? 0,
				instance: instance ? this.instanceDto(instance) : null,
				hostRename: this.hostRenameOf(ctx, a),
				linkWarning: this.linkWarningOf(ctx, a),
				...this.deviceLinksOf(ctx, a),
			};
		});
		const h = ctx.host;
		return {
			apps,
			hidden: ctx.hidden.map((x) => ({ repo: this.slugOf(ctx, x.repoId), name: x.name, by: x.by })),
			runsOn: h ? { id: h.id, name: h.name, kind: h.scope === "personal" ? "personal" : "org", online: this.deps.links.isOnline(h.id), domain: ctx.domain, edgeDomain: ctx.edge?.domain ?? null } : null,
			blocked: this.blockedReason(ctx),
		};
	}

	/**
	 * New random addresses for an app's `link` ports: their stored labels go, so the old addresses stop answering, and a
	 * running app restarts on new ones (its routes are replaced). A stopped one gets them at its next start.
	 */
	async rotateLink(owner: AppsOwner, target: AppTarget, actor: { id: string } | null): Promise<ProjectApps> {
		const { db } = this.deps;
		const ctx = await this.context(owner);
		const [app] = this.pick(ctx, target);
		const ports = publicPorts(app!.spec)
			.filter((p) => portVisibility(app!.spec, p, ctx.row ? ctx.ws.appsPreviewVisibility : "team") === "link")
			.map((p) => p.name);
		if (!ports.length) throw new RequestError(409, "no_link_port", `${target.repo}/${target.name} has no port open to anyone with the link ("visibility": "link").`);
		await db.delete(publicHost).where(and(this.owned(publicHost, ctx), eq(publicHost.repoId, app!.repoId), eq(publicHost.appName, app!.name), inArray(publicHost.port, ports)));
		this.deps.hosting.scheduleEdgeSync();
		const instance = ctx.instances.find((i) => i.repoId === app!.repoId && i.appName === app!.name);
		if (instance && instance.state !== "stopped") return this.start(owner, target, actor, { restart: true });
		if (instance) {
			const [next] = await db.update(hostedInstance).set({ urls: instance.urls.filter((u) => !ports.includes(u.port)) }).where(eq(hostedInstance.id, instance.id)).returning();
			await this.announce(next!);
		}
		return this.view(owner);
	}

	protected pick(ctx: ProjectContext, target: AppTarget | null): MergedApp[] {
		if (!target) return ctx.merged;
		const found = ctx.merged.find((a) => a.name === target.name && this.slugOf(ctx, a.repoId) === target.repo);
		if (!found) throw new RequestError(404, "app_not_found", ctx.row ? `This project has no app ${target.repo}/${target.name} (yard app list shows them).` : `This workspace has no app ${target.repo}/${target.name}.`);
		return [found];
	}

	/**
	 * Official hosting shares one machine among orgs: with a cap per org, a start that would pass it is refused. Apps
	 * that already run there (a restart) do not count twice.
	 */
	protected async assertOrgRoom(ctx: ProjectContext, h: RunnerRow, starting: MergedApp[]): Promise<void> {
		const cap = h.scope === "official" ? h.hostingMaxAppsPerOrg : null;
		if (cap === null || starting.length === 0) return;
		const live = ["pending", "fetching", "building", "starting", "running", "sleeping"] as const;
		const rows = await this.deps.db
			.select({ id: hostedInstance.id, repoId: hostedInstance.repoId, appName: hostedInstance.appName, containerId: hostedInstance.containerId, workspaceId: hostedInstance.workspaceId, environmentId: hostedInstance.environmentId })
			.from(hostedInstance)
			.leftJoin(container, eq(container.id, hostedInstance.containerId))
			.innerJoin(workspace, eq(workspace.id, sql`coalesce(${hostedInstance.workspaceId}, ${container.workspaceId})`))
			.where(and(eq(hostedInstance.runnerId, h.id), eq(workspace.orgId, ctx.ws.orgId), inArray(hostedInstance.state, [...live])));
		const mine = new Set(ctx.instances.map((i) => i.id));
		const already = (a: MergedApp) => rows.some((r) => mine.has(r.id) && r.repoId === a.repoId && r.appName === a.name);
		const adding = starting.filter((a) => !already(a)).length;
		if (adding > 0 && rows.length + adding > cap)
			throw new RequestError(409, "official_hosting_full", `${h.name} runs at most ${cap} app${cap === 1 ? "" : "s"} per organization, and this organization runs ${rows.length} there. Stop one first, or turn on hosting on a computer of your own.`);
	}

	protected usableHost(ctx: ProjectContext): RunnerRow {
		const reason = this.blockedReason(ctx);
		if (reason) throw new RequestError(409, "hosting_unavailable", reason);
		return ctx.host!;
	}

	/**
	 * Tells who is looking: a project's instance goes to the project's channel (its Apps view updates in place) and to
	 * its workspace's (the Apps page lists previews); the workspace's own only to the workspace's, with no `containerId`.
	 */
	protected async announce(row: InstanceRow | null, gone?: Place): Promise<void> {
		const { broker } = this.deps;
		const place = row ? (this.placeOf.get(row.id) ?? (await this.place(row.id, null))) : (gone ?? null);
		if (!place) return;
		const payload = { containerId: place.containerId, workspaceId: place.workspaceId, environmentId: place.environmentId, repo: place.repo, name: place.name, instance: row ? this.instanceDto(row) : null };
		if (place.containerId) broker.publish(channels.container(place.containerId), "app.status", payload);
		if (place.workspaceId) broker.publish(channels.workspace(place.workspaceId), "app.status", payload);
	}

	/** Tells every project of a workspace that app configs or env changed. */
	configChanged(workspaceId: string, containerId: string | null): void {
		this.deps.broker.publish(channels.workspace(workspaceId), "app.config", { workspaceId, containerId });
	}
}

/**
 * A project's apps on a runner with hosting (docs/hosting.md): which runner,
 * the source the workspace's runner packs from the worktree, start / stop /
 * restart / reset in dependency order, logs, the data browser, free names on
 * the public edge, and the tickets that let a signed-in person (or a box) open
 * a `team` app. The API runs nothing itself: the workspace's runner packs the
 * source, the hosting runner builds and runs. Official runners never run
 * customer apps: an org needs a runner of its own with hosting on.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { RequestError } from "@yard/shared";
import type { AppInstance, HostingRunnerChoice, ProjectApps, ResolvedApp } from "@yard/shared/contract";
import { type AppSpec, channels, DB_ENGINES, type DbCredentials, type HostedAppRequest, HOSTED_AUTH_PATH, hostedNames, validEdgeLabel } from "@yard/shared/protocol";
import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { container, containerRepo, hostedDbCredential, hostedInstance, org, publicHost, repo, runner, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { keys } from "../storage.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { envRows, layerRows, type MergedApp, mergeLayers, networkAlias, plannedHosts, publicPorts, renderEnv, requiredPaths, type SiblingInfo, startOrder } from "./resolve.ts";

type ContainerRow = typeof container.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;
type InstanceRow = typeof hostedInstance.$inferSelect;
type RepoRow = typeof repo.$inferSelect;

/** A ticket is exchanged for a cookie within this long; the cookie then lasts `SESSION_MS`. */
const TICKET_MS = 5 * 60_000;
const SESSION_MS = 12 * 3600_000;
const SOURCE_TIMEOUT_MS = 10 * 60_000;
/** A hosting runner answers a start once it has fetched and checked the source (`not_on_branch`), before building. */
const START_TIMEOUT_MS = 5 * 60_000;

export interface AppTarget {
	repo: string;
	name: string;
}

interface ProjectContext {
	row: ContainerRow;
	ws: WorkspaceRow;
	repos: { repo: RepoRow; link: typeof containerRepo.$inferSelect }[];
	merged: MergedApp[];
	hidden: { repoId: string; name: string; by: "org" | "workspace" | "project" }[];
	instances: InstanceRow[];
	/** The runner the apps run on, and what it serves under: its usable domain, the public edge. */
	host: RunnerRow | null;
	domain: string | null;
	edge: { domain: string; https: boolean } | null;
	/** Edge labels of this project's apps, by `labelKey`. */
	labels: Map<string, string>;
	orgSlug: string;
}

const labelKey = (repoId: string, app: string, port: string) => `${repoId}\u0000${app}\u0000${port}`;
const LABEL_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const randomLabelPart = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => LABEL_ALPHABET[b % LABEL_ALPHABET.length]).join("");

const b64u = (buf: Buffer) => buf.toString("base64url");

export class Apps {
	private readonly ticketKey: Buffer;
	/** instance id → where it belongs, for log events (they come often). */
	private readonly placeOf = new Map<string, { containerId: string; repo: string; name: string }>();

	constructor(
		private readonly deps: AppDeps,
		masterKey: Buffer,
	) {
		this.ticketKey = createHmac("sha256", masterKey).update("yard-hosted-ticket:v1").digest();
	}

	install(): void {
		const { links, broker } = this.deps;
		links.on("app.status", async (runnerId, status) => {
			const [row] = await this.deps.db
				.update(hostedInstance)
				.set({ state: status.state, error: status.error, ...(status.sourceSha ? { sourceSha: status.sourceSha } : {}), lastActivityAt: new Date() })
				.where(and(eq(hostedInstance.id, status.instanceId), eq(hostedInstance.runnerId, runnerId)))
				.returning();
			if (row) {
				await this.announce(row);
				// Only live instances answer on the edge.
				if (row.urls.some((u) => u.kind === "edge")) this.deps.hosting.scheduleEdgeSync();
			}
		});
		links.on("app.log", async (runnerId, event) => {
			const place = this.placeOf.get(event.instanceId) ?? (await this.place(event.instanceId, runnerId));
			if (!place) return;
			broker.publish(channels.container(place.containerId), "app.log", { containerId: place.containerId, repo: place.repo, name: place.name, instanceId: event.instanceId, lines: event.lines });
		});
		// A runner that comes back says what its apps are doing now.
		links.onStatus((runnerId, online) => {
			if (online) void this.syncRunner(runnerId).catch(() => {});
		});
		links.handle("auth.check", async (runnerId, params) => {
			const checked = await this.checkTicket(params.ticket, params.host, runnerId);
			return checked ? { ok: true, userId: checked.userId, expiresAt: Date.now() + SESSION_MS } : { ok: false, userId: null, expiresAt: null };
		});
		// Closing a project stops its apps; deleting it removes them with their data. Neither waits on an offline runner.
		this.deps.containerClosing.push((row) => this.stop(row, null).then(() => {}, (err) => console.error(JSON.stringify({ tag: "apps_stop_on_close_failed", containerId: row.id, error: String(err) }))));
		this.deps.containerRemoving.push((row) => this.reset(row, null, { keepData: false, force: true }).then(() => {}, (err) => console.error(JSON.stringify({ tag: "apps_reset_on_delete_failed", containerId: row.id, error: String(err) }))));
	}

	private async place(instanceId: string, runnerId: string) {
		const [found] = await this.deps.db.select({ i: hostedInstance, repo: repo.slug }).from(hostedInstance).innerJoin(repo, eq(repo.id, hostedInstance.repoId)).where(and(eq(hostedInstance.id, instanceId), eq(hostedInstance.runnerId, runnerId)));
		if (!found) return null;
		const place = { containerId: found.i.containerId, repo: found.repo, name: found.i.appName };
		this.placeOf.set(instanceId, place);
		return place;
	}

	// ---- reading ----

	/** A runner may host this workspace's apps: never an official one; a personal one only for its owner's workspaces. */
	private mayHost(r: RunnerRow, ws: WorkspaceRow): boolean {
		if (r.scope === "official" || r.hostingEdge) return false;
		if (r.scope === "org") return r.orgId === ws.orgId;
		return ws.runnerId === r.id || (!!r.ownerId && ws.createdBy === r.ownerId);
	}

	/**
	 * The runner a workspace's apps run on: its choice; else its own runner when that hosts; else an org runner with
	 * hosting, one that can run apps right now first. Official runners are never chosen, not even as a fallback: null
	 * then, and `blockedReason` asks for hosting on one of the org's runners.
	 */
	async hostingRunnerFor(ws: WorkspaceRow): Promise<RunnerRow | null> {
		const { db, hosting } = this.deps;
		if (ws.appsRunnerId) {
			const [chosen] = await db.select().from(runner).where(eq(runner.id, ws.appsRunnerId));
			if (chosen && this.mayHost(chosen, ws)) return chosen;
		}
		if (ws.runnerId) {
			const [own] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			if (own?.hostingEnabled && this.mayHost(own, ws)) return own;
		}
		const rows = (await db.select().from(runner).where(and(eq(runner.orgId, ws.orgId), eq(runner.scope, "org"), eq(runner.hostingEnabled, true))).orderBy(runner.createdAt)).filter((r) => this.mayHost(r, ws));
		const usable = (r: RunnerRow) => hosting.canHost(r) && (hosting.state(r.id)?.docker ?? r.hostingCapabilities?.docker ?? false);
		return rows.find(usable) ?? rows[0] ?? null;
	}

	/** Runners a workspace may run its apps on: the org's with hosting, and the person's own personal ones. */
	async hostingChoices(ws: WorkspaceRow, userId: string): Promise<RunnerRow[]> {
		const rows = await this.deps.db
			.select()
			.from(runner)
			.where(and(eq(runner.hostingEnabled, true), or(and(eq(runner.scope, "org"), eq(runner.orgId, ws.orgId)), and(eq(runner.scope, "personal"), eq(runner.ownerId, userId)))))
			.orderBy(runner.scope, runner.createdAt);
		return rows.filter((r) => this.mayHost(r, ws));
	}

	/** How the Apps tab and the settings list a hosting runner. */
	async choiceDto(r: RunnerRow): Promise<HostingRunnerChoice> {
		const { hosting, links } = this.deps;
		return { id: r.id, name: r.name, kind: r.scope === "personal" ? "personal" : "org", online: links.isOnline(r.id), domain: await hosting.usableDomain(r), edgeDomain: r.hostingPublicSubdomains ? await hosting.edgeDomain() : null };
	}

	private async context(row: ContainerRow): Promise<ProjectContext> {
		const { db } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const repos = await db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(eq(containerRepo.containerId, row.id)).orderBy(repo.slug);
		const rows = await layerRows(db, { orgId: ws!.orgId, workspaceId: ws!.id, containerId: row.id, repoIds: repos.map((r) => r.repo.id) });
		const { apps, hidden } = mergeLayers(rows);
		const instances = await db.select().from(hostedInstance).where(eq(hostedInstance.containerId, row.id));
		const host = await this.hostingRunnerFor(ws!);
		const domain = host ? await this.deps.hosting.usableDomain(host) : null;
		const edgeDomain = host?.hostingPublicSubdomains ? await this.deps.hosting.edgeDomain() : null;
		const labels = new Map((await db.select().from(publicHost).where(eq(publicHost.containerId, row.id))).map((l) => [labelKey(l.repoId, l.appName, l.port), l.label]));
		const [o] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, ws!.orgId));
		return {
			row,
			ws: ws!,
			repos,
			merged: apps.sort((a, b) => a.name.localeCompare(b.name)),
			hidden,
			instances,
			host,
			domain,
			edge: edgeDomain ? { domain: edgeDomain, https: this.deps.hosting.edgeHttps(edgeDomain) } : null,
			labels,
			orgSlug: o?.slug ?? "org",
		};
	}

	private slugOf(ctx: ProjectContext, repoId: string): string {
		return ctx.repos.find((r) => r.repo.id === repoId)?.repo.slug ?? "";
	}

	/** An app's hosts: under the runner's verified domain only (a pending one never gives URLs), and its edge names. */
	private hostsOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }) {
		const domain = ctx.domain;
		return plannedHosts(app.spec, {
			app: app.name,
			project: ctx.row.slug,
			repo: this.slugOf(ctx, app.repoId),
			domain,
			// TLS off means an https proxy in front: the URL is https all the same, unless it is a development name.
			https: !!domain && !/(^|\.)localhost$/.test(domain),
			edge: ctx.edge ? { ...ctx.edge, label: (port) => ctx.labels.get(labelKey(app.repoId, app.name, port)) ?? null } : null,
		});
	}

	/**
	 * Gives each public port of an app its name on the edge, once: `<app>-<random id>`, or `<app>-<repo>-<org>` when the
	 * org opted into readable names. Refused past the org's cap of public names.
	 */
	private async ensureLabels(ctx: ProjectContext, app: MergedApp): Promise<void> {
		if (!ctx.edge) return;
		const { db, hosting } = this.deps;
		const missing = publicPorts(app.spec).filter((p) => !ctx.labels.has(labelKey(app.repoId, app.name, p.name)));
		const [o] = await db.select({ readable: org.publicReadableNames, suspended: org.publicSuspendedAt }).from(org).where(eq(org.id, ctx.ws.orgId));
		if (o?.suspended) throw new RequestError(409, "public_suspended", `This organization's free names on ${ctx.edge.domain} are suspended by the instance's admins.`);
		if (missing.length === 0) return;
		const limits = await hosting.limits();
		const [held] = await db.select({ n: count() }).from(publicHost).where(eq(publicHost.orgId, ctx.ws.orgId));
		if ((held?.n ?? 0) + missing.length > limits.orgLabels) {
			throw new RequestError(409, "public_name_limit", `This organization already has ${held?.n ?? 0} of its ${limits.orgLabels} free names on ${ctx.edge.domain}. Reset an app that has one, or give the runner a domain of your own.`);
		}
		const repoSlug = this.slugOf(ctx, app.repoId);
		const several = publicPorts(app.spec).length > 1;
		const tidy = (x: string) => x.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
		for (const p of missing) {
			const base = tidy([app.name, several ? p.name : null].filter(Boolean).join("-"));
			const readable = o?.readable ? tidy([base, repoSlug, ctx.orgSlug].join("-")) : null;
			for (let attempt = 0; attempt < 8; attempt++) {
				const suffix = randomLabelPart(attempt < 4 ? 8 : 12);
				const label = tidy(
					readable && attempt === 0 ? readable.slice(0, 63) : readable && attempt < 4 ? `${readable.slice(0, 54)}-${suffix.slice(0, 4)}` : `${base.slice(0, 63 - suffix.length - 1)}-${suffix}`,
				);
				if (!validEdgeLabel(label)) continue;
				const [made] = await db.insert(publicHost).values({ label, orgId: ctx.ws.orgId, containerId: ctx.row.id, repoId: app.repoId, appName: app.name, port: p.name }).onConflictDoNothing().returning();
				const kept = made ?? (await db.select().from(publicHost).where(and(eq(publicHost.containerId, ctx.row.id), eq(publicHost.repoId, app.repoId), eq(publicHost.appName, app.name), eq(publicHost.port, p.name))))[0];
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

	/** Which paths each app misses on this project's branch, asked of the runner; unknown (offline) counts as present. */
	private async missingPaths(ctx: ProjectContext): Promise<Map<string, string[]>> {
		const out = new Map<string, string[]>();
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !this.deps.links.isOnline(runnerId) || ctx.row.closedAt) return out;
		await Promise.all(
			ctx.repos.map(async ({ repo: r, link }) => {
				if (link.stats?.removed) return;
				const apps = ctx.merged.filter((a) => a.repoId === r.id);
				const paths = [...new Set(apps.flatMap((a) => requiredPaths(a.spec)))];
				if (paths.length === 0) return;
				const result = await this.deps.links.call(runnerId, "container.pathsExist", { workspaceId: ctx.ws.id, slug: ctx.row.slug, repo: r.slug, paths }).catch(() => null);
				if (!result) return;
				for (const a of apps) out.set(`${a.repoId}\u0000${a.name}`, requiredPaths(a.spec).filter((p) => result.missing.includes(p)));
			}),
		);
		return out;
	}

	private blockedReason(ctx: ProjectContext): string | null {
		const h = ctx.host;
		const { hosting, links } = this.deps;
		if (!h) return "No runner of this organization runs apps. Turn on hosting on one of your runners (Settings → Runners → Hosting).";
		if (!h.hostingEnabled) return `Hosting is off on the runner ${h.name}. Turn it on in the runner's settings, or choose another runner for apps.`;
		if (!links.isOnline(h.id)) return `The runner ${h.name} is offline.`;
		if (!hosting.supported(h)) return `The runner ${h.name} is too old to run apps: update it (yard update).`;
		const state = hosting.state(h.id);
		if (!(state?.docker ?? h.hostingCapabilities?.docker ?? false)) return `The runner ${h.name} cannot run apps: Docker is not available on it (yard runner hosting doctor).`;
		return null;
	}

	async view(row: ContainerRow): Promise<ProjectApps> {
		const ctx = await this.context(row);
		return this.render(ctx, await this.missingPaths(ctx));
	}

	private render(ctx: ProjectContext, missing: Map<string, string[]>): ProjectApps {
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
				noWorktree: !link || !!link.stats?.removed,
				instance: instance ? this.instanceDto(instance) : null,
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

	private pick(ctx: ProjectContext, target: AppTarget | null): MergedApp[] {
		if (!target) return ctx.merged;
		const found = ctx.merged.find((a) => a.name === target.name && this.slugOf(ctx, a.repoId) === target.repo);
		if (!found) throw new RequestError(404, "app_not_found", `This project has no app ${target.repo}/${target.name} (yard app list shows them).`);
		return [found];
	}

	private usableHost(ctx: ProjectContext): RunnerRow {
		const reason = this.blockedReason(ctx);
		if (reason) throw new RequestError(409, "hosting_unavailable", reason);
		return ctx.host!;
	}

	private async announce(row: InstanceRow | null, gone?: { containerId: string; repo: string; name: string }): Promise<void> {
		const { db, broker } = this.deps;
		if (!row && gone) {
			broker.publish(channels.container(gone.containerId), "app.status", { ...gone, instance: null });
			return;
		}
		if (!row) return;
		const [r] = await db.select({ slug: repo.slug }).from(repo).where(eq(repo.id, row.repoId));
		this.placeOf.set(row.id, { containerId: row.containerId, repo: r?.slug ?? "", name: row.appName });
		broker.publish(channels.container(row.containerId), "app.status", { containerId: row.containerId, repo: r?.slug ?? "", name: row.appName, instance: this.instanceDto(row) });
	}

	/** Tells every project of a workspace that app configs or env changed. */
	configChanged(workspaceId: string, containerId: string | null): void {
		this.deps.broker.publish(channels.workspace(workspaceId), "app.config", { workspaceId, containerId });
	}

	// ---- lifecycle ----

	/** A database app's credentials: made once per project and app, kept sealed. */
	private async credentials(ctx: ProjectContext, app: MergedApp, create: boolean): Promise<DbCredentials | null> {
		const { db, secrets } = this.deps;
		if (app.spec.kind !== "database" || app.spec.engine === "redis") return null;
		const [found] = await db.select().from(hostedDbCredential).where(and(eq(hostedDbCredential.containerId, ctx.row.id), eq(hostedDbCredential.repoId, app.repoId), eq(hostedDbCredential.appName, app.name)));
		if (found) {
			const raw = await secrets.get("org", ctx.ws.orgId, `app-db:${found.id}`);
			if (raw) return JSON.parse(raw) as DbCredentials;
		}
		if (!create) return null;
		const value: DbCredentials = { user: "app", password: randomBytes(18).toString("base64url"), database: app.name.replace(/-/g, "_").slice(0, 63) || "app" };
		const [row] = found ? [found] : await db.insert(hostedDbCredential).values({ orgId: ctx.ws.orgId, containerId: ctx.row.id, repoId: app.repoId, appName: app.name }).returning();
		await secrets.put("org", ctx.ws.orgId, `app-db:${row!.id}`, JSON.stringify(value));
		return value;
	}

	private volumesOf(ctx: ProjectContext, app: MergedApp): { volume: string; path: string }[] {
		const slug = this.slugOf(ctx, app.repoId);
		const out = app.spec.volumes.map((v) => ({ volume: hostedNames.volume(ctx.row.id, slug, app.name, v.name), path: v.path }));
		if (app.spec.kind === "database" && app.spec.engine) out.unshift({ volume: hostedNames.volume(ctx.row.id, slug, app.name), path: DB_ENGINES[app.spec.engine].dataPath });
		return out;
	}

	/**
	 * Packs a repository's worktree on the workspace's runner. When the apps run on that same runner, the archive goes
	 * straight into its hosting directory (`local:<sha>`), with no bucket; else into the org bucket, and the hosting
	 * runner gets a signed GET.
	 */
	private async source(ctx: ProjectContext, repoSlug: string, host: RunnerRow): Promise<{ url: string; sha: string }> {
		const { storage, links } = this.deps;
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline, so the source cannot be packed.");
		if (host.id === runnerId) {
			const packed = await links.call(runnerId, "container.sourceArchive", { workspaceId: ctx.ws.id, slug: ctx.row.slug, repo: repoSlug, url: null }, { timeoutMs: SOURCE_TIMEOUT_MS });
			return { url: `local:${packed.sha}`, sha: packed.sha };
		}
		const key = keys.hosted(ctx.ws.orgId, ctx.row.id, repoSlug);
		const where = { orgId: ctx.ws.orgId, workspaceId: ctx.ws.id };
		const put = await storage.sign(where, "PUT", key, 1800);
		if (!put) throw new RequestError(409, "storage_required", `The apps run on ${host.name}, another runner than this workspace's, so the source travels through a storage bucket: set one up in Settings → Storage, or turn on hosting on this workspace's own runner.`);
		const packed = await links.call(runnerId, "container.sourceArchive", { workspaceId: ctx.ws.id, slug: ctx.row.slug, repo: repoSlug, url: put }, { timeoutMs: SOURCE_TIMEOUT_MS }).catch((err) => {
			if (err instanceof RequestError && err.code === "unknown_method") throw new RequestError(409, "runner_outdated", "This workspace's runner is too old to pack sources for apps: update the runner (0.10.0 or newer).");
			throw err;
		});
		const get = await storage.sign(where, "GET", key, 3600);
		return { url: get!, sha: packed.sha };
	}

	private siblings(ctx: ProjectContext, repoId: string, creds: Map<string, DbCredentials | null>): SiblingInfo[] {
		return ctx.merged
			.filter((a) => a.repoId === repoId)
			.map((a) => ({
				name: a.name,
				alias: networkAlias(this.slugOf(ctx, repoId), a.name),
				url: this.hostsOf(ctx, a)[0]?.url ?? null,
				kind: a.spec.kind,
				engine: a.spec.engine,
				port: a.spec.ports[0]?.port ?? null,
				db: creds.get(`${repoId}\u0000${a.name}`) ?? null,
			}));
	}

	/** The env each app of a project runs with, as `start` sends it (the agent's `yard app config show` and tests use it too). */
	async envFor(row: ContainerRow, target: AppTarget): Promise<{ env: Record<string, string>; secretNames: string[]; missing: string[] }> {
		const ctx = await this.context(row);
		const [app] = this.pick(ctx, target);
		return this.render1(ctx, app!, await this.credentialMap(ctx, false));
	}

	private async credentialMap(ctx: ProjectContext, create: boolean): Promise<Map<string, DbCredentials | null>> {
		const map = new Map<string, DbCredentials | null>();
		for (const a of ctx.merged) if (a.spec.kind === "database") map.set(`${a.repoId}\u0000${a.name}`, await this.credentials(ctx, a, create));
		return map;
	}

	private async render1(ctx: ProjectContext, app: MergedApp, creds: Map<string, DbCredentials | null>) {
		const { db, secrets } = this.deps;
		const workspaceRows = await envRows(db, { workspaceId: ctx.ws.id, containerId: null });
		const projectRows = await envRows(db, { workspaceId: ctx.ws.id, containerId: ctx.row.id });
		const secretValues = new Map<string, string>();
		for (const r of [...workspaceRows, ...projectRows]) {
			if (!r.secret) continue;
			const value = await secrets.get("org", ctx.ws.orgId, `app-env:${r.id}`);
			if (value !== null) secretValues.set(r.id, value);
		}
		const orgSecrets = new Map<string, string | null>();
		for (const value of Object.values(app.spec.env)) {
			for (const m of value.matchAll(/\{\{\s*secret:([A-Za-z0-9_.-]+)\s*\}\}/g)) orgSecrets.set(m[1]!, await secrets.get("org", ctx.ws.orgId, `app:${m[1]}`));
		}
		return renderEnv({
			spec: app.spec,
			repoId: app.repoId,
			app: app.name,
			hosts: this.hostsOf(ctx, app),
			siblings: this.siblings(ctx, app.repoId, creds),
			layers: { workspace: workspaceRows, project: projectRows, secretValues },
			orgSecret: (name) => orgSecrets.get(name) ?? null,
		});
	}

	/**
	 * Starts one app (and what it depends on that is not running yet) or every app of a project, in dependency
	 * order. `restart` sends the source again: the runner rebuilds only when its sha changed.
	 */
	async start(row: ContainerRow, target: AppTarget | null, actor: { id: string } | null, options: { restart?: boolean } = {}): Promise<ProjectApps> {
		if (row.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it first.");
		const { db, links, hosting } = this.deps;
		const ctx = await this.context(row);
		const h = this.usableHost(ctx);
		const missing = await this.missingPaths(ctx);
		const key = (a: { repoId: string; name: string }) => `${a.repoId}\u0000${a.name}`;
		let wanted = this.pick(ctx, target);
		if (target) {
			// What the app needs comes along, unless it already runs.
			const needed = new Map(wanted.map((a) => [key(a), a]));
			const add = (a: MergedApp) => {
				for (const dep of [...a.spec.dependsOn, ...a.spec.databases.map((d) => d.app)]) {
					const found = ctx.merged.find((m) => m.repoId === a.repoId && m.name === dep);
					const running = ctx.instances.find((i) => found && i.repoId === found.repoId && i.appName === found.name && i.state === "running");
					if (found && !running && !needed.has(key(found))) {
						needed.set(key(found), found);
						add(found);
					}
				}
			};
			for (const a of wanted) add(a);
			wanted = [...needed.values()];
		}
		const notHere = wanted.filter((a) => (missing.get(key(a)) ?? []).length > 0);
		if (target && notHere.some((a) => a.name === target.name)) throw new RequestError(409, "not_on_branch", `${target.repo}/${target.name} is not on this branch: ${missing.get(key(notHere.find((a) => a.name === target.name)!))!.join(", ")} missing. Merge the branch that adds it first.`);
		const creds = await this.credentialMap(ctx, true);
		const sources = new Map<string, { url: string; sha: string }>();
		const ordered = startOrder(wanted.filter((a) => !notHere.includes(a)));
		// Every name on the edge first, so the env (`PUBLIC_URL`, `{{app.<name>.url}}`) is complete for each app.
		for (const app of ctx.merged) if (ordered.includes(app) || ctx.instances.some((i) => i.repoId === app.repoId && i.appName === app.name)) await this.ensureLabels(ctx, app);
		for (const app of ordered) {
			const repoSlug = this.slugOf(ctx, app.repoId);
			const hosts = this.hostsOf(ctx, app);
			const urls = hosts.map((x) => ({ port: x.port, host: x.host, url: x.url, visibility: x.visibility, kind: x.kind }));
			const subdomain = hosts[0]?.host.split(".")[0] ?? networkAlias(repoSlug, app.name);
			const previous = ctx.instances.find((i) => i.repoId === app.repoId && i.appName === app.name);
			// The app ran on another runner (an official one from before, a changed choice): it is taken down there, data kept.
			if (previous && previous.runnerId !== h.id && links.isOnline(previous.runnerId)) {
				await links.call(previous.runnerId, "app.reset", { instanceId: previous.id, volumes: [], keepData: true }, { timeoutMs: 120_000 }).catch(() => {});
			}
			const values = { runnerId: h.id, subdomain, urls, state: "pending" as const, error: null, startedBy: actor?.id ?? null, lastActivityAt: new Date() };
			const [inst] = await db
				.insert(hostedInstance)
				.values({ containerId: row.id, repoId: app.repoId, appName: app.name, ...values })
				.onConflictDoUpdate({ target: [hostedInstance.containerId, hostedInstance.repoId, hostedInstance.appName], set: values })
				.returning();
			await this.announce(inst!);
			try {
				let source: { url: string; sha: string } | null = null;
				if (app.spec.kind !== "database") {
					source = sources.get(repoSlug) ?? (await this.source(ctx, repoSlug, h));
					sources.set(repoSlug, source);
				}
				const rendered = await this.render1(ctx, app, creds);
				const request: HostedAppRequest = {
					instanceId: inst!.id,
					app: { ...app.spec, containerId: row.id, repo: repoSlug, name: app.name },
					network: hostedNames.network(row.id),
					hosts: hosts.map((x) => ({ port: x.port, host: x.host, visibility: x.visibility, edge: x.kind === "edge" })),
					env: rendered.env,
					secretNames: rendered.secretNames,
					source,
					volumes: this.volumesOf(ctx, app),
					db: creds.get(key(app)) ?? null,
				};
				const status = options.restart ? await links.call(h.id, "app.restart", request, { timeoutMs: START_TIMEOUT_MS }) : await links.call(h.id, "app.start", request, { timeoutMs: START_TIMEOUT_MS });
				const [next] = await db.update(hostedInstance).set({ state: status.state, error: status.error, sourceSha: status.sourceSha ?? source?.sha ?? null }).where(eq(hostedInstance.id, inst!.id)).returning();
				await this.announce(next!);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				const [next] = await db.update(hostedInstance).set({ state: "error", error: message }).where(eq(hostedInstance.id, inst!.id)).returning();
				await this.announce(next!);
				// Starting everything goes on past one failure: its row shows the error.
				if (target) throw err;
			}
		}
		if (ctx.edge) hosting.scheduleEdgeSync();
		return this.view(row);
	}

	private async instancesFor(ctx: ProjectContext, target: AppTarget | null): Promise<InstanceRow[]> {
		if (!target) return ctx.instances;
		const r = ctx.repos.find((x) => x.repo.slug === target.repo);
		const found = ctx.instances.filter((i) => i.repoId === r?.repo.id && i.appName === target.name);
		if (found.length === 0 && !ctx.merged.some((a) => a.name === target.name && a.repoId === r?.repo.id)) throw new RequestError(404, "app_not_found", `This project has no app ${target.repo}/${target.name}.`);
		return found;
	}

	/** Stops apps; their containers and volumes stay, so a database keeps its data. */
	async stop(row: ContainerRow, target: AppTarget | null): Promise<ProjectApps> {
		const { db, links } = this.deps;
		const ctx = await this.context(row);
		for (const inst of await this.instancesFor(ctx, target)) {
			if (inst.state === "stopped") continue;
			if (links.isOnline(inst.runnerId)) await links.call(inst.runnerId, "app.stop", { instanceId: inst.id });
			else if (target) throw new RequestError(409, "hosting_unavailable", "The runner these apps run on is offline.");
			const [next] = await db.update(hostedInstance).set({ state: "stopped", error: null }).where(eq(hostedInstance.id, inst.id)).returning();
			await this.announce(next!);
		}
		this.deps.hosting.scheduleEdgeSync();
		return this.view(row);
	}

	/**
	 * Removes apps from their runner: containers, image, logs and the instance. Volumes, database credentials and the
	 * app's names on the edge go too unless `keepData`. `force` (a project being deleted) forgets an instance whose
	 * runner is offline.
	 */
	async reset(row: ContainerRow, target: AppTarget | null, options: { keepData: boolean; force?: boolean }): Promise<ProjectApps | null> {
		const { db, links, secrets } = this.deps;
		const ctx = await this.context(row);
		const instances = await this.instancesFor(ctx, target);
		const appsToReset = target ? this.pick(ctx, target) : ctx.merged;
		for (const inst of instances) {
			const slug = this.slugOf(ctx, inst.repoId);
			const app = ctx.merged.find((a) => a.repoId === inst.repoId && a.name === inst.appName);
			const volumes = app ? this.volumesOf(ctx, app).map((v) => v.volume) : [hostedNames.volume(row.id, slug, inst.appName)];
			if (links.isOnline(inst.runnerId)) await links.call(inst.runnerId, "app.reset", { instanceId: inst.id, volumes, keepData: options.keepData }, { timeoutMs: 120_000 }).catch((err) => {
				if (!options.force) throw err;
			});
			else if (!options.force) throw new RequestError(409, "hosting_unavailable", "The runner these apps run on is offline, so they cannot be reset now.");
			await db.delete(hostedInstance).where(eq(hostedInstance.id, inst.id));
			this.placeOf.delete(inst.id);
			await this.announce(null, { containerId: row.id, repo: slug, name: inst.appName });
		}
		if (!options.keepData) {
			const names = appsToReset.map((a) => ({ repoId: a.repoId, name: a.name }));
			const creds = await db.select().from(hostedDbCredential).where(eq(hostedDbCredential.containerId, row.id));
			for (const c of creds) {
				if (target && !names.some((n) => n.repoId === c.repoId && n.name === c.appName)) continue;
				await secrets.delete("org", ctx.ws.orgId, `app-db:${c.id}`);
				await db.delete(hostedDbCredential).where(eq(hostedDbCredential.id, c.id));
			}
			// Names on the edge go with the data: a reset app gets a new one when it starts again.
			for (const a of appsToReset) await db.delete(publicHost).where(and(eq(publicHost.containerId, row.id), eq(publicHost.repoId, a.repoId), eq(publicHost.appName, a.name)));
		}
		this.deps.hosting.scheduleEdgeSync();
		// The project's network goes with its last app.
		const left = await db.select({ id: hostedInstance.id }).from(hostedInstance).where(eq(hostedInstance.containerId, row.id));
		if (left.length === 0) for (const runnerId of new Set(instances.map((i) => i.runnerId))) if (links.isOnline(runnerId)) await links.call(runnerId, "app.network.remove", { network: hostedNames.network(row.id) }).catch(() => {});
		return options.force ? null : this.view(row);
	}

	// ---- logs and data ----

	private async instanceOf(row: ContainerRow, target: AppTarget): Promise<{ ctx: ProjectContext; app: MergedApp; inst: InstanceRow }> {
		const ctx = await this.context(row);
		const [app] = this.pick(ctx, target);
		const inst = ctx.instances.find((i) => i.repoId === app!.repoId && i.appName === app!.name);
		if (!inst) throw new RequestError(409, "app_not_started", `${target.repo}/${target.name} has not been started in this project.`);
		if (!this.deps.links.isOnline(inst.runnerId)) throw new RequestError(409, "hosting_unavailable", "The runner this app runs on is offline.");
		return { ctx, app: app!, inst };
	}

	async logs(row: ContainerRow, target: AppTarget, since = 0, tail = 500) {
		const { inst } = await this.instanceOf(row, target);
		return this.deps.links.call(inst.runnerId, "app.logs", { instanceId: inst.id, since, tail });
	}

	private async dbTarget(row: ContainerRow, target: AppTarget) {
		const { ctx, app, inst } = await this.instanceOf(row, target);
		if (app.spec.kind !== "database" || !app.spec.engine) throw new RequestError(400, "not_a_database", `${target.repo}/${target.name} is not a database app.`);
		if (inst.state !== "running") throw new RequestError(409, "app_not_running", `${target.repo}/${target.name} is not running: start it first.`);
		return { runnerId: inst.runnerId, base: { instanceId: inst.id, engine: app.spec.engine, db: await this.credentials(ctx, app, false) } };
	}

	async dbTables(row: ContainerRow, target: AppTarget) {
		const { runnerId, base } = await this.dbTarget(row, target);
		return this.deps.links.call(runnerId, "app.db.tables", base);
	}

	async dbRows(row: ContainerRow, target: AppTarget, table: string, offset: number, limit: number) {
		const { runnerId, base } = await this.dbTarget(row, target);
		return this.deps.links.call(runnerId, "app.db.rows", { ...base, table, offset, limit });
	}

	async dbQuery(row: ContainerRow, target: AppTarget, query: string) {
		const { runnerId, base } = await this.dbTarget(row, target);
		return this.deps.links.call(runnerId, "app.db.query", { ...base, sql: query, limit: 500 }, { timeoutMs: 20_000 });
	}

	// ---- tickets for team apps ----

	/** The instance serving a host, with its project. */
	private async byHost(host: string): Promise<{ inst: InstanceRow; ctr: ContainerRow } | null> {
		const { db } = this.deps;
		const [found] = await db
			.select({ inst: hostedInstance, ctr: container })
			.from(hostedInstance)
			.innerJoin(container, eq(container.id, hostedInstance.containerId))
			.where(sql`${hostedInstance.urls} @> ${JSON.stringify([{ host: host.toLowerCase() }])}::jsonb`);
		return found ?? null;
	}

	/**
	 * A short-lived ticket for one app host, for a person who can see the project. Refused like a host that does
	 * not exist otherwise. `onlyContainer` limits it to one project's apps (a box asking).
	 */
	async mintTicket(userId: string, rawUrl: string, onlyContainer?: string): Promise<{ redirect: string; ticket: string; expiresAt: string }> {
		let url: URL;
		try {
			url = new URL(rawUrl);
		} catch {
			throw new RequestError(400, "invalid_url", "Not a URL.");
		}
		const host = url.hostname.toLowerCase();
		const found = await this.byHost(host);
		const access = found && !found.ctr.deletedAt && (!onlyContainer || found.ctr.id === onlyContainer) ? await workspaceAccess(this.deps.db, userId, found.ctr.workspaceId) : null;
		if (!found || !access) throw new RequestError(404, "not_found", "There is no app of yours at this address.");
		const exp = Date.now() + TICKET_MS;
		const body = b64u(Buffer.from(JSON.stringify({ h: host, sub: userId, exp, n: randomBytes(6).toString("base64url") })));
		const ticket = `${body}.${b64u(createHmac("sha256", this.ticketKey).update(body).digest())}`;
		const next = `${url.pathname}${url.search}` || "/";
		const redirect = `${url.protocol}//${url.host}${HOSTED_AUTH_PATH}?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(next)}`;
		return { redirect, ticket, expiresAt: new Date(exp).toISOString() };
	}

	/** A hosting runner asks whether a ticket opens this host: signed by us, unexpired, for this host on that runner, and the person still has access. */
	async checkTicket(ticket: string, host: string, runnerId: string): Promise<{ userId: string } | null> {
		const [body, sig] = ticket.split(".");
		if (!body || !sig) return null;
		const expected = createHmac("sha256", this.ticketKey).update(body).digest();
		const given = Buffer.from(sig, "base64url");
		if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
		let claims: { h: string; sub: string; exp: number };
		try {
			claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
		} catch {
			return null;
		}
		if (claims.exp < Date.now() || claims.h !== host.toLowerCase()) return null;
		const found = await this.byHost(claims.h);
		if (!found || found.inst.runnerId !== runnerId || found.ctr.deletedAt) return null;
		const access = await workspaceAccess(this.deps.db, claims.sub, found.ctr.workspaceId);
		return access ? { userId: claims.sub } : null;
	}

	/** Instances on a runner, for a status sweep when it reconnects (only a runner that speaks hosting has any). */
	async syncRunner(runnerId: string): Promise<void> {
		const { db, links, hosting } = this.deps;
		const rows = await db.select().from(hostedInstance).where(eq(hostedInstance.runnerId, runnerId));
		if (rows.length === 0) return;
		const [r] = await db.select().from(runner).where(eq(runner.id, runnerId));
		if (!r || !hosting.supported(r)) return;
		const { instances } = await links.call(runnerId, "app.status", { instanceIds: rows.map((x) => x.id) });
		for (const s of instances) {
			const [next] = await db.update(hostedInstance).set({ state: s.state, error: s.error, ...(s.sourceSha ? { sourceSha: s.sourceSha } : {}) }).where(and(eq(hostedInstance.id, s.instanceId), inArray(hostedInstance.runnerId, [runnerId]))).returning();
			if (next) await this.announce(next);
		}
		hosting.scheduleEdgeSync();
	}
}

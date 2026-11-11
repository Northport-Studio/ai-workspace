/**
 * A project's apps, and a workspace's own, on a runner with hosting
 * (docs/hosting.md): which runner and which domain,
 * the source the workspace's runner packs from the worktree (or, for an app
 * of the workspace itself, from its own copy of the repository), start / stop /
 * restart / reset in dependency order, logs, the data browser, free names on
 * the public edge, and the tickets that let a signed-in person (or a box) open
 * a `team` app. The API runs nothing itself: the workspace's runner packs the
 * source, the hosting runner builds and runs. Official runners never run
 * customer apps: an org needs a runner of its own with hosting on.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { compareVersions, RequestError } from "@yard/shared";
import type { AppEnvVar, AppInstance, HostingRunnerChoice, ProjectApps, ProjectPreview, ResolvedApp, WorkspaceApps, WorkspaceAppsDomain } from "@yard/shared/contract";
import { type AppSpec, channels, DB_ENGINES, type DbCredentials, type HostedAppRequest, HOSTED_AUTH_PATH, hostedNames, type HostingState, maskSealed, parseAppRef, sealedToken, validEdgeLabel } from "@yard/shared/protocol";
import { newId } from "@yard/shared";
import { sealedAad } from "@yard/shared/vault";
import { customerSecretForRunner, deleteCustomerSecret, requireOpener, type RunnerSecret, type SealedForRunner } from "../vault.ts";
import { and, count, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { assertHostedDomains } from "../licenses.ts";
import { appEnvironment, appEnvironmentSource, container, containerRepo, hostedDbCredential, hostedInstance, org, publicHost, repo, runner, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { keys } from "../storage.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { planIncludes } from "../official-runners.ts";
import { envSecretName, storedOrgSecretNames, storedSecretRows } from "./env.ts";
import { dependenciesOf, type EnvVar, envRows, layerRows, type MergedApp, mergeLayers, missingLine, browserLinkNotes, networkAlias, plannedHosts, portVisibility, publicPorts, renderDeviceLinks, runnerVisibility, renderEnv, requiredPaths, type SiblingInfo, startOrder } from "./resolve.ts";

type ContainerRow = typeof container.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;
type InstanceRow = typeof hostedInstance.$inferSelect;
type RepoRow = typeof repo.$inferSelect;
export type EnvironmentRow = typeof appEnvironment.$inferSelect;

/** A ticket is exchanged for a cookie within this long; the cookie then lasts `SESSION_MS`. */
const TICKET_MS = 5 * 60_000;
const SESSION_MS = 12 * 3600_000;
const SOURCE_TIMEOUT_MS = 10 * 60_000;
/** A hosting runner answers a start once it has fetched and checked the source (`not_on_branch`), before building. */
const START_TIMEOUT_MS = 5 * 60_000;

/** The first runner that packs a workspace's own copy of a repository (`slug` null) and serves more than one domain. */
export const WORKSPACE_APPS_RUNNER_VERSION = "0.24.0";
/** The first runner that packs a branch of the workspace's own copy other than the one it sits on, for an environment. */
export const ENVIRONMENTS_RUNNER_VERSION = "0.50.0";

export interface AppTarget {
	repo: string;
	name: string;
}

/**
 * Whose apps: a project's (its preview, from its worktree), the workspace's own (from its copy of each repository), or
 * one of the workspace's environments (the same apps, from a branch of that copy chosen per repository).
 */
export type AppsOwner = ContainerRow | { workspace: WorkspaceRow; environment?: EnvironmentRow | null };
const ownWorkspace = (o: AppsOwner): WorkspaceRow | null => ("workspace" in o ? o.workspace : null);
const ownEnvironment = (o: AppsOwner): EnvironmentRow | null => ("workspace" in o ? (o.environment ?? null) : null);

/** What a workspace's apps are served under: the domain in use, the edge, and what it can choose among. */
export interface Addressing {
	/** The hosting runner's verified domain the addresses are under; null: none (or the edge alone was chosen). */
	domain: string | null;
	/** The public edge's domain when names on it are given out. */
	edge: string | null;
	/** What the Apps page marks as chosen: the stored choice while on offer, else the default. */
	current: string | null;
	options: WorkspaceAppsDomain[];
}

interface ProjectContext {
	/** The project, or null for the workspace's own apps and an environment's. */
	row: ContainerRow | null;
	/** The environment, or null for a project's apps and the workspace's own. */
	environment: EnvironmentRow | null;
	/** An environment's branch per repository id; a repository not in it runs its base branch. */
	branches: Map<string, string>;
	/** What instances, volumes, the network and credentials are keyed by: the project's id, the environment's, or the workspace's. */
	key: string;
	ws: WorkspaceRow;
	repos: { repo: RepoRow; link: typeof containerRepo.$inferSelect | null }[];
	merged: MergedApp[];
	hidden: { repoId: string; name: string; by: "org" | "workspace" | "project" }[];
	instances: InstanceRow[];
	/** The runner the apps run on, and what it serves under: its usable domain, the public edge. */
	host: RunnerRow | null;
	domain: string | null;
	edge: { domain: string; https: boolean } | null;
	/** Every domain on offer for these apps (the runner's usable ones and the edge's), so a dev server can allow them all. */
	domains: string[];
	/** Edge labels of this project's apps, by `labelKey`. */
	labels: Map<string, string>;
	orgSlug: string;
	/** For the workspace's own apps: the version of the workspace's runner, which packs the source. */
	packerVersion: string | null;
}

/** A database's credentials as the API knows them: the user and database name, and the secret (sealed, or legacy plain JSON). */
interface AppDbCredentials {
	/** Its key in a request's `sealed` (`db:<credId>`). */
	key: string;
	user: string;
	database: string;
	secret: RunnerSecret;
}

const forRunnerRow = (row: { id: string; scope: "user" | "org"; ownerId: string; envelope: string }): SealedForRunner => ({ sealed: row.envelope, aad: sealedAad(row.scope, row.ownerId, row.id) });

/** A database's credentials in a sibling's env: plain, or with the password as a token the runner fills in. */
function dbForEnv(creds: AppDbCredentials | null, sealedOut: Record<string, SealedForRunner>): DbCredentials | null {
	if (!creds) return null;
	if (creds.secret.plain !== undefined) return JSON.parse(creds.secret.plain) as DbCredentials;
	sealedOut[creds.key] = creds.secret.sealed;
	return { user: creds.user, password: sealedToken(creds.key, "password"), database: creds.database };
}

/** A database's own credentials in a runner call: `db` from before the vault, else `sealedDb`. */
function dbParams(creds: AppDbCredentials | null): { db: DbCredentials | null; sealedDb: SealedForRunner | null } {
	if (!creds) return { db: null, sealedDb: null };
	if (creds.secret.plain !== undefined) return { db: JSON.parse(creds.secret.plain) as DbCredentials, sealedDb: null };
	return { db: null, sealedDb: creds.secret.sealed };
}

/**
 * Why a runner with hosting on cannot run apps right now, from what it reported last (`hosting.state`), or null. Docker
 * missing and a proxy that did not start are two different things to fix, so each is said with the runner's own
 * reason instead of both as "no Docker".
 */
export function hostingProblem(name: string, state: Pick<HostingState, "docker" | "dockerReason" | "proxy" | "lastError"> | null, capabilityDocker: boolean): string | null {
	if (!(state?.docker ?? capabilityDocker)) {
		const why = state?.dockerReason ? `: ${state.dockerReason.replace(/[.\s]+$/, "")}` : "";
		return `The runner ${name} cannot run apps: Docker is not available on it${why} (yard runner hosting doctor).`;
	}
	if (state?.proxy === "down" && state.lastError) return `Hosting on the runner ${name} could not start: ${state.lastError.replace(/[.\s]+$/, "")}. The runner retries by itself (yard runner hosting doctor).`;
	return null;
}

/** Where an instance belongs: a project (`containerId`) of a workspace, or the workspace itself. */
interface Place {
	containerId: string | null;
	workspaceId: string | null;
	environmentId: string | null;
	repo: string;
	name: string;
}

const labelKey = (repoId: string, app: string, port: string) => `${repoId}\u0000${app}\u0000${port}`;
const LABEL_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
/** The random part of a `link` port's address: 10 of 32 characters, about 50 bits. */
export const LINK_LABEL_CHARS = 10;
const randomLabelPart = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => LABEL_ALPHABET[b % LABEL_ALPHABET.length]).join("");

const b64u = (buf: Buffer) => buf.toString("base64url");

export class Apps {
	private readonly ticketKey: Buffer;
	/** instance id → where it belongs, for log events (they come often). */
	private readonly placeOf = new Map<string, Place>();
	/** workspace and repository → the restart that follows its copy's head, so two fetches do not restart at once. */
	private readonly following = new Map<string, Promise<void>>();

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
			// A workspace's own app has no channel of its own: its page reads the log (`…/logs?since=`) while it is open.
			if (!place?.containerId) return;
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
		// The workspace's copy of a repository moved (a push to its base branch, a merge): its apps take the new source.
		this.deps.repos.headChanged.push((ws, row) => {
			void this.followHead(ws.id, row.id).catch((err) => console.error(JSON.stringify({ tag: "apps_follow_head_failed", workspaceId: ws.id, repoId: row.id, error: String(err) })));
		});
		// Any fetch: an environment on another branch than the base follows that branch (docs/hosting.md, Environments).
		this.deps.repos.synced.push((ws, row) => {
			void this.followBranches(ws.id, row.id).catch((err) => console.error(JSON.stringify({ tag: "apps_follow_branches_failed", workspaceId: ws.id, repoId: row.id, error: String(err) })));
		});
		// Closing a project stops its apps; deleting it removes them with their data. Neither waits on an offline runner.
		this.deps.containerClosing.push((row) => this.stop(row, null).then(() => {}, (err) => console.error(JSON.stringify({ tag: "apps_stop_on_close_failed", containerId: row.id, error: String(err) }))));
		this.deps.containerRemoving.push((row) => this.reset(row, null, { keepData: false, force: true }).then(() => {}, (err) => console.error(JSON.stringify({ tag: "apps_reset_on_delete_failed", containerId: row.id, error: String(err) }))));
	}

	private async place(instanceId: string, runnerId: string | null) {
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
	private owned(table: { containerId: AnyPgColumn; workspaceId: AnyPgColumn; environmentId: AnyPgColumn }, ctx: Pick<ProjectContext, "row" | "ws" | "environment">) {
		if (ctx.row) return eq(table.containerId, ctx.row.id);
		if (ctx.environment) return and(isNull(table.containerId), eq(table.workspaceId, ctx.ws.id), eq(table.environmentId, ctx.environment.id));
		return and(isNull(table.containerId), eq(table.workspaceId, ctx.ws.id), isNull(table.environmentId));
	}

	// ---- reading ----

	/**
	 * A runner may host this workspace's apps: never the edge; an org's only for that org; a personal one only for its
	 * owner's workspaces; an official one (official hosting) for a workspace on it or an org whose plan includes it.
	 */
	private async mayHost(r: RunnerRow, ws: WorkspaceRow): Promise<boolean> {
		if (r.hostingEdge) return false;
		if (r.scope === "official") return ws.runnerId === r.id || (await planIncludes(this.deps.db, ws.orgId, r));
		if (r.scope === "org") return r.orgId === ws.orgId;
		return ws.runnerId === r.id || (!!r.ownerId && ws.createdBy === r.ownerId);
	}

	private async hostable(rows: RunnerRow[], ws: WorkspaceRow): Promise<RunnerRow[]> {
		const ok = await Promise.all(rows.map((r) => this.mayHost(r, ws)));
		return rows.filter((_, i) => ok[i]);
	}

	/**
	 * The runner a workspace's apps run on: its choice; else its own runner when that hosts; else an org runner with
	 * hosting, one that can run apps right now first; last an official runner with hosting the org's plan includes
	 * (official hosting). The edge is never chosen. None: null, and `blockedReason` asks for hosting on a runner.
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

	/** Runners a workspace may run its apps on: the org's with hosting, the person's own personal ones, and official ones with hosting its plan includes. */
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

	private async context(owner: AppsOwner): Promise<ProjectContext> {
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
		// An app of the workspace itself is packed from the workspace's own copy, which its runner must know how to do.
		const [packer] = !row && ws!.runnerId ? await db.select({ version: runner.version }).from(runner).where(eq(runner.id, ws!.runnerId)) : [];
		return {
			row,
			environment,
			branches,
			key: row?.id ?? environment?.id ?? ws!.id,
			packerVersion: !row && ws!.runnerId ? (this.deps.links.version(ws!.runnerId) ?? packer?.version ?? null) : null,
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

	private slugOf(ctx: ProjectContext, repoId: string): string {
		return ctx.repos.find((r) => r.repo.id === repoId)?.repo.slug ?? "";
	}

	/** Finds a repository of these apps by its slug, for `<repo>/<name>` references. */
	private repoIdOf(ctx: ProjectContext): (slug: string) => string | undefined {
		return (slug) => ctx.repos.find((r) => r.repo.slug === slug)?.repo.id;
	}

	/**
	 * An app's hosts: under the runner's verified domain only (a pending one never gives URLs), and its edge names.
	 *
	 * An app that already runs under an address the naming rules no longer make (`api-useyard-app`, which browsers flag
	 * as a lookalike) keeps it until someone renames it: the old address would stop working, so it is never changed
	 * silently (`hostRenameOf`, and the Rename action).
	 */
	private hostsOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }) {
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
	private deviceLinksOf(ctx: ProjectContext, app: MergedApp): { deviceLinks: { label: string; url: string }[]; deviceLinksPending: boolean } {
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
	private linkWarningOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): string | null {
		if (ctx.host?.hostingTls !== "http01") return null;
		const listed = this.hostsOf(ctx, app).filter((h) => h.visibility === "link" && h.kind === "domain");
		return listed.length ? `${listed.map((h) => h.host).join(", ")} is listed publicly in certificate logs; use the ${ctx.edge?.domain ?? "yrd.sh"} name or a wildcard certificate.` : null;
	}

	/** The address an app keeps and the one a rename would give it, when they differ (a domain-shaped label); else null. */
	private hostRenameOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): { from: string; to: string } | null {
		const kept = this.hostsOf(ctx, app);
		const instance = ctx.instances.find((i) => i.repoId === app.repoId && i.appName === app.name);
		if (!instance || !ctx.domain) return null;
		const names = this.plainNames(ctx, app);
		const fresh = plannedHosts(app.spec, names);
		const i = kept.findIndex((h, n) => fresh[n] && fresh[n]!.host !== h.host);
		return i < 0 ? null : { from: kept[i]!.host, to: fresh[i]!.host };
	}

	private plainNames(ctx: ProjectContext, app: { repoId: string; name: string }) {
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
	private async renameHosts(ctx: ProjectContext, app: MergedApp): Promise<void> {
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
	private async ensureLabels(ctx: ProjectContext, app: MergedApp): Promise<void> {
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
				throw new RequestError(409, "public_name_limit", `This organization already has ${held?.n ?? 0} of its ${limits.orgLabels} free names on ${ctx.edge.domain}. Reset an app that has one, or give the runner a domain of your own.`);
			}
		}
		const repoSlug = this.slugOf(ctx, app.repoId);
		const several = publicPorts(app.spec).length > 1;
		const tidy = (x: string) => x.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
		for (const p of missing) {
			const base = tidy([app.name, several ? p.name : null].filter(Boolean).join("-"));
			// An app of the workspace itself asks for `<app>-<workspace>` first, as under a domain of its own; taken, it gets a suffix.
			const readable = !ctx.row ? tidy([base, ctx.environment?.slug, ctx.ws.slug].filter(Boolean).join("-")) : o?.readable ? tidy([base, repoSlug, ctx.orgSlug].join("-")) : null;
			const link = isLink(p);
			for (let attempt = 0; attempt < 8; attempt++) {
				const suffix = randomLabelPart(link ? LINK_LABEL_CHARS : attempt < 4 ? 8 : 12);
				const label = link
					? `${tidy(base.slice(0, 63 - suffix.length - 1)) || "app"}-${suffix}`
					: tidy(readable && attempt === 0 ? readable.slice(0, 63) : readable && attempt < 4 ? `${readable.slice(0, 54)}-${suffix.slice(0, 4)}` : `${base.slice(0, 63 - suffix.length - 1)}-${suffix}`);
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
	private async missingPaths(ctx: ProjectContext): Promise<Map<string, string[]>> {
		const out = new Map<string, string[]>();
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !this.deps.links.isOnline(runnerId) || ctx.row?.closedAt || this.packerOutdated(ctx)) return out;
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

	private packerOutdated(ctx: ProjectContext): boolean {
		return !ctx.row && !!ctx.packerVersion && compareVersions(ctx.packerVersion, this.packerNeeds(ctx)) < 0;
	}

	/** The runner version that packs these apps' source: an environment on another branch than the base needs a newer one. */
	private packerNeeds(ctx: ProjectContext): string {
		return ctx.environment && ctx.branches.size > 0 ? ENVIRONMENTS_RUNNER_VERSION : WORKSPACE_APPS_RUNNER_VERSION;
	}

	private blockedReason(ctx: ProjectContext): string | null {
		const h = ctx.host;
		const { hosting, links } = this.deps;
		if (!h) return "No runner of this organization runs apps. Turn on hosting on one of your runners (Settings → Runners → Hosting).";
		if (!h.hostingEnabled) return `Hosting is off on the runner ${h.name}. Turn it on in the runner's settings, or choose another runner for apps.`;
		if (!links.isOnline(h.id)) return `The runner ${h.name} is offline.`;
		if (!hosting.supported(h)) return `The runner ${h.name} is too old to run apps: update it (yard update).`;
		const problem = hostingProblem(h.name, hosting.state(h.id), h.hostingCapabilities?.docker ?? false);
		if (problem) return problem;
		if (this.packerOutdated(ctx)) return ctx.environment && ctx.branches.size > 0 ? `This workspace's runner (${ctx.packerVersion}) is too old to run an environment from another branch than the base branch. Update it to ${ENVIRONMENTS_RUNNER_VERSION} or later (yard update).` : `This workspace's runner (${ctx.packerVersion}) is too old to run an app from the workspace's own copy of a repository. Update it to ${WORKSPACE_APPS_RUNNER_VERSION} or later (yard update). Project previews still start.`;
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

	private async previews(ws: WorkspaceRow): Promise<ProjectPreview[]> {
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

	private render(ctx: ProjectContext, missing: Map<string, string[]>, envIssues: Map<string, number>): ProjectApps {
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

	private pick(ctx: ProjectContext, target: AppTarget | null): MergedApp[] {
		if (!target) return ctx.merged;
		const found = ctx.merged.find((a) => a.name === target.name && this.slugOf(ctx, a.repoId) === target.repo);
		if (!found) throw new RequestError(404, "app_not_found", ctx.row ? `This project has no app ${target.repo}/${target.name} (yard app list shows them).` : `This workspace has no app ${target.repo}/${target.name}.`);
		return [found];
	}

	/**
	 * Official hosting shares one machine among orgs: with a cap per org, a start that would pass it is refused. Apps
	 * that already run there (a restart) do not count twice.
	 */
	private async assertOrgRoom(ctx: ProjectContext, h: RunnerRow, starting: MergedApp[]): Promise<void> {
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
			throw new RequestError(409, "official_hosting_full", `${h.name} runs at most ${cap} app${cap === 1 ? "" : "s"} per organization, and this organization runs ${rows.length} there. Stop one first, or turn on hosting on a runner of your own.`);
	}

	private usableHost(ctx: ProjectContext): RunnerRow {
		const reason = this.blockedReason(ctx);
		if (reason) throw new RequestError(409, "hosting_unavailable", reason);
		return ctx.host!;
	}

	/**
	 * Tells who is looking: a project's instance goes to the project's channel (its Apps view updates in place) and to
	 * its workspace's (the Apps page lists previews); the workspace's own only to the workspace's, with no `containerId`.
	 */
	private async announce(row: InstanceRow | null, gone?: Place): Promise<void> {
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

	// ---- lifecycle ----

	/**
	 * A database app's credentials: made once per project and app. With a vault, the password is made on `maker` (the
	 * hosting runner) and comes back sealed (decision 22): the API stores credentials it never saw. A database from
	 * before the vault keeps its master-key credentials until the migration moves them.
	 */
	private async credentials(ctx: ProjectContext, app: MergedApp, maker: RunnerRow | null): Promise<AppDbCredentials | null> {
		const { db, secrets, sealed, vaults, links, env } = this.deps;
		if (app.spec.kind !== "database" || app.spec.engine === "redis") return null;
		const user = "app";
		const database = app.name.replace(/-/g, "_").slice(0, 63) || "app";
		const [found] = await db.select().from(hostedDbCredential).where(and(this.owned(hostedDbCredential, ctx), eq(hostedDbCredential.repoId, app.repoId), eq(hostedDbCredential.appName, app.name)));
		if (found) {
			const secret = await customerSecretForRunner(this.deps, "org", ctx.ws.orgId, `app-db:${found.id}`);
			if (secret?.plain !== undefined) {
				const value = JSON.parse(secret.plain) as DbCredentials;
				return { key: `db:${found.id}`, user: value.user, database: value.database, secret };
			}
			if (secret) return { key: `db:${found.id}`, user, database, secret };
		}
		if (!maker) return null;
		const [row] = found ? [found] : await db.insert(hostedDbCredential).values({ orgId: ctx.ws.orgId, containerId: ctx.row?.id ?? null, workspaceId: ctx.row ? null : ctx.ws.id, environmentId: ctx.environment?.id ?? null, repoId: app.repoId, appName: app.name }).returning();
		const name = `app-db:${row!.id}`;
		const vault = await vaults.forOrg(ctx.ws.orgId);
		const capable = links.capabilities(maker.id)?.vault ?? maker.capabilities?.vault ?? false;
		if (vault && capable) {
			await requireOpener(this.deps, ctx.ws.orgId, maker.id);
			const id = newId("sec");
			const made = await links.call(maker.id, "vault.generateDbCredentials", { vaultId: vault.id, orgId: ctx.ws.orgId, id, user, database });
			const stored = await sealed.put("org", ctx.ws.orgId, name, vault.id, { id, sealed: made.sealed });
			return { key: `db:${row!.id}`, user, database, secret: { sealed: forRunnerRow(stored) } };
		}
		if (env.CUSTOMER_SECRETS_SEALED) throw new RequestError(409, vault ? "runner_outdated" : "vault_not_set_up", vault ? `${maker.name} is too old to make database credentials: update it.` : "Connect a runner to this organization first: database credentials are kept in its vault.");
		const value: DbCredentials = { user, password: randomBytes(18).toString("base64url"), database };
		await secrets.put("org", ctx.ws.orgId, name, JSON.stringify(value));
		return { key: `db:${row!.id}`, user, database, secret: { plain: JSON.stringify(value) } };
	}

	private volumesOf(ctx: ProjectContext, app: MergedApp): { volume: string; path: string }[] {
		const slug = this.slugOf(ctx, app.repoId);
		const out = app.spec.volumes.map((v) => ({ volume: hostedNames.volume(ctx.key, slug, app.name, v.name), path: v.path }));
		if (app.spec.kind === "database" && app.spec.engine) out.unshift({ volume: hostedNames.volume(ctx.key, slug, app.name), path: DB_ENGINES[app.spec.engine].dataPath });
		return out;
	}

	/**
	 * Packs a repository's worktree on the workspace's runner (for an app of the workspace itself: the workspace's own
	 * copy of the repository, as it is on its base branch). When the apps run on that same runner, the archive goes
	 * straight into its hosting directory (`local:<sha>`), with no bucket; else into the org bucket, and the hosting
	 * runner gets a signed GET.
	 */
	private async source(ctx: ProjectContext, repoSlug: string, host: RunnerRow): Promise<{ url: string; sha: string }> {
		const { storage, links } = this.deps;
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline, so the source cannot be packed.");
		if (this.packerOutdated(ctx)) throw new RequestError(409, "runner_update_required", `This workspace's runner (${ctx.packerVersion}) is too old to run ${ctx.environment && ctx.branches.size > 0 ? "an environment from another branch than the base branch" : "an app from the workspace's own copy of a repository"}. Update it to ${this.packerNeeds(ctx)} or later (yard update).`);
		const slug = ctx.row?.slug ?? null;
		const repoId = ctx.repos.find((r) => r.repo.slug === repoSlug)?.repo.id ?? "";
		const branch = ctx.environment ? ctx.branches.get(repoId) : undefined;
		const pack = (url: string | null) =>
			links.call(runnerId, "container.sourceArchive", { workspaceId: ctx.ws.id, slug, repo: repoSlug, url, ...(branch ? { branch } : {}) }, { timeoutMs: SOURCE_TIMEOUT_MS }).catch(async (err) => {
				if (branch && err instanceof RequestError && err.code === "branch_not_found") {
					await this.deps.db.update(appEnvironmentSource).set({ goneAt: new Date() }).where(and(eq(appEnvironmentSource.environmentId, ctx.environment!.id), eq(appEnvironmentSource.repoId, repoId)));
					throw new RequestError(409, "branch_gone", `The branch ${branch} of ${repoSlug} is not on the remote any more. Choose another branch for this environment.`);
				}
				throw err;
			});
		if (host.id === runnerId) {
			const packed = await pack(null);
			return { url: `local:${packed.sha}`, sha: packed.sha };
		}
		const key = keys.hosted(ctx.ws.orgId, ctx.key, repoSlug);
		const where = { orgId: ctx.ws.orgId, workspaceId: ctx.ws.id };
		const put = await storage.sign(where, "PUT", key, 1800);
		if (!put) throw new RequestError(409, "storage_required", `The apps run on ${host.name}, another runner than this workspace's, so the source travels through a storage bucket: set one up in Settings → Storage, or turn on hosting on this workspace's own runner.`);
		const packed = await pack(put).catch((err) => {
			if (err instanceof RequestError && err.code === "unknown_method") throw new RequestError(409, "runner_outdated", "This workspace's runner is too old to pack sources for apps: update the runner (0.10.0 or newer).");
			throw err;
		});
		const get = await storage.sign(where, "GET", key, 3600);
		return { url: get!, sha: packed.sha };
	}

	/** `ports[].forward` as sibling addresses on the project network; one naming an app that is not there is left out. */
	private forwardsOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): HostedAppRequest["forwards"] {
		const out: HostedAppRequest["forwards"] = [];
		for (const p of app.spec.ports) {
			for (const f of p.forward ?? []) {
				const target = ctx.merged.find((a) => a.repoId === app.repoId && a.name === f.app);
				const port = target?.spec.ports.find((x) => (f.port ? x.name === f.port : x.public || x.protocol === "http")) ?? target?.spec.ports[0];
				if (!target || !port) continue;
				out.push({ port: p.name, path: f.path.replace(/\/+$/, ""), url: `http://${networkAlias(this.slugOf(ctx, app.repoId), target.name)}:${port.port}` });
			}
		}
		return out;
	}

	/**
	 * The apps one app can link to: its own repository's by name, and every app of these apps' repositories as
	 * `<repo>/<name>` (`qualified`, never injected or bound as a database).
	 */
	private siblings(ctx: ProjectContext, repoId: string, creds: Map<string, AppDbCredentials | null>, sealedOut: Record<string, SealedForRunner>): SiblingInfo[] {
		const info = (a: MergedApp) => {
			const slug = this.slugOf(ctx, a.repoId);
			const first = this.hostsOf(ctx, a)[0];
			return { alias: networkAlias(slug, a.name), url: first?.url ?? null, visibility: first?.visibility, kind: a.spec.kind, engine: a.spec.engine, port: a.spec.ports[0]?.port ?? null };
		};
		const own = ctx.merged.filter((a) => a.repoId === repoId).map((a) => ({ name: a.name, ...info(a), db: dbForEnv(creds.get(`${repoId}\u0000${a.name}`) ?? null, sealedOut) }));
		const qualified = ctx.merged.map((a) => ({ name: `${this.slugOf(ctx, a.repoId)}/${a.name}`, ...info(a), db: null, qualified: true }));
		return [...own, ...qualified];
	}

	/**
	 * The env each app of a project runs with, as `start` sends it (the agent's `yard app config show` and tests use it
	 * too). Secret values are `•••`: the API holds them sealed, and only the runner that starts the app opens them.
	 */
	async envFor(row: AppsOwner, target: AppTarget): Promise<{ env: Record<string, string>; secretNames: string[]; missing: string[] }> {
		const ctx = await this.context(row);
		const [app] = this.pick(ctx, target);
		const rendered = await this.render1(ctx, app!, await this.credentialMap(ctx, null));
		const secret = new Set(rendered.secretNames);
		return { env: Object.fromEntries(Object.entries(rendered.env).map(([k, v]) => [k, secret.has(k) ? "•••" : maskSealed(v)])), secretNames: rendered.secretNames, missing: rendered.missing };
	}

	/**
	 * One app's env as its Environment section and `yard app env` show it: every variable with its source and status,
	 * secret values left out.
	 */
	async envView(owner: AppsOwner, target: AppTarget): Promise<{ repo: string; app: string; vars: AppEnvVar[]; issues: number }> {
		const ctx = await this.context(owner);
		const [app] = this.pick(ctx, target);
		const { vars } = await this.render1(ctx, app!, await this.credentialMap(ctx, null));
		const order = { "needs-value": 0, "broken-link": 1, ok: 2 } as const;
		return {
			repo: target.repo,
			app: target.name,
			vars: vars
				.map((v) => ({
					name: v.name,
					value: v.secret ? null : maskSealed(v.value),
					// The template of a value that wraps a secret names it without holding it; a secret row has none.
					raw: v.source.kind === "row" && v.secret ? null : v.raw,
					secret: v.secret,
					source: { kind: v.source.kind, app: "app" in v.source ? v.source.app : null, layer: v.source.kind === "row" ? v.source.layer : null, scope: v.source.kind === "row" ? v.source.scope : null },
					status: v.status,
					detail: v.detail,
				}))
				.sort((a, b) => order[a.status] - order[b.status]),
			issues: vars.filter((v) => v.status !== "ok").length,
		};
	}

	/**
	 * How many variables of each app are not `ok`, for the list. Nothing is unsealed for it: which secrets have a
	 * value is read from the store's names, and a database's URL counts as there.
	 */
	private async envIssues(ctx: ProjectContext): Promise<Map<string, number>> {
		const { db } = this.deps;
		const out = new Map<string, number>();
		if (ctx.merged.length === 0) return out;
		const workspaceRows = await envRows(db, { workspaceId: ctx.ws.id, containerId: null });
		const projectRows = await this.lowerEnvRows(ctx);
		const stored = await storedSecretRows(db, ctx.ws.orgId, [...workspaceRows, ...projectRows]);
		const named = [...new Set(ctx.merged.flatMap((a) => Object.values(a.spec.env).flatMap((v) => [...v.matchAll(/\{\{\s*secret:([A-Za-z0-9_.-]+)\s*\}\}/g)].map((m) => m[1]!))))];
		const orgSecrets = new Set([...(await storedOrgSecretNames(db, ctx.ws.orgId, named.map((n) => `app:${n}`)))].map((n) => n.slice(4)));
		const layers = { workspace: workspaceRows, project: projectRows, lower: ctx.environment ? ("environment" as const) : ("project" as const), secretValues: new Map([...stored].map((id) => [id, "set"])) };
		for (const app of ctx.merged) {
			const { vars } = renderEnv({ spec: app.spec, repoId: app.repoId, app: app.name, hosts: this.hostsOf(ctx, app), hostingDomain: ctx.domain ?? ctx.edge?.domain ?? null, hostingDomains: ctx.domains, siblings: this.siblings(ctx, app.repoId, new Map(), {}), layers, orgSecret: (name) => (orgSecrets.has(name) ? "set" : null) });
			out.set(`${app.repoId}\u0000${app.name}`, vars.filter((v) => v.status !== "ok").length);
		}
		return out;
	}

	/** The env layer over the workspace's: the project's, or the environment's; none for the workspace's own apps. */
	private async lowerEnvRows(ctx: ProjectContext) {
		if (ctx.row) return envRows(this.deps.db, { workspaceId: ctx.ws.id, containerId: ctx.row.id });
		if (ctx.environment) return envRows(this.deps.db, { workspaceId: ctx.ws.id, containerId: null, environmentId: ctx.environment.id });
		return [];
	}

	private async credentialMap(ctx: ProjectContext, maker: RunnerRow | null): Promise<Map<string, AppDbCredentials | null>> {
		const map = new Map<string, AppDbCredentials | null>();
		for (const a of ctx.merged) if (a.spec.kind === "database") map.set(`${a.repoId}\u0000${a.name}`, await this.credentials(ctx, a, maker));
		return map;
	}

	/**
	 * Renders one app's env. A secret sealed to the org vault becomes a `sealedToken` and its envelope goes in `sealed`,
	 * for the runner to fill in; one from before the vault (not migrated yet) is still its value.
	 */
	private async render1(ctx: ProjectContext, app: MergedApp, creds: Map<string, AppDbCredentials | null>) {
		const { db } = this.deps;
		const sealed: Record<string, SealedForRunner> = {};
		const valueOf = (key: string, secret: RunnerSecret): string => {
			if (secret.plain !== undefined) return secret.plain;
			sealed[key] = secret.sealed;
			return sealedToken(key);
		};
		const workspaceRows = await envRows(db, { workspaceId: ctx.ws.id, containerId: null });
		const projectRows = await this.lowerEnvRows(ctx);
		const secretValues = new Map<string, string>();
		for (const r of [...workspaceRows, ...projectRows]) {
			if (!r.secret) continue;
			const secret = await customerSecretForRunner(this.deps, "org", ctx.ws.orgId, envSecretName(r.id));
			if (secret) secretValues.set(r.id, valueOf(`env:${r.id}`, secret));
		}
		const orgSecrets = new Map<string, string | null>();
		for (const value of Object.values(app.spec.env)) {
			for (const m of value.matchAll(/\{\{\s*secret:([A-Za-z0-9_.-]+)\s*\}\}/g)) {
				const secret = await customerSecretForRunner(this.deps, "org", ctx.ws.orgId, `app:${m[1]}`);
				orgSecrets.set(m[1]!, secret ? valueOf(`app:${m[1]}`, secret) : null);
			}
		}
		const rendered = renderEnv({
			spec: app.spec,
			repoId: app.repoId,
			app: app.name,
			hosts: this.hostsOf(ctx, app),
			hostingDomain: ctx.domain ?? ctx.edge?.domain ?? null, hostingDomains: ctx.domains,
			siblings: this.siblings(ctx, app.repoId, creds, sealed),
			layers: { workspace: workspaceRows, project: projectRows, lower: ctx.environment ? "environment" : "project", secretValues },
			orgSecret: (name) => orgSecrets.get(name) ?? null,
		});
		return { ...rendered, sealed };
	}

	/**
	 * Starts one app (and what it depends on that is not running yet) or every app of a project (or of the workspace
	 * itself), in dependency order. `restart` sends the source again: the runner rebuilds only when its sha changed.
	 */
	async start(owner: AppsOwner, target: AppTarget | null, actor: { id: string } | null, options: { restart?: boolean; renameHost?: boolean } = {}): Promise<ProjectApps> {
		if (!ownWorkspace(owner) && (owner as ContainerRow).closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it first.");
		const { db, links, hosting } = this.deps;
		const ctx = await this.context(owner);
		const h = this.usableHost(ctx);
		const missing = await this.missingPaths(ctx);
		const key = (a: { repoId: string; name: string }) => `${a.repoId}\u0000${a.name}`;
		let wanted = this.pick(ctx, target);
		if (target) {
			// What the app needs comes along, unless it already runs.
			const needed = new Map(wanted.map((a) => [key(a), a]));
			const add = (a: MergedApp) => {
				for (const found of dependenciesOf(a, ctx.merged, this.repoIdOf(ctx))) {
					const running = ctx.instances.find((i) => i.repoId === found.repoId && i.appName === found.name && i.state === "running");
					if (!running && !needed.has(key(found))) {
						needed.set(key(found), found);
						add(found);
					}
				}
			};
			for (const a of wanted) add(a);
			wanted = [...needed.values()];
		}
		// A person asked for the new address of this app (Rename): from here on it is the one it gets.
		if (options.renameHost && target) for (const a of wanted.filter((m) => m.name === target.name)) await this.renameHosts(ctx, a);
		const notHere = wanted.filter((a) => (missing.get(key(a)) ?? []).length > 0);
		if (target && notHere.some((a) => a.name === target.name)) throw new RequestError(409, "not_on_branch", `${target.repo}/${target.name} is not on this branch: ${missing.get(key(notHere.find((a) => a.name === target.name)!))!.join(", ")} missing. ${ctx.row ? "Merge the branch that adds it first." : "Merge the branch that adds it into the base branch first."}`);
		const creds = await this.credentialMap(ctx, h);
		const sources = new Map<string, { url: string; sha: string }>();
		const ordered = startOrder(
			wanted.filter((a) => !notHere.includes(a)),
			this.repoIdOf(ctx),
		);
		// A release step needs a runner that runs it: an older one would start the app without its migrations.
		if (ordered.some((a) => a.spec.release?.trim()) && !(links.capabilities(h.id)?.hosting?.release ?? h.capabilities?.hosting?.release ?? false)) {
			throw new RequestError(409, "runner_too_old", `${h.name} cannot run release steps. Update ${h.name} to run release steps (yard update).`);
		}
		/** Instance ids of the apps started in this call, so the next ones can wait for them. */
		const startedHere = new Map<string, string>();
		await this.assertOrgRoom(ctx, h, ordered);
		// Names on the public edge are for people with a license (lib/licenses.ts).
		if (ctx.edge && actor && ordered.some((a) => publicPorts(a.spec).length > 0)) {
			const [o] = await db.select().from(org).where(eq(org.id, ctx.ws.orgId));
			if (o) await assertHostedDomains(db, o, actor.id);
		}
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
			const [inst] = ctx.row
				? await db
						.insert(hostedInstance)
						.values({ containerId: ctx.row.id, repoId: app.repoId, appName: app.name, ...values })
						.onConflictDoUpdate({ target: [hostedInstance.containerId, hostedInstance.repoId, hostedInstance.appName], set: values })
						.returning()
				: ctx.environment
					? await db
							.insert(hostedInstance)
							.values({ containerId: null, workspaceId: ctx.ws.id, environmentId: ctx.environment.id, repoId: app.repoId, appName: app.name, ...values })
							.onConflictDoUpdate({ target: [hostedInstance.environmentId, hostedInstance.repoId, hostedInstance.appName], targetWhere: sql`${hostedInstance.environmentId} is not null`, set: values })
							.returning()
					: await db
							.insert(hostedInstance)
							.values({ containerId: null, workspaceId: ctx.ws.id, repoId: app.repoId, appName: app.name, ...values })
							.onConflictDoUpdate({ target: [hostedInstance.workspaceId, hostedInstance.repoId, hostedInstance.appName], targetWhere: sql`${hostedInstance.containerId} is null and ${hostedInstance.environmentId} is null`, set: values })
							.returning();
			await this.announce(inst!);
			startedHere.set(key(app), inst!.id);
			try {
				let source: { url: string; sha: string } | null = null;
				if (app.spec.kind !== "database") {
					source = sources.get(repoSlug) ?? (await this.source(ctx, repoSlug, h));
					sources.set(repoSlug, source);
				}
				const rendered = await this.render1(ctx, app, creds);
				const own = creds.get(key(app)) ?? null;
				// What it waits for on the runner: the dependencies started here, or already live on that runner.
				const after: HostedAppRequest["after"] = [];
				const skipped: string[] = [];
				for (const dep of dependenciesOf(app, ctx.merged, this.repoIdOf(ctx))) {
					const label = dep.repoId === app.repoId ? dep.name : `${this.slugOf(ctx, dep.repoId)}/${dep.name}`;
					if ((missing.get(key(dep)) ?? []).length > 0) {
						skipped.push(label);
						continue;
					}
					const id = startedHere.get(key(dep)) ?? ctx.instances.find((i) => i.repoId === dep.repoId && i.appName === dep.name && i.runnerId === h.id && i.state !== "stopped")?.id;
					if (id) after.push({ instanceId: id, name: label });
				}
				if (Object.keys(rendered.sealed).length || own?.secret.sealed) await requireOpener(this.deps, ctx.ws.orgId, h.id);
				const request: HostedAppRequest = {
					instanceId: inst!.id,
					app: { ...app.spec, containerId: ctx.key, repo: repoSlug, name: app.name },
					network: hostedNames.network(ctx.key),
					hosts: hosts.map((x) => ({ port: x.port, host: x.host, visibility: runnerVisibility(x.visibility), edge: x.kind === "edge" })),
					forwards: this.forwardsOf(ctx, app),
					env: rendered.env,
					sealed: rendered.sealed,
					secretNames: rendered.secretNames,
					// Said in the app's log, not refused: an app may well run without an optional key.
					notices: [missingLine(rendered.vars), ...browserLinkNotes(rendered.vars, this.siblings(ctx, app.repoId, new Map(), {})), ...skipped.map((d) => `note: ${d} is not on this branch, so this app starts without it`)].filter((line): line is string => !!line),
					after,
					source,
					volumes: this.volumesOf(ctx, app),
					...dbParams(own),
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
		await this.recordHeads(ctx, ordered.filter((a) => a.spec.kind !== "database").map((a) => a.repoId)).catch(() => {});
		return this.view(owner);
	}

	/**
	 * Restarts the workspace's own apps of a repository that are not stopped, in dependency order, once its copy moved
	 * to a new head: each gets the new source, which the hosting runner builds. Databases keep running. A fetch that
	 * lands while a restart runs waits for it, then restarts again with what is newest.
	 */
	async followHead(workspaceId: string, repoId: string): Promise<void> {
		const key = `${workspaceId}\u0000${repoId}`;
		const run = (this.following.get(key) ?? Promise.resolve()).catch(() => {}).then(() => this.restartFromHead(workspaceId, repoId));
		this.following.set(key, run);
		try {
			await run;
		} finally {
			if (this.following.get(key) === run) this.following.delete(key);
		}
	}

	private async restartFromHead(workspaceId: string, repoId: string): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws) return;
		await this.restartLive({ workspace: ws }, repoId);
		// Environments that run this repository's base branch follow it too, one at a time.
		for (const environment of await db.select().from(appEnvironment).where(eq(appEnvironment.workspaceId, workspaceId)).orderBy(appEnvironment.createdAt)) {
			const [own] = await db.select().from(appEnvironmentSource).where(and(eq(appEnvironmentSource.environmentId, environment.id), eq(appEnvironmentSource.repoId, repoId)));
			if (!own?.branch) await this.restartLive({ workspace: ws, environment }, repoId);
		}
	}

	/** An environment's branch of a repository changed: its running apps take the new source. */
	restartRepo(owner: AppsOwner, repoId: string): Promise<void> {
		return this.restartLive(owner, repoId);
	}

	/** Restarts an owner's apps of a repository that are not stopped, in dependency order, so they take the newest source. Databases keep running. */
	private async restartLive(owner: AppsOwner, repoId: string): Promise<void> {
		const ctx = await this.context(owner);
		const slug = this.slugOf(ctx, repoId);
		const live = (a: MergedApp) => ctx.instances.find((i) => i.repoId === repoId && i.appName === a.name && i.state !== "stopped");
		for (const app of startOrder(ctx.merged.filter((a) => a.repoId === repoId && a.spec.kind !== "database" && live(a)), this.repoIdOf(ctx))) {
			const startedBy = live(app)?.startedBy;
			// One that fails says so on its row; the others still take the new source.
			await this.start(owner, { repo: slug, name: app.name }, startedBy ? { id: startedBy } : null, { restart: true }).catch((err) =>
				console.error(JSON.stringify({ tag: "apps_follow_head_restart_failed", workspaceId: ctx.ws.id, environmentId: ctx.environment?.id ?? null, repo: slug, app: app.name, error: String(err) })),
			);
		}
	}

	/**
	 * The heads of a repository's branches in the workspace's copy as last fetched (`repo.branches` without auth asks
	 * nothing of the remote), or null when the runner cannot say.
	 */
	private async branchHeads(ws: WorkspaceRow, repoSlug: string): Promise<Map<string, string> | null> {
		const { links } = this.deps;
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) return null;
		const answer = await links.call(ws.runnerId, "repo.branches", { workspaceId: ws.id, slug: repoSlug }).catch(() => null);
		if (!answer?.details) return null;
		return new Map(answer.details.map((d) => [d.name, d.commit]));
	}

	/**
	 * After a fetch of a repository: every environment on another branch of it than the base compares that branch's
	 * head with the one its apps were packed from. Moved: its running apps restart with the new source (stopped ones
	 * stay stopped). Gone from the remote: the apps keep running on what they have and the environment says so.
	 */
	async followBranches(workspaceId: string, repoId: string): Promise<void> {
		const key = `${workspaceId}\u0000${repoId}`;
		const run = (this.following.get(key) ?? Promise.resolve()).catch(() => {}).then(() => this.restartFromBranches(workspaceId, repoId));
		this.following.set(key, run);
		try {
			await run;
		} finally {
			if (this.following.get(key) === run) this.following.delete(key);
		}
	}

	private async restartFromBranches(workspaceId: string, repoId: string): Promise<void> {
		const { db } = this.deps;
		const rows = await db
			.select({ environment: appEnvironment, source: appEnvironmentSource })
			.from(appEnvironmentSource)
			.innerJoin(appEnvironment, eq(appEnvironment.id, appEnvironmentSource.environmentId))
			.where(and(eq(appEnvironment.workspaceId, workspaceId), eq(appEnvironmentSource.repoId, repoId)))
			.orderBy(appEnvironment.createdAt);
		const onBranch = rows.filter((r) => r.source.branch);
		if (onBranch.length === 0) return;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, workspaceId));
		const [r] = await db.select().from(repo).where(eq(repo.id, repoId));
		if (!ws || !r) return;
		const heads = await this.branchHeads(ws, r.slug);
		if (!heads) return;
		for (const { environment, source } of onBranch) {
			const head = heads.get(source.branch!) ?? null;
			const where = and(eq(appEnvironmentSource.environmentId, environment.id), eq(appEnvironmentSource.repoId, repoId));
			if (!head) {
				if (!source.goneAt) {
					await db.update(appEnvironmentSource).set({ goneAt: new Date() }).where(where);
					this.environmentsChanged(workspaceId);
				}
				continue;
			}
			if (head === source.headSha && !source.goneAt) continue;
			await db.update(appEnvironmentSource).set({ headSha: head, goneAt: null }).where(where);
			if (source.goneAt) this.environmentsChanged(workspaceId);
			// The first head seen is where the apps already are; only a move restarts them.
			if (source.headSha && head !== source.headSha) await this.restartLive({ workspace: ws, environment }, repoId);
		}
	}

	/**
	 * Notes the head of each branch an environment's apps were just packed from, so a later fetch can tell that it
	 * moved. Best effort: a runner that cannot say leaves the head unknown, and the next fetch records it.
	 */
	private async recordHeads(ctx: ProjectContext, repoIds: string[]): Promise<void> {
		if (!ctx.environment) return;
		for (const repoId of new Set(repoIds)) {
			const branch = ctx.branches.get(repoId);
			if (!branch) continue;
			const heads = await this.branchHeads(ctx.ws, this.slugOf(ctx, repoId));
			const head = heads?.get(branch);
			if (head) await this.deps.db.update(appEnvironmentSource).set({ headSha: head, goneAt: null }).where(and(eq(appEnvironmentSource.environmentId, ctx.environment.id), eq(appEnvironmentSource.repoId, repoId)));
		}
	}

	/** Tells the Apps page that a workspace's environments changed (made, renamed, a branch changed or gone, removed). */
	environmentsChanged(workspaceId: string): void {
		this.deps.broker.publish(channels.workspace(workspaceId), "app.environments", { workspaceId });
	}

	private async instancesFor(ctx: ProjectContext, target: AppTarget | null): Promise<InstanceRow[]> {
		if (!target) return ctx.instances;
		const r = ctx.repos.find((x) => x.repo.slug === target.repo);
		const found = ctx.instances.filter((i) => i.repoId === r?.repo.id && i.appName === target.name);
		if (found.length === 0 && !ctx.merged.some((a) => a.name === target.name && a.repoId === r?.repo.id)) throw new RequestError(404, "app_not_found", `This ${ctx.row ? "project" : "workspace"} has no app ${target.repo}/${target.name}.`);
		return found;
	}

	/** Stops apps; their containers and volumes stay, so a database keeps its data. */
	async stop(owner: AppsOwner, target: AppTarget | null): Promise<ProjectApps> {
		const { db, links } = this.deps;
		const ctx = await this.context(owner);
		for (const inst of await this.instancesFor(ctx, target)) {
			if (inst.state === "stopped") continue;
			if (links.isOnline(inst.runnerId)) await links.call(inst.runnerId, "app.stop", { instanceId: inst.id });
			else if (target) throw new RequestError(409, "hosting_unavailable", "The runner these apps run on is offline.");
			const [next] = await db.update(hostedInstance).set({ state: "stopped", error: null }).where(eq(hostedInstance.id, inst.id)).returning();
			await this.announce(next!);
		}
		this.deps.hosting.scheduleEdgeSync();
		return this.view(owner);
	}

	/**
	 * Stops every app on one runner, data kept (a runner promoted with its hosting turned off): the next start runs
	 * them on whichever runner hosts for their workspace. An offline runner's apps are marked stopped all the same.
	 */
	async stopOnRunner(runnerId: string): Promise<number> {
		const { db, links } = this.deps;
		const rows = await db.select().from(hostedInstance).where(and(eq(hostedInstance.runnerId, runnerId), ne(hostedInstance.state, "stopped")));
		for (const inst of rows) {
			if (links.isOnline(runnerId)) await links.call(runnerId, "app.stop", { instanceId: inst.id }).catch((err) => console.error(JSON.stringify({ tag: "app_stop_failed", instanceId: inst.id, error: String(err) })));
			const [next] = await db.update(hostedInstance).set({ state: "stopped", error: null }).where(eq(hostedInstance.id, inst.id)).returning();
			await this.announce(next!);
		}
		this.deps.hosting.scheduleEdgeSync();
		return rows.length;
	}

	/**
	 * Removes apps from their runner: containers, image, logs and the instance. Volumes, database credentials and the
	 * app's names on the edge go too unless `keepData`. `force` (a project being deleted) forgets an instance whose
	 * runner is offline.
	 */
	async reset(owner: AppsOwner, target: AppTarget | null, options: { keepData: boolean; force?: boolean }): Promise<ProjectApps | null> {
		const { db, links } = this.deps;
		const ctx = await this.context(owner);
		const instances = await this.instancesFor(ctx, target);
		const appsToReset = target ? this.pick(ctx, target) : ctx.merged;
		for (const inst of instances) {
			const slug = this.slugOf(ctx, inst.repoId);
			const app = ctx.merged.find((a) => a.repoId === inst.repoId && a.name === inst.appName);
			const volumes = app ? this.volumesOf(ctx, app).map((v) => v.volume) : [hostedNames.volume(ctx.key, slug, inst.appName)];
			if (links.isOnline(inst.runnerId)) await links.call(inst.runnerId, "app.reset", { instanceId: inst.id, volumes, keepData: options.keepData }, { timeoutMs: 120_000 }).catch((err) => {
				if (!options.force) throw err;
			});
			else if (!options.force) throw new RequestError(409, "hosting_unavailable", "The runner these apps run on is offline, so they cannot be reset now.");
			await db.delete(hostedInstance).where(eq(hostedInstance.id, inst.id));
			this.placeOf.delete(inst.id);
			await this.announce(null, { containerId: ctx.row?.id ?? null, workspaceId: ctx.ws.id, environmentId: ctx.environment?.id ?? null, repo: slug, name: inst.appName });
		}
		if (!options.keepData) {
			const names = appsToReset.map((a) => ({ repoId: a.repoId, name: a.name }));
			const creds = await db.select().from(hostedDbCredential).where(this.owned(hostedDbCredential, ctx));
			for (const c of creds) {
				if (target && !names.some((n) => n.repoId === c.repoId && n.name === c.appName)) continue;
				await deleteCustomerSecret(this.deps, "org", ctx.ws.orgId, `app-db:${c.id}`);
				await db.delete(hostedDbCredential).where(eq(hostedDbCredential.id, c.id));
			}
			// Names on the edge go with the data: a reset app gets a new one when it starts again.
			for (const a of appsToReset) await db.delete(publicHost).where(and(this.owned(publicHost, ctx), eq(publicHost.repoId, a.repoId), eq(publicHost.appName, a.name)));
		}
		this.deps.hosting.scheduleEdgeSync();
		// The project's network goes with its last app.
		const left = await db.select({ id: hostedInstance.id }).from(hostedInstance).where(this.owned(hostedInstance, ctx));
		if (left.length === 0) for (const runnerId of new Set(instances.map((i) => i.runnerId))) if (links.isOnline(runnerId)) await links.call(runnerId, "app.network.remove", { network: hostedNames.network(ctx.key) }).catch(() => {});
		return options.force ? null : this.view(owner);
	}

	// ---- logs and data ----

	private async instanceOf(row: AppsOwner, target: AppTarget): Promise<{ ctx: ProjectContext; app: MergedApp; inst: InstanceRow }> {
		const ctx = await this.context(row);
		const [app] = this.pick(ctx, target);
		const inst = ctx.instances.find((i) => i.repoId === app!.repoId && i.appName === app!.name);
		if (!inst) throw new RequestError(409, "app_not_started", `${target.repo}/${target.name} has not been started in this ${ctx.row ? "project" : "workspace"}.`);
		if (!this.deps.links.isOnline(inst.runnerId)) throw new RequestError(409, "hosting_unavailable", "The runner this app runs on is offline.");
		return { ctx, app: app!, inst };
	}

	async logs(row: AppsOwner, target: AppTarget, since = 0, tail = 500) {
		const { inst } = await this.instanceOf(row, target);
		return this.deps.links.call(inst.runnerId, "app.logs", { instanceId: inst.id, since, tail });
	}

	/** Where a shell in this app's container runs: its runner and instance. The app must be running. */
	async terminalTarget(row: AppsOwner, target: AppTarget): Promise<{ runnerId: string; instanceId: string; workspaceId: string }> {
		const { ctx, inst } = await this.instanceOf(row, target);
		if (inst.state !== "running") throw new RequestError(409, "app_not_running", `${target.repo}/${target.name} is not running: start it first.`);
		return { runnerId: inst.runnerId, instanceId: inst.id, workspaceId: ctx.ws.id };
	}

	private async dbTarget(row: ContainerRow, target: AppTarget) {
		const { ctx, app, inst } = await this.instanceOf(row, target);
		if (app.spec.kind !== "database" || !app.spec.engine) throw new RequestError(400, "not_a_database", `${target.repo}/${target.name} is not a database app.`);
		if (inst.state !== "running") throw new RequestError(409, "app_not_running", `${target.repo}/${target.name} is not running: start it first.`);
		const creds = await this.credentials(ctx, app, null);
		if (creds?.secret.sealed) await requireOpener(this.deps, ctx.ws.orgId, inst.runnerId);
		return { runnerId: inst.runnerId, base: { instanceId: inst.id, engine: app.spec.engine, ...dbParams(creds) } };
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

	/** The instance serving a host, with its project (null for a workspace's own app) and the workspace whose members may open it. */
	private async byHost(host: string): Promise<{ inst: InstanceRow; ctr: ContainerRow | null; workspaceId: string } | null> {
		const { db } = this.deps;
		const [found] = await db
			.select({ inst: hostedInstance, ctr: container })
			.from(hostedInstance)
			.leftJoin(container, eq(container.id, hostedInstance.containerId))
			.where(sql`${hostedInstance.urls} @> ${JSON.stringify([{ host: host.toLowerCase() }])}::jsonb`);
		const workspaceId = found?.inst.workspaceId ?? found?.ctr?.workspaceId;
		// A project that was deleted opens nothing.
		if (!found || !workspaceId || found.ctr?.deletedAt) return null;
		return { inst: found.inst, ctr: found.ctr, workspaceId };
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
		// A private preview of a port in a box is signed in the same way, by its own module.
		if (this.deps.previews.owns(host)) return this.deps.previews.mintTicket(userId, rawUrl, onlyContainer);
		const found = (await this.byHost(host)) ?? (await this.deps.publishedPorts.byHost(host));
		const access = found && (!onlyContainer || found.ctr?.id === onlyContainer) ? await workspaceAccess(this.deps.db, userId, found.workspaceId) : null;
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
		// An app's host, or a port of a box published for the team (docs/previews.md, Publishing a port).
		const app = await this.byHost(claims.h);
		const found = app ? { runnerId: app.inst.runnerId, workspaceId: app.workspaceId } : await this.deps.publishedPorts.byHost(claims.h);
		if (!found || found.runnerId !== runnerId) return null;
		const access = await workspaceAccess(this.deps.db, claims.sub, found.workspaceId);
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

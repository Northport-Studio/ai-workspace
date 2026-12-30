import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { RequestError } from "@yard/shared";
import type { ProjectApps } from "@yard/shared/contract";
import { channels, HOSTED_AUTH_PATH, hostedNames } from "@yard/shared/protocol";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { container, hostedDbCredential, hostedInstance, publicHost, runner } from "../../db/schema/index.ts";
import { bundleByHost } from "../hosted-apps.ts";
import { deleteCustomerSecret, requireOpener } from "../vault.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { type AppsOwner, type AppTarget, b64u, type ContainerRow, dbParams, type InstanceRow, type ProjectContext, SESSION_MS, TICKET_MS } from "./lifecycle/helpers.ts";
import { AppsRun } from "./lifecycle/run.ts";
import type { MergedApp } from "./resolve.ts";

export { type EnvironmentRow, hostingProblem } from "./lifecycle/helpers.ts";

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
 *
 * Where apps run, their names and the Apps page are in `lifecycle/base.ts`; starting and restarting them in
 * `lifecycle/run.ts`; this file wires them up, stops and resets them, and holds the data browser and the tickets.
 */
export class Apps extends AppsRun {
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
			else if (target) throw new RequestError(409, "hosting_unavailable", "The computer these apps run on is offline.");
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
			else if (!options.force) throw new RequestError(409, "hosting_unavailable", "The computer these apps run on is offline, so they cannot be reset now.");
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
		if (!this.deps.links.isOnline(inst.runnerId)) throw new RequestError(409, "hosting_unavailable", "The computer this app runs on is offline.");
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
		// A `.app` bundle's address (A70, `lib/hosted-apps.ts`) has no project box: never one for a box asking.
		const found = (await this.byHost(host)) ?? (await this.deps.publishedPorts.byHost(host)) ?? (onlyContainer ? null : await bundleByHost(this.deps.db, host).then((b) => (b ? { workspaceId: b.workspaceId, ctr: null } : null)));
		const access = found && (!onlyContainer || found.ctr?.id === onlyContainer) ? await workspaceAccess(this.deps.db, userId, found.workspaceId) : null;
		if (!found || !access) throw new RequestError(404, "not_found", "There is no app of yours at this address.");
		return this.signTicket(url, host, userId);
	}

	/** A ticket for someone who gave a `password` app's password (`guest:<app id>`), who need not be signed in (A70). */
	async mintGuestTicket(appId: string, rawUrl: string): Promise<{ redirect: string; ticket: string; expiresAt: string }> {
		const url = new URL(rawUrl);
		return this.signTicket(url, url.hostname.toLowerCase(), `guest:${appId}`);
	}

	private signTicket(url: URL, host: string, userId: string): { redirect: string; ticket: string; expiresAt: string } {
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
		const bundle = app ? null : await bundleByHost(this.deps.db, claims.h);
		const found = app ? { runnerId: app.inst.runnerId, workspaceId: app.workspaceId } : ((await this.deps.publishedPorts.byHost(claims.h)) ?? bundle);
		if (!found || found.runnerId !== runnerId) return null;
		// Whoever gave a password app's password opens that app, and only it.
		if (claims.sub.startsWith("guest:")) return bundle && bundle.access === "password" && claims.sub === `guest:${bundle.appId}` ? { userId: claims.sub } : null;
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

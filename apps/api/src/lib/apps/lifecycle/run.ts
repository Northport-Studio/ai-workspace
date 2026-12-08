import { randomBytes } from "node:crypto";
import { newId, RequestError } from "@yard/shared";
import type { AppEnvVar, ProjectApps } from "@yard/shared/contract";
import { type AppSpec, DB_ENGINES, type DbCredentials, type HostedAppRequest, hostedNames, maskSealed, sealedToken } from "@yard/shared/protocol";
import { and, eq, sql } from "drizzle-orm";
import { appEnvironment, appEnvironmentSource, hostedDbCredential, hostedInstance, repo, workspace } from "../../../db/schema/index.ts";
import { keys } from "../../storage.ts";
import { customerSecretForRunner, requireOpener, type RunnerSecret, type SealedForRunner } from "../../vault.ts";
import { envSecretName, storedOrgSecretNames, storedSecretRows } from "../env.ts";
import { browserLinkNotes, dependenciesOf, envRows, type MergedApp, missingLine, networkAlias, renderEnv, runnerVisibility, type SiblingInfo, startOrder } from "../resolve.ts";
import { AppsBase } from "./base.ts";
import {
	type AppDbCredentials,
	type AppsOwner,
	type AppTarget,
	type ContainerRow,
	dbForEnv,
	dbParams,
	forRunnerRow,
	ownWorkspace,
	type ProjectContext,
	type RunnerRow,
	SOURCE_TIMEOUT_MS,
	START_TIMEOUT_MS,
	type WorkspaceRow,
} from "./helpers.ts";

/** Starting, restarting and following apps: their database credentials, source, env and dependency order. */
export abstract class AppsRun extends AppsBase {
	/** Tells the Apps page the environments changed: `../lifecycle.ts`. */
	abstract environmentsChanged(workspaceId: string): void;

	// ---- lifecycle ----

	/**
	 * A database app's credentials: made once per project and app. With a vault, the password is made on `maker` (the
	 * hosting runner) and comes back sealed (decision 22): the API stores credentials it never saw. A database from
	 * before the vault keeps its master-key credentials until the migration moves them.
	 */
	protected async credentials(ctx: ProjectContext, app: MergedApp, maker: RunnerRow | null): Promise<AppDbCredentials | null> {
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
		if (env.CUSTOMER_SECRETS_SEALED) throw new RequestError(409, vault ? "runner_outdated" : "vault_not_set_up", vault ? `${maker.name} is too old to make database credentials: update it.` : "Connect a computer to this organization first: database credentials are kept in its vault.");
		const value: DbCredentials = { user, password: randomBytes(18).toString("base64url"), database };
		await secrets.put("org", ctx.ws.orgId, name, JSON.stringify(value));
		return { key: `db:${row!.id}`, user, database, secret: { plain: JSON.stringify(value) } };
	}

	protected volumesOf(ctx: ProjectContext, app: MergedApp): { volume: string; path: string }[] {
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
	protected async source(ctx: ProjectContext, repoSlug: string, host: RunnerRow): Promise<{ url: string; sha: string }> {
		const { storage, links } = this.deps;
		const runnerId = ctx.ws.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline, so the source cannot be packed.");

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
		if (!put) throw new RequestError(409, "storage_required", `The apps run on ${host.name}, another computer than this workspace's, so the source travels through a storage bucket: set one up in Settings → Storage, or turn on hosting on this workspace's own computer.`);
		const packed = await pack(put).catch((err) => {
			if (err instanceof RequestError && err.code === "unknown_method") throw new RequestError(409, "runner_outdated", "This workspace's computer is too old to pack sources for apps: update the computer (0.10.0 or newer).");
			throw err;
		});
		const get = await storage.sign(where, "GET", key, 3600);
		return { url: get!, sha: packed.sha };
	}

	/** `ports[].forward` as sibling addresses on the project network; one naming an app that is not there is left out. */
	protected forwardsOf(ctx: ProjectContext, app: { repoId: string; name: string; spec: AppSpec }): HostedAppRequest["forwards"] {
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
	protected siblings(ctx: ProjectContext, repoId: string, creds: Map<string, AppDbCredentials | null>, sealedOut: Record<string, SealedForRunner>): SiblingInfo[] {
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
	protected async envIssues(ctx: ProjectContext): Promise<Map<string, number>> {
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
	protected async lowerEnvRows(ctx: ProjectContext) {
		if (ctx.row) return envRows(this.deps.db, { workspaceId: ctx.ws.id, containerId: ctx.row.id });
		if (ctx.environment) return envRows(this.deps.db, { workspaceId: ctx.ws.id, containerId: null, environmentId: ctx.environment.id });
		return [];
	}

	protected async credentialMap(ctx: ProjectContext, maker: RunnerRow | null): Promise<Map<string, AppDbCredentials | null>> {
		const map = new Map<string, AppDbCredentials | null>();
		for (const a of ctx.merged) if (a.spec.kind === "database") map.set(`${a.repoId}\u0000${a.name}`, await this.credentials(ctx, a, maker));
		return map;
	}

	/**
	 * Renders one app's env. A secret sealed to the org vault becomes a `sealedToken` and its envelope goes in `sealed`,
	 * for the runner to fill in; one from before the vault (not migrated yet) is still its value.
	 */
	protected async render1(ctx: ProjectContext, app: MergedApp, creds: Map<string, AppDbCredentials | null>) {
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

	protected async restartFromHead(workspaceId: string, repoId: string): Promise<void> {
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


	/**
	 * Restarts an owner's apps of a repository that are not stopped, in dependency order, so they take the newest source
	 * (an environment's branch of it changed, or the head moved). Databases keep running.
	 */
	async restartLive(owner: AppsOwner, repoId: string): Promise<void> {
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
	protected async branchHeads(ws: WorkspaceRow, repoSlug: string): Promise<Map<string, string> | null> {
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

	protected async restartFromBranches(workspaceId: string, repoId: string): Promise<void> {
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
	protected async recordHeads(ctx: ProjectContext, repoIds: string[]): Promise<void> {
		if (!ctx.environment) return;
		for (const repoId of new Set(repoIds)) {
			const branch = ctx.branches.get(repoId);
			if (!branch) continue;
			const heads = await this.branchHeads(ctx.ws, this.slugOf(ctx, repoId));
			const head = heads?.get(branch);
			if (head) await this.deps.db.update(appEnvironmentSource).set({ headSha: head, goneAt: null }).where(and(eq(appEnvironmentSource.environmentId, ctx.environment.id), eq(appEnvironmentSource.repoId, repoId)));
		}
	}
}

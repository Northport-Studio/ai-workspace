/**
 * Hosted `.app` bundles on their runner (plan A72): what the Deploy panel's rows turn into. The API runs nothing: it
 * reads `app.yaml` from the project's home runner, has that runner pack the source (`container.sourceArchive`), and
 * asks the app's runner to start it (`app.start`) at `<subdomain>.<its hosting domain>`. Its saves live in a volume of
 * their own at `/data/saves` (`keep` and `reset_daily`); a move copies it through the storage bucket
 * (`app.volume.export` / `app.volume.import`, runners from 0.70.0). Every start is a row of `app_deploy` (the Deploys
 * log); the runner's `app.status` events move the app's status.
 *
 * Access (A70): `link` is a public host; `org` and `password` are behind the runner's sign-in, which asks the API
 * (`auth.check`, `lib/apps/lifecycle.ts`): a member of the project gets in, and so does whoever gave the password
 * (`guest` tickets, minted by `/v1/hosted/apps/unlock`).
 */
import { RequestError } from "@yard/shared";
import { AppBundle } from "@yard/shared/objects";
import { type HostedAppRequest, type HostedInstanceState, hostedNames } from "@yard/shared/protocol";
import { and, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { app, appDeploy, object, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { SOURCE_TIMEOUT_MS, START_TIMEOUT_MS } from "./apps/lifecycle/helpers.ts";

type AppRow = typeof app.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;
type DeployKind = (typeof appDeploy.$inferSelect)["kind"];
type AppStatus = AppRow["status"];

/** Where an app's saves are mounted. */
export const SAVES_PATH = "/data/saves";
const MOVE_TIMEOUT_MS = 40 * 60_000;
/** How often the daily resets are looked for. */
export const RESET_CHECK_MS = 15 * 60_000;

/** The runner's name for a bundle's instance: never one of `hosted_instance`'s (`hin_…`). */
export const bundleInstanceId = (appId: string) => `bnd_${appId}`;
export const appIdOfInstance = (instanceId: string): string | null => (instanceId.startsWith("bnd_") ? instanceId.slice(4) : null);
/** The volume an app's saves live in. */
export const savesVolume = (appId: string) => hostedNames.volume("bnd", appId, "app", "saves");
const specVolume = (appId: string, name: string) => hostedNames.volume("bnd", appId, "app", name === "saves" ? "saves-1" : name);

/** An instance state as the app's status. */
export function bundleStatus(state: HostedInstanceState): AppStatus {
	if (state === "running") return "live";
	if (state === "error") return "crashing";
	if (state === "stopped") return "stopped";
	if (state === "sleeping") return "waiting";
	return "deploying";
}

/** The volumes an app mounts: its saves (unless `none`) and those its build names. */
export function bundleVolumes(appId: string, bundle: Pick<AppBundle, "persistence" | "build">): { volume: string; path: string }[] {
	const own = bundle.persistence === "none" ? [] : [{ volume: savesVolume(appId), path: SAVES_PATH }];
	return [...own, ...bundle.build.volumes.map((v) => ({ volume: specVolume(appId, v.name), path: v.path }))];
}

/** The hosts of an app's public ports: the first at `<subdomain>.<domain>`, the others at `<subdomain>-<port>.<domain>`. */
export function bundleHosts(bundle: Pick<AppBundle, "build" | "access">, subdomain: string, domain: string): HostedAppRequest["hosts"] {
	const visibility = bundle.access === "link" ? ("public" as const) : ("team" as const);
	const ports = bundle.build.ports.filter((p) => p.public && p.protocol !== "tcp");
	return ports.map((p, i) => ({ port: p.name, host: i === 0 ? `${subdomain}.${domain}` : `${subdomain}-${p.name}.${domain}`, visibility, edge: false }));
}

/** Plain env values only: a `{{…}}` template needs the project's secrets, which bundles do not resolve yet. */
export function bundleEnv(env: Record<string, string>): { env: Record<string, string>; skipped: string[] } {
	const out: Record<string, string> = {};
	const skipped: string[] = [];
	for (const [k, v] of Object.entries(env)) {
		if (v.includes("{{")) skipped.push(k);
		else out[k] = v;
	}
	return { env: out, skipped };
}

/** The app an address belongs to, for tickets and `/open-app`: its subdomain under the hosting domain of the runner it runs on. */
export async function bundleByHost(db: Db, rawHost: string): Promise<{ appId: string; runnerId: string; workspaceId: string; access: AppRow["access"]; passwordHash: string | null; title: string } | null> {
	const host = rawHost.toLowerCase();
	const dot = host.indexOf(".");
	if (dot <= 0) return null;
	const first = host.slice(0, dot);
	const domain = host.slice(dot + 1);
	// `<sub>` or `<sub>-<port>`: try the whole label, then without its last part.
	const subs = [first, ...(first.includes("-") ? [first.slice(0, first.lastIndexOf("-"))] : [])];
	const rows = await db
		.select({ app, runner, title: object.title, deletedAt: object.deletedAt })
		.from(app)
		.innerJoin(runner, eq(runner.id, app.runsOn))
		.innerJoin(object, eq(object.id, app.objectId))
		.where(and(inArray(app.subdomain, subs), eq(runner.hostingDomain, domain)));
	const found = subs.map((s) => rows.find((r) => r.app.subdomain === s)).find((r) => r && !r.deletedAt);
	if (!found?.app.runsOn) return null;
	return { appId: found.app.objectId, runnerId: found.app.runsOn, workspaceId: found.app.projectId, access: found.app.access, passwordHash: found.app.passwordHash, title: found.title ?? found.app.subdomain };
}

export class HostedBundles {
	/** Moves going on, by app: a second one is refused. */
	private readonly moving = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		const { links } = this.deps;
		links.on("app.status", async (runnerId, s) => {
			const appId = appIdOfInstance(s.instanceId);
			if (appId) await this.applyStatus(appId, runnerId, s.state, s.error, s.sourceSha ?? null);
		});
		// A runner that comes back says what its apps are doing; waiting apps on it start.
		links.onStatus((runnerId, online) => {
			if (online) void this.syncRunner(runnerId).catch((err) => console.error(JSON.stringify({ tag: "bundles_sync_failed", runnerId, error: String(err) })));
		});
	}

	/** The periodic job: daily resets. Returns its stop. */
	startJobs(): () => void {
		return this.deps.scheduler.every("hosted-app-resets", RESET_CHECK_MS, () => this.dailyResets());
	}

	private async applyStatus(appId: string, runnerId: string, state: HostedInstanceState, error: string | null, sourceSha: string | null): Promise<void> {
		const { db } = this.deps;
		const status = bundleStatus(state);
		const [row] = await db
			.update(app)
			.set({ status, error: status === "crashing" ? (error ?? "The app stopped.") : null, ...(sourceSha ? { sourceSha } : {}), updatedAt: new Date() })
			.where(and(eq(app.objectId, appId), eq(app.runsOn, runnerId)))
			.returning();
		if (!row) return;
		if (status === "live" || status === "crashing") {
			await db
				.update(appDeploy)
				.set({ status: status === "live" ? "live" : "failed", error: status === "crashing" ? (error ?? null) : null, ...(sourceSha ? { sourceSha } : {}), finishedAt: new Date() })
				.where(and(eq(appDeploy.appId, appId), eq(appDeploy.status, "running")));
		}
	}

	async syncRunner(runnerId: string): Promise<void> {
		const { db, links } = this.deps;
		const rows = await db.select().from(app).where(eq(app.runsOn, runnerId));
		if (rows.length === 0 || !links.capabilities(runnerId)?.hosting) return;
		const running = rows.filter((r) => r.status !== "waiting" && r.status !== "stopped");
		if (running.length) {
			const { instances } = await links.call(runnerId, "app.status", { instanceIds: running.map((r) => bundleInstanceId(r.objectId)) });
			for (const s of instances) {
				const appId = appIdOfInstance(s.instanceId);
				if (appId) await this.applyStatus(appId, runnerId, s.state, s.error, s.sourceSha ?? null);
			}
		}
		for (const r of rows.filter((x) => x.status === "waiting")) void this.start(r, "deploy", null).catch(() => {});
	}

	private async runnerOf(id: string | null): Promise<RunnerRow | null> {
		if (!id) return null;
		const [row] = await this.deps.db.select().from(runner).where(eq(runner.id, id));
		return row ?? null;
	}

	private ready(r: RunnerRow | null): boolean {
		return !!r && r.hostingEnabled && this.deps.links.isOnline(r.id) && !!this.deps.links.capabilities(r.id)?.hosting;
	}

	/** `app.yaml` from the project's home runner, and where that runner is. */
	async bundleOf(row: AppRow): Promise<{ bundle: AppBundle; home: string; orgId: string; projectId: string }> {
		const { db, links } = this.deps;
		const [found] = await db.select({ object, ws: workspace }).from(object).innerJoin(workspace, eq(workspace.id, object.projectId)).where(eq(object.id, row.objectId));
		if (!found?.object.path || found.object.deletedAt) throw new RequestError(409, "object_trashed", "This app is in the trash: restore it first.");
		const home = found.ws.runnerId;
		if (!home || !links.isOnline(home)) throw new RequestError(409, "runner_offline", "The project's computer is offline, so its app cannot be read.");
		const file = await links.call(home, "objects.read", { workspaceId: found.ws.id, bundle: found.object.path, path: "app.yaml" });
		const parsed = AppBundle.safeParse(Bun.YAML.parse(file.content) ?? {});
		if (!parsed.success) throw new RequestError(409, "app_invalid", `app.yaml is not valid: ${parsed.error.issues[0]?.message ?? "unreadable"}.`);
		return { bundle: parsed.data, home, orgId: found.ws.orgId, projectId: found.ws.id };
	}

	/** The source, packed by the home runner: in place when the app runs there, else through the bucket. */
	private async source(bundle: AppBundle, appId: string, home: string, on: RunnerRow, where: { orgId: string; workspaceId: string }): Promise<{ url: string; sha: string } | null> {
		const { links, storage } = this.deps;
		if (!bundle.source) return null;
		const params = { workspaceId: where.workspaceId, slug: null, repo: bundle.source.repo, ...(bundle.source.ref ? { branch: bundle.source.ref } : {}) };
		if (on.id === home) {
			const packed = await links.call(home, "container.sourceArchive", { ...params, url: null }, { timeoutMs: SOURCE_TIMEOUT_MS });
			return { url: `local:${packed.sha}`, sha: packed.sha };
		}
		const key = `orgs/${where.orgId}/hosted/bnd-${appId}/${bundle.source.repo}.tar.gz`;
		const put = await storage.sign(where, "PUT", key, 1800);
		if (!put) throw new RequestError(409, "storage_required", `The app runs on ${on.displayName ?? on.name}, not on the project's computer, so its source travels through a storage bucket: set one up in Settings → Storage.`);
		const packed = await links.call(home, "container.sourceArchive", { ...params, url: put }, { timeoutMs: SOURCE_TIMEOUT_MS });
		const get = await storage.sign(where, "GET", key, 3600);
		return { url: get!, sha: packed.sha };
	}

	private async record(appId: string, kind: DeployKind, runnerId: string | null, userId: string | null) {
		const [row] = await this.deps.db.insert(appDeploy).values({ appId, kind, runnerId, startedBy: userId }).returning();
		return row!;
	}

	private async finish(deployId: string, status: "live" | "failed", error: string | null, sourceSha: string | null = null): Promise<void> {
		await this.deps.db
			.update(appDeploy)
			.set({ status, error, ...(sourceSha ? { sourceSha } : {}), finishedAt: new Date() })
			.where(and(eq(appDeploy.id, deployId), eq(appDeploy.status, "running")));
	}

	private async setStatus(appId: string, status: AppStatus, error: string | null = null): Promise<AppRow> {
		const [row] = await this.deps.db.update(app).set({ status, error, updatedAt: new Date() }).where(eq(app.objectId, appId)).returning();
		return row!;
	}

	/**
	 * Starts (or restarts) the app on its runner. Waits only for what is quick to check; the start itself goes on in
	 * the background and its end comes as `app.status`. An app whose runner is away waits for it (`waiting`).
	 */
	async start(row: AppRow, kind: DeployKind, userId: string | null, options: { restart?: boolean } = {}): Promise<AppRow> {
		const on = await this.runnerOf(row.runsOn);
		if (!on || !this.ready(on)) return this.setStatus(row.objectId, "waiting");
		const domain = on.hostingDomain;
		if (!domain) throw new RequestError(409, "hosting_domain_missing", `${on.displayName ?? on.name} has no hosting domain yet: set one in its Hosting settings.`);
		const { bundle, home, orgId, projectId } = await this.bundleOf(row);
		if (!bundle.source && bundle.build.kind !== "database") throw new RequestError(409, "app_no_source", "app.yaml names no repository to build from (source.repo).");
		const deploy = await this.record(row.objectId, kind, on.id, userId);
		const next = await this.setStatus(row.objectId, "deploying");
		void (async () => {
			try {
				const source = await this.source(bundle, row.objectId, home, on, { orgId, workspaceId: projectId });
				const { env, skipped } = bundleEnv(bundle.build.env);
				const request: HostedAppRequest = {
					instanceId: bundleInstanceId(row.objectId),
					app: { ...bundle.build, containerId: `bnd-${row.objectId}`, repo: bundle.source?.repo ?? "app", name: bundle.name },
					network: hostedNames.network(`bnd-${row.objectId}`).toLowerCase().slice(0, 64),
					hosts: bundleHosts(bundle, row.subdomain, domain),
					forwards: [],
					env,
					sealed: {},
					secretNames: [],
					after: [],
					source,
					volumes: bundleVolumes(row.objectId, bundle),
					db: null,
					sealedDb: null,
					notices: skipped.length ? [`note: ${skipped.join(", ")} use {{…}} values, which apps from a bundle do not fill in yet: they start without them`] : [],
				};
				const status = await this.deps.links.call(on.id, options.restart ? "app.restart" : "app.start", request, { timeoutMs: START_TIMEOUT_MS });
				await this.applyStatus(row.objectId, on.id, status.state, status.error, status.sourceSha ?? source?.sha ?? null);
				if (status.state === "error") await this.finish(deploy.id, "failed", status.error);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				await this.setStatus(row.objectId, "crashing", message);
				await this.finish(deploy.id, "failed", message);
			}
		})();
		return next;
	}

	/** Stops the container (its saves stay). An away runner is told nothing: the row says stopped, and it stops when it is back. */
	async stop(row: AppRow): Promise<AppRow> {
		const on = await this.runnerOf(row.runsOn);
		if (on && this.ready(on)) await this.deps.links.call(on.id, "app.stop", { instanceId: bundleInstanceId(row.objectId) }).catch(() => {});
		return this.setStatus(row.objectId, "stopped");
	}

	/** The runner's log of the app: its own lines (`app`) or the proxy's (`proxy`). */
	async logs(row: AppRow, stream: "app" | "proxy", since: number, tail: number) {
		const on = await this.runnerOf(row.runsOn);
		if (!on || !this.deps.links.isOnline(on.id)) return { lines: [], online: false };
		// Runners before 0.70.0 keep no access log: their proxy view is empty rather than the app's own lines.
		if (stream === "proxy" && !this.deps.links.capabilities(on.id)?.hosting?.proxyLog) return { lines: [], online: true };
		const { lines } = await this.deps.links.call(on.id, "app.logs", { instanceId: bundleInstanceId(row.objectId), since, tail, ...(stream === "proxy" ? { stream } : {}) });
		return { lines: stream === "proxy" ? lines.map((l) => ({ ...l, stream: "proxy" as const })) : lines, online: true };
	}

	async deploys(appId: string) {
		const { db } = this.deps;
		const rows = await db.select({ d: appDeploy, runnerName: runner.name, displayName: runner.displayName }).from(appDeploy).leftJoin(runner, eq(runner.id, appDeploy.runnerId)).where(eq(appDeploy.appId, appId)).orderBy(desc(appDeploy.startedAt)).limit(50);
		return rows.map(({ d, runnerName, displayName }) => ({
			id: d.id,
			kind: d.kind,
			status: d.status,
			runnerName: displayName ?? runnerName ?? null,
			sourceSha: d.sourceSha,
			error: d.error,
			startedBy: d.startedBy,
			startedAt: d.startedAt.toISOString(),
			finishedAt: d.finishedAt?.toISOString() ?? null,
		}));
	}

	/**
	 * Moves the app to another runner of the org: stop it, copy its saves through the bucket (`keep` only: a daily
	 * reset starts from its seed anyway, `none` has none), point the row at the new runner and start it there. The old
	 * runner keeps its copy of the saves until the app is reset there; nothing is deleted.
	 */
	async move(row: AppRow, to: RunnerRow, userId: string): Promise<AppRow> {
		const { links, storage } = this.deps;
		if (to.id === row.runsOn) throw new RequestError(400, "same_runner", "The app already runs there.");
		if (!this.ready(to)) throw new RequestError(409, "runner_offline", `${to.displayName ?? to.name} is offline or has no hosting.`);
		if (this.moving.has(row.objectId)) throw new RequestError(409, "app_moving", "This app is already moving.");
		const from = await this.runnerOf(row.runsOn);
		const { bundle, orgId, projectId } = await this.bundleOf(row);
		const volumes = bundle.persistence === "keep" ? bundleVolumes(row.objectId, bundle).map((v) => v.volume) : [];
		const carry = volumes.length > 0 && !!from;
		if (carry) {
			if (!this.ready(from)) throw new RequestError(409, "runner_offline", `${from.displayName ?? from.name} is offline, so the app's saves cannot be copied. Bring it back, or set the app to start empty first.`);
			for (const r of [from, to]) if (!links.capabilities(r.id)?.hosting?.volumes) throw new RequestError(409, "runner_outdated", `${r.displayName ?? r.name} is too old to move saves: update it to 0.70.0 or newer.`);
			if (!(await storage.sign({ orgId, workspaceId: projectId }, "PUT", `orgs/${orgId}/hosted/bnd-${row.objectId}/probe`, 60))) throw new RequestError(409, "storage_required", "The saves travel through a storage bucket: set one up in Settings → Storage.");
		}
		this.moving.add(row.objectId);
		const deploy = await this.record(row.objectId, "move", to.id, userId);
		const next = await this.setStatus(row.objectId, "deploying");
		void (async () => {
			try {
				if (from && this.ready(from)) await links.call(from.id, "app.stop", { instanceId: bundleInstanceId(row.objectId) }).catch(() => {});
				for (const volume of carry ? volumes : []) {
					const key = `orgs/${orgId}/hosted/bnd-${row.objectId}/saves/${volume}.tar.gz`;
					const where = { orgId, workspaceId: projectId };
					const put = await storage.sign(where, "PUT", key, 3600);
					await links.call(from!.id, "app.volume.export", { volume, url: put! }, { timeoutMs: MOVE_TIMEOUT_MS });
					const get = await storage.sign(where, "GET", key, 3600);
					await links.call(to.id, "app.volume.import", { volume, url: get!, replace: true }, { timeoutMs: MOVE_TIMEOUT_MS });
					await storage.sign(where, "DELETE", key, 300).then((url) => (url ? fetch(url, { method: "DELETE" }) : null)).catch(() => {});
				}
				// The old runner lets go of the container and its address; its saves stay.
				if (from && this.ready(from)) await links.call(from.id, "app.reset", { instanceId: bundleInstanceId(row.objectId), volumes: [], keepData: true }, { timeoutMs: 120_000 }).catch(() => {});
				const [moved] = await this.deps.db.update(app).set({ runsOn: to.id, updatedAt: new Date() }).where(eq(app.objectId, row.objectId)).returning();
				await this.finish(deploy.id, "live", null);
				await this.start(moved!, "deploy", userId);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				await this.finish(deploy.id, "failed", message);
				await this.setStatus(row.objectId, "crashing", `The move failed: ${message}`);
			} finally {
				this.moving.delete(row.objectId);
			}
		})();
		return next;
	}

	/** `reset_daily` apps that are live and were not reset today (UTC): their saves are emptied and they start again. */
	async dailyResets(now = new Date()): Promise<number> {
		const { db, links } = this.deps;
		const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
		const due = await db
			.select()
			.from(app)
			.where(and(eq(app.persistence, "reset_daily"), eq(app.status, "live"), or(isNull(app.lastResetAt), lt(app.lastResetAt, today))));
		let n = 0;
		for (const row of due) {
			const on = await this.runnerOf(row.runsOn);
			if (!on || !this.ready(on)) continue;
			try {
				await db.update(app).set({ lastResetAt: now }).where(eq(app.objectId, row.objectId));
				await links.call(on.id, "app.reset", { instanceId: bundleInstanceId(row.objectId), volumes: [savesVolume(row.objectId)], keepData: false }, { timeoutMs: 120_000 });
				await this.start(row, "reset", null);
				n++;
			} catch (err) {
				console.error(JSON.stringify({ tag: "app_daily_reset_failed", appId: row.objectId, error: String(err) }));
			}
		}
		return n;
	}
}

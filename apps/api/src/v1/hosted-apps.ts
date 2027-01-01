/**
 * Hosted apps (plan A68, A69): the demos and previews a project serves from the organization's own runners. Each is a
 * `.app` bundle on the project's runner (`app.yaml`, `yard/app@1`), indexed by the `app` table with its object row;
 * its address is `<subdomain>.<the org's hosting domain>` (`remap.northport.run`). The list shows the apps, the runners
 * that host them and 14 days of uptime (`app_uptime_bucket`); the Deploy panel makes a demo or deploys one again.
 *
 * A deploy records what is to run where, then has the runner start the bundle (A72, `lib/hosted-apps.ts`): restart,
 * stop, wake, logs (the app's and the proxy's), the Deploys history and a move to another runner with the saves. An
 * app whose runner is offline or has no hosting waits for it (`waiting`). `/open-app` asks `gate` what an address
 * needs, and a password app is opened with `unlock` (A70).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import {
	AppDeployList,
	AppGate,
	AppLogsQuery,
	AppUnlockRequest,
	AppUnlockResult,
	HostedAppLogs,
	MoveAppProjectRequest,
	MoveAppRequest,
	type DeployRequest,
	DeployRequest as DeployBody,
	DeployResult,
	type DeployStep,
	HostedApp,
	HostedAppConfig,
	HostedAppList,
	type HostedAppStatus,
	RESERVED_SUBDOMAINS,
	RunnerTile,
	SubdomainAvailability,
	SubdomainQuery,
	UptimeSeries,
} from "@yard/shared/contract";
import { AppBundle, AppSubdomain } from "@yard/shared/objects";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { and, count, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { dummyVerify, hashPassword, verifyPassword } from "../auth/password.ts";
import { app, appUptimeBucket, object, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { bundleByHost, HostedBundles } from "../lib/hosted-apps.ts";
import { projectKeys } from "../lib/items/query.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";
import { liveRunnerWith, runnerCall } from "./objects.ts";

const tags = ["hosted-apps"];
const projectParam = z.object({ project: z.string() });
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });

/** Days of uptime the list shows. */
export const UPTIME_DAYS = 14;

const projectList = createRoute({ method: "get", path: "/projects/{project}/apps", tags, summary: "A project's hosted apps and the runners that can host them", request: { params: projectParam }, responses: { 200: jsonRes(HostedAppList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/projects/{project}/apps", tags, summary: "Deploy a new demo of the project", request: { params: projectParam, body: jsonBody(DeployBody) }, responses: { 200: jsonRes(DeployResult), ...errorResponses } });
const orgList = createRoute({ method: "get", path: "/orgs/{org}/apps", tags, summary: "The hosted apps of every project the caller can open, and the org's runners", request: { params: orgParam }, responses: { 200: jsonRes(HostedAppList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/apps/{id}", tags, summary: "One hosted app", request: { params: idParam }, responses: { 200: jsonRes(HostedApp), ...errorResponses } });
const uptime = createRoute({ method: "get", path: "/apps/{id}/uptime", tags, summary: "An app's uptime by day, the last 14 days", request: { params: idParam }, responses: { 200: jsonRes(UptimeSeries), ...errorResponses } });
const deploy = createRoute({ method: "post", path: "/apps/{id}/deploy", tags, summary: "Deploy an app again, with its settings changed", request: { params: idParam, body: jsonBody(DeployBody) }, responses: { 200: jsonRes(DeployResult), ...errorResponses } });
const stop = createRoute({ method: "post", path: "/apps/{id}/stop", tags, summary: "Stop an app (its address answers that it is stopped)", request: { params: idParam }, responses: { 200: jsonRes(HostedApp), ...errorResponses } });
const restart = createRoute({ method: "post", path: "/apps/{id}/restart", tags, summary: "Start an app again on its runner, from a fresh source", request: { params: idParam }, responses: { 200: jsonRes(HostedApp), ...errorResponses } });
const wake = createRoute({ method: "post", path: "/apps/{id}/wake", tags, summary: "Start a stopped or sleeping app on its runner", request: { params: idParam }, responses: { 200: jsonRes(HostedApp), ...errorResponses } });
const moveProject = createRoute({
	method: "post",
	path: "/apps/{id}/move-project",
	tags,
	summary: "Move an app's bundle to another project of the organization: it keeps its address, runner and saves. 400 `same_project`; 404 `project_not_found` for a project the caller cannot edit; 409 `app_deploying` or `app_too_large`.",
	request: { params: idParam, body: jsonBody(MoveAppProjectRequest) },
	responses: { 200: jsonRes(HostedApp), ...errorResponses },
});
const move = createRoute({ method: "post", path: "/apps/{id}/move", tags, summary: "Move an app to another runner of the organization, with its saves", request: { params: idParam, body: jsonBody(MoveAppRequest) }, responses: { 200: jsonRes(HostedApp), ...errorResponses } });
const logs = createRoute({ method: "get", path: "/apps/{id}/logs", tags, summary: "An app's log on its runner: its own lines or the proxy's", request: { params: idParam, query: AppLogsQuery }, responses: { 200: jsonRes(HostedAppLogs), ...errorResponses } });
const deploys = createRoute({ method: "get", path: "/apps/{id}/deploys", tags, summary: "An app's starts, newest first (the last 50)", request: { params: idParam }, responses: { 200: jsonRes(AppDeployList), ...errorResponses } });
const config = createRoute({ method: "get", path: "/apps/{id}/config", tags, summary: "An app's app.yaml and what it says: ports, volumes, source (the app page's tabs)", request: { params: idParam }, responses: { 200: jsonRes(HostedAppConfig), ...errorResponses } });
const gate = createRoute({ method: "get", path: "/hosted/apps/gate", tags, summary: "What opening an app address needs: a sign-in, a password, or nothing", request: { query: z.object({ url: z.string().max(2000) }) }, responses: { 200: jsonRes(AppGate), ...errorResponses } });
const unlock = createRoute({ method: "post", path: "/hosted/apps/unlock", tags, summary: "Open a password app with its password: a ticket for its address", request: { body: jsonBody(AppUnlockRequest) }, responses: { 200: jsonRes(AppUnlockResult), ...errorResponses } });
/** Wrong passwords per address and per client before a pause. */
const UNLOCK_LIMIT = { max: 10, windowMs: 15 * 60_000 };
const available = createRoute({ method: "get", path: "/hosting/subdomains/{sub}/available", tags, summary: "Whether a subdomain of the org's hosting domain is free", request: { params: z.object({ sub: z.string().max(100) }), query: SubdomainQuery }, responses: { 200: jsonRes(SubdomainAvailability), ...errorResponses } });

type AppRow = typeof app.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;

/** The share of an hour's checks that answered, from its seconds up. */
export function uptimeDays(rows: { day: string; up: number; hours: number }[], now = new Date(), days = UPTIME_DAYS): z.infer<typeof UptimeSeries> {
	const byDay = new Map(rows.map((r) => [r.day, r]));
	const out: { day: string; percent: number | null }[] = [];
	let up = 0;
	let hours = 0;
	for (let i = days - 1; i >= 0; i--) {
		const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10);
		const row = byDay.get(day);
		out.push({ day, percent: row && row.hours > 0 ? Math.round((row.up / (row.hours * 3600)) * 1000) / 10 : null });
		if (row) {
			up += row.up;
			hours += row.hours;
		}
	}
	return { days: out, percent: hours > 0 ? Math.round((up / (hours * 3600)) * 1000) / 10 : null };
}

/** Why a subdomain cannot be an app's address, or null when it can (taken aside). */
export function subdomainRefusal(sub: string): "invalid" | "reserved" | null {
	if (!AppSubdomain.safeParse(sub).success) return "invalid";
	if (RESERVED_SUBDOMAINS.has(sub)) return "reserved";
	return null;
}

/** The steps a deploy goes through, as the panel shows them; `waiting`: nothing can start until the runner is back. */
export function deploySteps(state: "deploying" | "waiting", channel: string | null): DeployStep[] {
	const labels: [DeployStep["id"], string][] = [
		["pull", "Pull build"],
		["volume", "Create volume"],
		["start", "Start and wait for health check"],
		["address", "Point address"],
		["post", channel ? `Post the link in #${channel}` : "Post the link"],
	];
	return labels.map(([id, label], i) => ({ id, label, state: state === "waiting" ? (i === 0 ? "waiting" : "pending") : i === 0 ? "running" : "pending", ms: null, note: state === "waiting" && i === 0 ? "Waiting for the runner" : null }));
}

/** What an `app.yaml` says, for the app page (A71); null text: the runner is away. A file that does not parse keeps its text. */
export function appConfig(yaml: string | null, mtimeMs: number | null): HostedAppConfig {
	const empty: HostedAppConfig = { online: yaml !== null, yaml, mtimeMs, error: null, kind: null, source: null, ports: [], volumes: [], seed: null };
	if (yaml === null) return empty;
	let raw: unknown;
	try {
		raw = Bun.YAML.parse(yaml);
	} catch (err) {
		return { ...empty, error: `app.yaml is not YAML: ${err instanceof Error ? err.message : String(err)}` };
	}
	const parsed = AppBundle.safeParse(raw ?? {});
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		return { ...empty, error: issue ? `${issue.path.join(".") || "app.yaml"}: ${issue.message}` : "app.yaml is not a yard/app@1 file." };
	}
	const b = parsed.data;
	return {
		...empty,
		kind: b.build.kind,
		source: b.source,
		ports: (b.build.ports ?? []).map((p) => ({ name: p.name, port: p.port, protocol: p.protocol, public: p.public, visibility: p.visibility ?? null, forward: (p.forward ?? []).map((f) => ({ path: f.path, app: f.app })) })),
		volumes: (b.build.volumes ?? []).map((v) => ({ name: v.name, path: v.path })),
		seed: b.seed,
	};
}

export function registerHostedAppRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;
	const bundles = new HostedBundles(deps);
	bundles.install();
	deps.hosting.jobs.push(() => bundles.startJobs());
	/** A deploy goes on without the caller: its end comes as the app's status. */
	const launch = (row: AppRow, userId: string) =>
		void bundles.start(row, "deploy", userId).catch(async (err) => {
			await db.update(app).set({ status: "crashing", error: err instanceof Error ? err.message : String(err) }).where(eq(app.objectId, row.objectId));
		});

	const orgRunners = (orgId: string) => db.select().from(runner).where(eq(runner.orgId, orgId));

	/** The org's hosting domain: the first of its runners with hosting on and a domain set. */
	const domainOf = (runners: RunnerRow[]): string | null => runners.find((r) => r.hostingEnabled && r.hostingDomain)?.hostingDomain ?? null;

	async function tiles(runners: RunnerRow[]): Promise<z.infer<typeof RunnerTile>[]> {
		const ids = runners.map((r) => r.id);
		const counts = ids.length ? await db.select({ runsOn: app.runsOn, n: count() }).from(app).where(inArray(app.runsOn, ids)).groupBy(app.runsOn) : [];
		const countOf = new Map(counts.map((c) => [c.runsOn, Number(c.n)]));
		return runners.map((r) => {
			const host = links.health(r.id)?.host ?? null;
			const disk = host?.diskUsedBytes != null && host.diskTotalBytes ? Math.round((host.diskUsedBytes / host.diskTotalBytes) * 100) : null;
			return {
				id: r.id,
				name: r.displayName ?? r.name,
				where: r.scope === "personal" ? "local" : "remote",
				online: links.isOnline(r.id),
				hosting: r.hostingEnabled,
				apps: countOf.get(r.id) ?? 0,
				cpuPercent: host?.cpuPercent != null ? Math.round(host.cpuPercent) : null,
				diskPercent: disk,
				lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
			};
		});
	}

	async function uptimeOf(ids: string[]): Promise<Map<string, z.infer<typeof UptimeSeries>>> {
		const since = new Date(Date.now() - UPTIME_DAYS * 86_400_000);
		const rows = ids.length
			? await db
					.select({ appId: appUptimeBucket.appId, day: sql<string>`to_char(date_trunc('day', ${appUptimeBucket.hour} at time zone 'UTC'), 'YYYY-MM-DD')`, up: sql<number>`sum(${appUptimeBucket.upSeconds})::int`, hours: sql<number>`count(*) filter (where ${appUptimeBucket.checks} > 0)::int` })
					.from(appUptimeBucket)
					.where(and(inArray(appUptimeBucket.appId, ids), gte(appUptimeBucket.hour, since)))
					.groupBy(appUptimeBucket.appId, sql`2`)
			: [];
		const out = new Map<string, z.infer<typeof UptimeSeries>>();
		for (const id of ids) out.set(id, uptimeDays(rows.filter((r) => r.appId === id).map((r) => ({ day: r.day, up: Number(r.up), hours: Number(r.hours) }))));
		return out;
	}

	async function dtos(rows: AppRow[], runners: RunnerRow[]): Promise<z.infer<typeof HostedApp>[]> {
		if (rows.length === 0) return [];
		const domain = domainOf(runners);
		const objects = await db.select({ id: object.id, path: object.path, title: object.title }).from(object).where(inArray(object.id, rows.map((r) => r.objectId)));
		const objectOf = new Map(objects.map((o) => [o.id, o]));
		const projects = await db.select({ id: workspace.id, name: workspace.name }).from(workspace).where(inArray(workspace.id, [...new Set(rows.map((r) => r.projectId))]));
		const nameOf = new Map(projects.map((p) => [p.id, p.name]));
		const keys = await projectKeys(db, rows.map((r) => r.projectId));
		const runnerOf = new Map(runners.map((r) => [r.id, r]));
		const up = await uptimeOf(rows.map((r) => r.objectId));
		return rows.map((r) => {
			const o = objectOf.get(r.objectId);
			const name = (o?.path ?? "").split("/").at(-1)?.replace(/\.app$/, "") || r.subdomain;
			const on = r.runsOn ? runnerOf.get(r.runsOn) : undefined;
			const online = on ? links.isOnline(on.id) : false;
			// A live app whose runner went away is waiting for it again.
			const status: HostedAppStatus = (r.status === "live" || r.status === "deploying") && on && !online ? "waiting" : r.status;
			return {
				id: r.objectId,
				projectId: r.projectId,
				projectKey: keys.get(r.projectId) ?? null,
				projectName: nameOf.get(r.projectId) ?? "",
				name,
				title: o?.title ?? name,
				subdomain: r.subdomain,
				url: domain ? `https://${r.subdomain}.${domain}` : null,
				access: r.access,
				persistence: r.persistence,
				stopAfterDays: r.stopAfterDays,
				runsOn: on ? { id: on.id, name: on.displayName ?? on.name, online } : null,
				status,
				error: status === "crashing" ? r.error : null,
				uptime: up.get(r.objectId) ?? uptimeDays([]),
				updatedAt: r.updatedAt.toISOString(),
			};
		});
	}

	/** The app and the caller's standing in its project; none is a 404, like an app that does not exist. */
	async function appFor(c: Context<AppEnv>, id: string, need: "view" | "edit") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(app).where(eq(app.objectId, id));
		const access = row ? await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey) : null;
		// An app is an object: the same 404 as any object that does not exist.
		if (!row || !access) throw notFound("object_not_found");
		const scope = await requireWorkspace(c, row.projectId, need);
		return { row, scope };
	}

	/** The runner a deploy names: one of the org's; whether it can start now. */
	async function target(orgId: string, runnerId: string): Promise<{ runner: RunnerRow; ready: boolean }> {
		const [row] = await db.select().from(runner).where(and(eq(runner.id, runnerId), eq(runner.orgId, orgId)));
		if (!row) throw new RequestError(400, "runner_not_found", "That runner is not one of this organization's.");
		return { runner: row, ready: row.hostingEnabled && links.isOnline(row.id) };
	}

	async function requireFree(sub: string, exceptAppId: string | null): Promise<void> {
		const refusal = subdomainRefusal(sub);
		if (refusal) throw new RequestError(400, `subdomain_${refusal}`, refusal === "reserved" ? "That address is kept for Yard itself." : "Lower-case letters, digits and dashes, up to 63.");
		const [taken] = await db
			.select({ id: app.objectId })
			.from(app)
			.where(exceptAppId ? and(eq(app.subdomain, sub), ne(app.objectId, exceptAppId)) : eq(app.subdomain, sub));
		if (taken) throw new RequestError(409, "subdomain_taken", `${sub} is taken.`);
	}

	/** What `app.yaml` says about where and how it runs (the password is never in the file). */
	const identity = (body: DeployRequest, runnerId: string) => ({
		subdomain: body.subdomain,
		access: body.access,
		persistence: body.persistence,
		stopAfterDays: body.stopAfterDays ?? null,
		runsOn: runnerId,
		...(body.repo ? { source: { repo: body.repo, ref: body.ref ?? null } } : {}),
		...(body.persistence === "reset_daily" ? { seed: "seed" } : {}),
	});

	v1.openapi(projectList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const runners = await orgRunners(scope.org.id);
		const rows = await db
			.select({ app })
			.from(app)
			.innerJoin(object, eq(object.id, app.objectId))
			.where(and(eq(app.projectId, scope.workspace.id), isNull(object.deletedAt)));
		return c.json({ apps: await dtos(rows.map((r) => r.app), runners), runners: await tiles(runners), domain: domainOf(runners) }, 200);
	});

	v1.openapi(orgList, async (c) => {
		const { auth, org } = await requireOrgMember(c, c.req.valid("param").org);
		const runners = await orgRunners(org.id);
		const rows = (
			await db
				.select({ app })
				.from(app)
				.innerJoin(object, eq(object.id, app.objectId))
				.where(and(eq(app.orgId, org.id), isNull(object.deletedAt)))
		).map((r) => r.app);
		// Only the projects the caller can open.
		const open = new Set<string>();
		for (const projectId of new Set(rows.map((r) => r.projectId))) if (await workspaceAccess(db, auth.user.id, projectId, auth.apiKey)) open.add(projectId);
		return c.json({ apps: await dtos(rows.filter((r) => open.has(r.projectId)), runners), runners: await tiles(runners), domain: domainOf(runners) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "view");
		const [dto] = await dtos([row], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(uptime, async (c) => {
		const { row } = await appFor(c, c.req.valid("param").id, "view");
		return c.json((await uptimeOf([row.objectId])).get(row.objectId)!, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const body = c.req.valid("json");
		await requireFree(body.subdomain, null);
		const { runner: on, ready } = await target(scope.org.id, body.runsOn);
		// The bundle lives in the project's home: its own runner writes it, whichever runner serves it.
		const home = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		const info = await runnerCall(() =>
			links.call(home, "objects.create", { workspaceId: scope.workspace.id, kind: "app", title: body.title ?? body.subdomain, stem: body.subdomain, identity: identity(body, on.id) }),
		);
		const [obj] = await db
			.insert(object)
			.values({ orgId: scope.org.id, projectId: scope.workspace.id, kind: "app", refId: info.id ?? info.path, path: info.path, title: info.title })
			.onConflictDoUpdate({ target: [object.orgId, object.kind, object.refId], set: { path: info.path, title: info.title, deletedAt: null, updatedAt: new Date() } })
			.returning();
		if (!obj) throw new RequestError(500, "app_failed", "The app was made but could not be recorded.");
		const status = ready ? "deploying" : "waiting";
		const [row] = await db
			.insert(app)
			.values({
				objectId: obj.id,
				orgId: scope.org.id,
				projectId: scope.workspace.id,
				subdomain: body.subdomain,
				access: body.access,
				passwordHash: body.access === "password" && body.password ? await hashPassword(body.password) : null,
				persistence: body.persistence,
				seedPath: body.persistence === "reset_daily" ? "seed" : null,
				stopAfterDays: body.stopAfterDays ?? null,
				runsOn: on.id,
				status,
			})
			.returning();
		if (ready) launch(row!, scope.auth.user.id);
		const [dto] = await dtos([row!], await orgRunners(scope.org.id));
		return c.json({ app: dto!, steps: deploySteps(status, null) }, 200);
	});

	v1.openapi(deploy, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		await requireFree(body.subdomain, row.objectId);
		const { runner: on, ready } = await target(scope.org.id, body.runsOn);
		const [obj] = await db.select().from(object).where(eq(object.id, row.objectId));
		if (!obj?.path || obj.deletedAt) throw new RequestError(409, "object_trashed", "This app is in the trash: restore it first.");
		const home = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		// The file first: `app.yaml` is the truth, the row indexes it.
		const file = await runnerCall(() => links.call(home, "objects.read", { workspaceId: scope.workspace.id, bundle: obj.path!, path: "app.yaml" }));
		const current = (Bun.YAML.parse(file.content) ?? {}) as Record<string, unknown>;
		const next = { ...current, ...identity(body, on.id), ...(body.title ? { title: body.title } : {}) };
		const saved = await runnerCall(() => links.call(home, "objects.write", { workspaceId: scope.workspace.id, bundle: obj.path!, path: "app.yaml", content: Bun.YAML.stringify(next, null, 2), encoding: "utf8", baseMtimeMs: file.mtimeMs }));
		if (!saved.ok) throw new RequestError(409, saved.reason === "conflict" ? "app_changed" : "app_invalid", saved.reason === "conflict" ? "app.yaml changed meanwhile: try again." : (saved.errors[0]?.message ?? "app.yaml would not be valid."));
		const status = ready ? "deploying" : "waiting";
		const passwordHash = body.access !== "password" ? null : body.password ? await hashPassword(body.password) : row.passwordHash;
		const [updated] = await db
			.update(app)
			.set({ subdomain: body.subdomain, access: body.access, passwordHash, persistence: body.persistence, seedPath: body.persistence === "reset_daily" ? "seed" : null, stopAfterDays: body.stopAfterDays ?? null, runsOn: on.id, status, updatedAt: new Date() })
			.where(eq(app.objectId, row.objectId))
			.returning();
		if (ready) launch(updated!, scope.auth.user.id);
		const [dto] = await dtos([updated!], await orgRunners(scope.org.id));
		return c.json({ app: dto!, steps: deploySteps(status, null) }, 200);
	});

	v1.openapi(stop, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const updated = await bundles.stop(row);
		const [dto] = await dtos([updated], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(restart, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const updated = await bundles.start(row, "restart", scope.auth.user.id, { restart: true });
		const [dto] = await dtos([updated], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(wake, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const updated = await bundles.start(row, "wake", scope.auth.user.id);
		const [dto] = await dtos([updated], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(move, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const { runner: to } = await target(scope.org.id, c.req.valid("json").runnerId);
		const updated = await bundles.move(row, to, scope.auth.user.id);
		const [dto] = await dtos([updated], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(moveProject, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "edit");
		const to = await requireWorkspace(c, c.req.valid("json").projectId, "edit").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("project_not_found");
			throw err;
		});
		// Another organization's project is one the caller cannot see from here.
		if (to.org.id !== scope.org.id) throw notFound("project_not_found");
		if (to.workspace.id === row.projectId) throw new RequestError(400, "same_project", "The app is already in that project.");
		if (row.status === "deploying") throw new RequestError(409, "app_deploying", "The app is being deployed: move it once that is done.");
		const [obj] = await db.select().from(object).where(eq(object.id, row.objectId));
		if (!obj?.path || obj.deletedAt) throw new RequestError(409, "object_trashed", "This app is in the trash: restore it first.");
		const from = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		const into = liveRunnerWith(links, to, OBJECTS_FEATURE);
		const tree = await runnerCall(() => links.call(from, "objects.tree", { workspaceId: scope.workspace.id, bundle: obj.path! }));
		if (tree.truncated) throw new RequestError(409, "app_too_large", "This app has too many files to move.");
		// The bundle's own files, read before anything is made; `.meta/` mirrors are written again by the runner.
		const files: { path: string; content: string; encoding: "utf8" | "base64" }[] = [];
		for (const f of tree.files.filter((x) => !x.dir && !x.readOnly)) {
			const read = await runnerCall(() => links.call(from, "objects.read", { workspaceId: scope.workspace.id, bundle: obj.path!, path: f.path }));
			if (read.truncated) throw new RequestError(409, "app_too_large", `${f.path} is too large to move.`);
			files.push({ path: f.path, content: read.content, encoding: read.encoding });
		}
		const made = await runnerCall(() => links.call(into, "objects.create", { workspaceId: to.workspace.id, kind: "app", title: tree.bundle.title, stem: row.subdomain }));
		try {
			// app.yaml last: its id is the source's, so the object keeps its identity.
			for (const f of [...files.filter((x) => x.path !== "app.yaml"), ...files.filter((x) => x.path === "app.yaml")]) {
				const saved = await runnerCall(() => links.call(into, "objects.write", { workspaceId: to.workspace.id, bundle: made.path, path: f.path, content: f.content, encoding: f.encoding }));
				if (!saved.ok) throw new RequestError(409, "app_invalid", `${f.path} could not be written: ${saved.errors[0]?.message ?? saved.reason}`);
			}
		} catch (err) {
			await links.call(into, "objects.trash", { workspaceId: to.workspace.id, bundle: made.path }).catch(() => {});
			throw err;
		}
		await runnerCall(() => links.call(from, "objects.trash", { workspaceId: scope.workspace.id, bundle: obj.path! }));
		await db.update(object).set({ projectId: to.workspace.id, path: made.path, title: tree.bundle.title, updatedAt: new Date() }).where(eq(object.id, obj.id));
		const [updated] = await db.update(app).set({ projectId: to.workspace.id, updatedAt: new Date() }).where(eq(app.objectId, row.objectId)).returning();
		console.info(JSON.stringify({ tag: "app_moved_project", appId: row.objectId, from: row.projectId, to: to.workspace.id, files: files.length }));
		const [dto] = await dtos([updated!], await orgRunners(scope.org.id));
		return c.json(dto!, 200);
	});

	v1.openapi(logs, async (c) => {
		const { row } = await appFor(c, c.req.valid("param").id, "view");
		const q = c.req.valid("query");
		return c.json(await bundles.logs(row, q.stream, q.since, q.tail), 200);
	});

	v1.openapi(deploys, async (c) => {
		const { row } = await appFor(c, c.req.valid("param").id, "view");
		return c.json({ deploys: await bundles.deploys(row.objectId) }, 200);
	});

	v1.openapi(config, async (c) => {
		const { row, scope } = await appFor(c, c.req.valid("param").id, "view");
		const [obj] = await db.select().from(object).where(eq(object.id, row.objectId));
		if (!obj?.path || obj.deletedAt) throw new RequestError(409, "object_trashed", "This app is in the trash: restore it first.");
		const ws = scope.workspace;
		if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) return c.json(appConfig(null, null), 200);
		const home = liveRunnerWith(links, scope, OBJECTS_FEATURE);
		const file = await runnerCall(() => links.call(home, "objects.read", { workspaceId: ws.id, bundle: obj.path!, path: "app.yaml" }));
		return c.json(appConfig(file.content, file.mtimeMs), 200);
	});

	/** The address an `/open-app` link is for; an unknown one is a 404, like an app of another org. */
	const hostOf = (raw: string): URL => {
		try {
			const url = new URL(raw);
			if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("scheme");
			return url;
		} catch {
			throw new RequestError(400, "invalid_url", "Not an app address.");
		}
	};

	v1.openapi(gate, async (c) => {
		const url = hostOf(c.req.valid("query").url);
		const found = await bundleByHost(db, url.hostname);
		// Unknown here: a project's own preview, which asks for a sign-in like an `org` app.
		if (!found) return c.json({ title: "", access: "org" as const, host: url.hostname.toLowerCase() }, 200);
		// An org app's name is only for its members.
		return c.json({ title: found.access === "org" ? "" : found.title, access: found.access, host: url.hostname.toLowerCase() }, 200);
	});

	v1.openapi(unlock, async (c) => {
		const body = c.req.valid("json");
		const url = hostOf(body.url);
		const host = url.hostname.toLowerCase();
		await deps.limiter.check(`app-unlock:ip:${clientIp(c)}`, UNLOCK_LIMIT);
		await deps.limiter.check(`app-unlock:host:${host}`, UNLOCK_LIMIT);
		const found = await bundleByHost(db, host);
		const ok = found?.access === "password" && found.passwordHash ? await verifyPassword(body.password, found.passwordHash) : (await dummyVerify(body.password), false);
		if (!ok || !found) {
			await deps.limiter.record(`app-unlock:ip:${clientIp(c)}`);
			await deps.limiter.record(`app-unlock:host:${host}`);
			throw new RequestError(403, "wrong_password", "That password does not open this app.");
		}
		const { redirect } = await deps.apps.mintGuestTicket(found.appId, url.toString());
		return c.json({ redirect }, 200);
	});

	v1.openapi(available, async (c) => {
		const sub = c.req.valid("param").sub.toLowerCase();
		const { org: orgRef, app: exceptId } = c.req.valid("query");
		const { org } = await requireOrgMember(c, orgRef);
		const domain = domainOf(await orgRunners(org.id));
		const address = domain ? `${sub}.${domain}` : null;
		const refusal = subdomainRefusal(sub);
		if (refusal) return c.json({ subdomain: sub, available: false, reason: refusal, address }, 200);
		const [taken] = await db
			.select({ id: app.objectId })
			.from(app)
			.where(exceptId ? and(eq(app.subdomain, sub), ne(app.objectId, exceptId)) : eq(app.subdomain, sub));
		return c.json({ subdomain: sub, available: !taken, reason: taken ? ("taken" as const) : null, address }, 200);
	});
}

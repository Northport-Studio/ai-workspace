/**
 * A76: hosted apps become `.app` bundles. Per project on layout v2, each app of the project's own hosting config
 * (`app_config`, scope `workspace`, not disabled) gets `.yard/apps/<name>.app/app.yaml` (`yard/app@1`: its `AppSpec`,
 * repository, address and access) written on the runner (`objects.create`), its `object` row (kind `app`) and its `app`
 * index row, tied back by `legacy_app_config_id`.
 *
 * What answers today keeps answering: the address is the one the app has now (its public edge label on `*.yrd.sh`,
 * else its instance's subdomain), and nothing old is changed: `app_config`, `app_env` (sealed values stay in `secret`
 * under their ids), `hosted_instance`, `public_host` are only read. Rollback is removing the bundles and `app` rows.
 *
 * Idempotent: a config that has its `app` row is done. A bundle written by a run cut off before its row is found again
 * (same name and repository) and used, not made twice. An offline runner's project is not offered (`scopes`).
 */
import { AppBundle, bundlePathOf, isValidBundleStem } from "@yard/shared/objects";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq, isNull } from "drizzle-orm";
import { app, appConfig, hostedInstance, object, project, publicHost, repo } from "../../../db/schema/index.ts";
import type { AppDeps } from "../../../deps.ts";
import type { MigrationJob } from "../registry.ts";
import { ensureBundleObject, fileDeps, onlineV2Projects } from "./prototypes-to-yproto.ts";

type FileDeps = Pick<AppDeps, "db" | "links">;
type Project = { id: string; orgId: string; runnerId: string; slug: string };

const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const subdomainOf = (text: string): string =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/^-+/, "")
		.slice(0, 63)
		.replace(/-+$/, "") || "app";

/** A subdomain no other app holds: the one it answers on now when it has one. */
async function freeSubdomain(deps: FileDeps, want: string): Promise<string> {
	for (let n = 1; n < 500; n++) {
		const candidate = n === 1 ? want : `${want.slice(0, 60 - String(n).length)}-${n}`;
		const [taken] = await deps.db.select({ id: app.objectId }).from(app).where(eq(app.subdomain, candidate));
		if (!taken) return candidate;
	}
	throw new Error("no free subdomain");
}

export type AppMigrateOutcome = { configId: string; state: "written" | "reused" | "done"; path: string; subdomain: string };

/** Migrates one project's hosted apps; what happened to each. */
export async function migrateProjectApps(deps: FileDeps, at: Project, onEach?: (done: number, total: number) => Promise<void>): Promise<AppMigrateOutcome[]> {
	const configs = await deps.db
		.select({ c: appConfig, repoSlug: repo.slug })
		.from(appConfig)
		.innerJoin(repo, eq(repo.id, appConfig.repoId))
		.where(and(eq(appConfig.scope, "workspace"), eq(appConfig.workspaceId, at.id), eq(appConfig.disabled, false)))
		.orderBy(appConfig.name, appConfig.id);
	const out: AppMigrateOutcome[] = [];
	for (const [i, { c, repoSlug }] of configs.entries()) {
		out.push(await migrateOne(deps, at, c, repoSlug));
		await onEach?.(i + 1, configs.length);
	}
	return out;
}

async function migrateOne(deps: FileDeps, at: Project, c: typeof appConfig.$inferSelect, repoSlug: string): Promise<AppMigrateOutcome> {
	const [had] = await deps.db.select({ objectId: app.objectId, subdomain: app.subdomain }).from(app).where(eq(app.legacyAppConfigId, c.id));
	if (had) return { configId: c.id, state: "done", path: "", subdomain: had.subdomain };
	const own = and(eq(hostedInstance.workspaceId, at.id), isNull(hostedInstance.containerId), isNull(hostedInstance.environmentId), eq(hostedInstance.repoId, c.repoId), eq(hostedInstance.appName, c.name));
	const [inst] = await deps.db.select().from(hostedInstance).where(own);
	const [edge] = await deps.db
		.select({ label: publicHost.label })
		.from(publicHost)
		.where(and(eq(publicHost.workspaceId, at.id), isNull(publicHost.containerId), isNull(publicHost.environmentId), eq(publicHost.repoId, c.repoId), eq(publicHost.appName, c.name)));
	// The address it answers on now is kept as it is; only an app with none gets a new one.
	const kept = [edge?.label, inst?.subdomain].find((s): s is string => !!s && SUBDOMAIN.test(s));
	const subdomain = kept ?? (await freeSubdomain(deps, subdomainOf(`${c.name}-${at.slug}`)));
	const visibility = inst?.urls[0]?.visibility;
	const access = visibility === "public" || visibility === "link" ? "link" : "org";
	const identity = AppBundle.parse({ schema: "yard/app@1", name: c.name, source: { repo: repoSlug, ref: null }, build: c.spec, subdomain, access, persistence: "keep" });
	const { schema: _schema, ...fields } = identity;

	const root: RootRef = { workspaceId: at.id, scope: "workspace" };
	const call = deps.links.call.bind(deps.links);
	const stem = isValidBundleStem(c.name) ? c.name : "app";
	let path: string | null = null;
	let state: AppMigrateOutcome["state"] = "written";
	// A bundle a cut-off run wrote for this config (same name and repository) and no row took yet.
	for (let n = 1; n < 20 && path === null; n++) {
		const candidate = bundlePathOf("app", n === 1 ? stem : `${stem}-${n}`);
		const stat = await call(at.runnerId, "fs.stat", { root, path: `${candidate}/app.yaml` });
		if (!stat.exists) break;
		const raw = await call(at.runnerId, "objects.read", { workspaceId: at.id, bundle: candidate, path: "app.yaml" });
		let parsed: AppBundle | null = null;
		try {
			const r = AppBundle.safeParse(Bun.YAML.parse(raw.content));
			parsed = r.success ? r.data : null;
		} catch {
			parsed = null;
		}
		if (parsed?.name !== c.name || parsed.source?.repo !== repoSlug) continue;
		// Another config's app already holds this bundle.
		const [taken] = await deps.db.select({ id: app.objectId }).from(app).innerJoin(object, eq(object.id, app.objectId)).where(and(eq(object.projectId, at.id), eq(object.path, candidate)));
		if (taken) continue;
		path = candidate;
		state = "reused";
	}
	if (path === null) {
		const info = await call(at.runnerId, "objects.create", { workspaceId: at.id, kind: "app", title: c.name, stem, identity: fields as Record<string, unknown> });
		path = info.path;
	}
	const objectId = await ensureBundleObject(deps, { orgId: at.orgId, projectId: at.id, kind: "app", path, title: c.name });
	await deps.db
		.insert(app)
		.values({ objectId, orgId: at.orgId, projectId: at.id, subdomain, access, persistence: "keep", runsOn: inst?.runnerId ?? null, status: inst?.state === "running" ? "live" : "stopped", legacyAppConfigId: c.id })
		.onConflictDoNothing();
	const [row] = await deps.db.select({ id: app.objectId }).from(app).where(eq(app.legacyAppConfigId, c.id));
	if (!row) throw new Error(`the app row of ${c.id} was not written (its object or subdomain is held by another app)`);
	return { configId: c.id, state, path, subdomain };
}

export const hostingToAppsJob: MigrationJob = {
	name: "hosting-to-apps",
	scope: "project",
	async scopes(deps) {
		return (await onlineV2Projects(deps)).map((p) => p.id);
	},
	async run({ deps, scopeId, progress }) {
		const files = fileDeps(deps);
		if (!files) throw new Error("no runner link in this process");
		const [p] = await deps.db.select({ id: project.id, orgId: project.orgId, runnerId: project.runnerId, layoutVersion: project.layoutVersion, slug: project.slug }).from(project).where(eq(project.id, scopeId!));
		if (!p) return;
		if (!p.runnerId || p.layoutVersion !== 2) throw new Error("the project is not on layout v2 with a runner yet");
		await migrateProjectApps(files, { id: p.id, orgId: p.orgId, runnerId: p.runnerId, slug: p.slug }, progress);
		await progress(1, 1);
	},
};

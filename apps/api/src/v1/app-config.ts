import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, RequestError } from "@yard/shared";
import { AppConfig, AppConfigList, Ok, PutAppConfigBody, PutWorkspaceAppsSettingsBody, WorkspaceAppsSettings } from "@yard/shared/contract";
import { AppName, type AppSpec } from "@yard/shared/protocol";
import { and, eq, inArray } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { appConfig, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { layerOf } from "../lib/apps/resolve.ts";
import { projectRepoBySlug, requireProject, workspaceRepoBySlug } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["apps"];
const WsApp = z.object({ ws: z.string(), repo: z.string(), name: z.string() });
const CtrApp = z.object({ id: z.string(), repo: z.string(), name: z.string() });
const OrgRepo = z.object({ org: z.string(), repo: z.string() });

const wsList = createRoute({ method: "get", path: "/workspaces/{ws}/apps", tags, summary: "The workspace's app configs (its own layer)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(AppConfigList), ...errorResponses } });
const wsGet = createRoute({ method: "get", path: "/workspaces/{ws}/apps/{repo}/{name}", tags, summary: "One app config of the workspace layer", request: { params: WsApp }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const wsPut = createRoute({ method: "put", path: "/workspaces/{ws}/apps/{repo}/{name}", tags, summary: "Create or replace an app in the workspace layer (every project of the workspace sees it); disabled hides an org default", request: { params: WsApp, body: jsonBody(PutAppConfigBody) }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const wsDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/apps/{repo}/{name}", tags, summary: "Remove an app from the workspace layer", request: { params: WsApp }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const saveDefault = createRoute({ method: "post", path: "/workspaces/{ws}/apps/{repo}/save-as-default", tags, summary: "Make the workspace's apps of a repository the org default for it (org admins)", request: { params: z.object({ ws: z.string(), repo: z.string() }) }, responses: { 200: jsonRes(AppConfigList), ...errorResponses } });
const settingsGet = createRoute({ method: "get", path: "/workspaces/{ws}/apps/settings", tags, summary: "Which hoster the workspace's apps run on", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(WorkspaceAppsSettings), ...errorResponses } });
const settingsPut = createRoute({ method: "put", path: "/workspaces/{ws}/apps/settings", tags, summary: "Choose the hoster the workspace's apps run on (null: the org's, else an official one)", request: { params: z.object({ ws: z.string() }), body: jsonBody(PutWorkspaceAppsSettingsBody) }, responses: { 200: jsonRes(WorkspaceAppsSettings), ...errorResponses } });
const ctrGet = createRoute({ method: "get", path: "/containers/{id}/apps/config/{repo}/{name}", tags, summary: "A project-layer app config", request: { params: CtrApp }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const ctrPut = createRoute({ method: "put", path: "/containers/{id}/apps/config/{repo}/{name}", tags, summary: "Create or replace an app in the project layer (only this project sees it); disabled hides an inherited app here", request: { params: CtrApp, body: jsonBody(PutAppConfigBody) }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const ctrDelete = createRoute({ method: "delete", path: "/containers/{id}/apps/config/{repo}/{name}", tags, summary: "Remove an app from the project layer", request: { params: CtrApp }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const promote = createRoute({ method: "post", path: "/containers/{id}/apps/config/{repo}/{name}/promote", tags, summary: "Move a project-layer app to the workspace layer, so every project sees it", request: { params: CtrApp }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const orgList = createRoute({ method: "get", path: "/orgs/{org}/repos/{repo}/apps", tags, summary: "The org default apps of a repository", request: { params: OrgRepo }, responses: { 200: jsonRes(AppConfigList), ...errorResponses } });
const orgPut = createRoute({ method: "put", path: "/orgs/{org}/repos/{repo}/apps/{name}", tags, summary: "Create or replace an org default app (org admins)", request: { params: OrgRepo.extend({ name: z.string() }), body: jsonBody(PutAppConfigBody) }, responses: { 200: jsonRes(AppConfig), ...errorResponses } });
const orgDelete = createRoute({ method: "delete", path: "/orgs/{org}/repos/{repo}/apps/{name}", tags, summary: "Remove an org default app (org admins)", request: { params: OrgRepo.extend({ name: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

type Row = typeof appConfig.$inferSelect;
type Owner = { scope: "org"; orgId: string } | { scope: "workspace"; orgId: string; workspaceId: string } | { scope: "container"; orgId: string; workspaceId: string; containerId: string };

/** What an app's kind needs; the schema alone cannot say it. */
export function checkSpec(spec: AppSpec): void {
	const bad = (message: string) => {
		throw new RequestError(400, "invalid_app", message);
	};
	if (spec.kind === "database" && !spec.engine) bad("A database app names its engine: postgres, mysql or redis.");
	if (spec.kind === "service" && !spec.start) bad("A service app needs a start command.");
	if (spec.kind === "static" && !spec.publishDir) bad("A static app needs the directory to publish (publishDir).");
	if ((spec.kind === "service" || spec.kind === "static" || spec.kind === "dockerfile") && !spec.ports.some((p) => p.protocol !== "tcp") && !spec.disabled) bad("Give the app at least one http port.");
	const names = spec.ports.map((p) => p.name);
	if (new Set(names).size !== names.length) bad("Each port needs its own name.");
}

const ownerWhere = (o: Owner) =>
	o.scope === "org" ? and(eq(appConfig.scope, "org"), eq(appConfig.orgId, o.orgId)) : o.scope === "workspace" ? and(eq(appConfig.scope, "workspace"), eq(appConfig.workspaceId, o.workspaceId)) : and(eq(appConfig.scope, "container"), eq(appConfig.containerId, o.containerId));

/** Config layers: org defaults per repository, the workspace's (the source of truth), and a project's. */
export function registerAppConfigRoutes(v1: App, deps: AppDeps): void {
	const { db, apps } = deps;

	const toDto = async (row: Row): Promise<z.infer<typeof AppConfig>> => {
		const [r] = await db.select({ slug: repo.slug }).from(repo).where(eq(repo.id, row.repoId));
		return { id: row.id, layer: layerOf(row.scope), repo: r?.slug ?? "", repoId: row.repoId, name: row.name, spec: row.spec, disabled: row.disabled, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() };
	};

	const find = async (o: Owner, repoId: string, name: string) => (await db.select().from(appConfig).where(and(ownerWhere(o), eq(appConfig.repoId, repoId), eq(appConfig.name, name))))[0] ?? null;

	const save = async (o: Owner, repoId: string, name: string, spec: AppSpec, userId: string): Promise<Row> => {
		if (!AppName.safeParse(name).success) throw new RequestError(400, "invalid_app", "An app name is lower-case letters, digits and dashes.");
		checkSpec(spec);
		const values = { spec, disabled: spec.disabled, updatedBy: userId, updatedAt: new Date() };
		const existing = await find(o, repoId, name);
		const [row] = existing
			? await db.update(appConfig).set(values).where(eq(appConfig.id, existing.id)).returning()
			: await db
					.insert(appConfig)
					.values({ scope: o.scope, orgId: o.orgId, workspaceId: "workspaceId" in o ? o.workspaceId : null, containerId: "containerId" in o ? o.containerId : null, repoId, name, ...values })
					.returning();
		return row!;
	};

	const changed = (o: Owner) => {
		if (o.scope === "workspace") apps.configChanged(o.workspaceId, null);
		else if (o.scope === "container") apps.configChanged(o.workspaceId, o.containerId);
	};

	/** Every workspace that has this repository: they inherit the org default. */
	const orgChanged = async (orgId: string, repoId: string) => {
		const rows = await db.select({ id: workspace.id }).from(workspaceRepo).innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId)).where(and(eq(workspaceRepo.repoId, repoId), eq(workspace.orgId, orgId)));
		for (const r of rows) apps.configChanged(r.id, null);
	};

	v1.openapi(wsList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await db.select().from(appConfig).where(ownerWhere({ scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id })).orderBy(appConfig.name);
		return c.json({ configs: await Promise.all(rows.map(toDto)) }, 200);
	});

	v1.openapi(wsGet, async (c) => {
		const { ws, repo: slug, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const r = await workspaceRepoBySlug(c, scope.workspace.id, slug);
		const row = await find({ scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id }, r.id, name);
		if (!row) throw new RequestError(404, "app_not_found", `The workspace has no app ${slug}/${name}.`);
		return c.json(await toDto(row), 200);
	});

	v1.openapi(wsPut, async (c) => {
		const { ws, repo: slug, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const r = await workspaceRepoBySlug(c, scope.workspace.id, slug);
		const owner: Owner = { scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id };
		const row = await save(owner, r.id, name, c.req.valid("json").spec, scope.auth.user.id);
		changed(owner);
		return c.json(await toDto(row), 200);
	});

	v1.openapi(wsDelete, async (c) => {
		const { ws, repo: slug, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const r = await workspaceRepoBySlug(c, scope.workspace.id, slug);
		const owner: Owner = { scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id };
		await db.delete(appConfig).where(and(ownerWhere(owner), eq(appConfig.repoId, r.id), eq(appConfig.name, name)));
		changed(owner);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(saveDefault, async (c) => {
		const { ws, repo: slug } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		if (!isOrgAdmin(scope.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can change the org default apps.");
		const r = await workspaceRepoBySlug(c, scope.workspace.id, slug);
		const mine = await db.select().from(appConfig).where(and(ownerWhere({ scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id }), eq(appConfig.repoId, r.id)));
		const org: Owner = { scope: "org", orgId: scope.org.id };
		// The default becomes exactly this workspace's apps: copies, so later edits on either side stay apart.
		await db.transaction(async (tx) => {
			await tx.delete(appConfig).where(and(ownerWhere(org), eq(appConfig.repoId, r.id)));
			const kept = mine.filter((m) => !m.disabled);
			if (kept.length) await tx.insert(appConfig).values(kept.map((m) => ({ scope: "org" as const, orgId: scope.org.id, repoId: r.id, name: m.name, spec: m.spec, disabled: false, updatedBy: scope.auth.user.id })));
		});
		await orgChanged(scope.org.id, r.id);
		const rows = await db.select().from(appConfig).where(and(ownerWhere(org), eq(appConfig.repoId, r.id))).orderBy(appConfig.name);
		return c.json({ configs: await Promise.all(rows.map(toDto)) }, 200);
	});

	const settingsOf = async (orgId: string, chosen: string | null) => ({
		hosterId: chosen,
		hosters: (await apps.hosterChoices(orgId)).map((h) => ({ id: h.id, name: h.name, domain: h.domain, online: deps.hosters.isOnline(h.id), kind: h.scope })),
	});

	v1.openapi(settingsGet, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await settingsOf(scope.org.id, scope.workspace.appsHosterId), 200);
	});

	v1.openapi(settingsPut, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const { hosterId } = c.req.valid("json");
		if (hosterId && !(await apps.hosterChoices(scope.org.id)).some((h) => h.id === hosterId)) throw new RequestError(404, "hoster_not_found", "This organization has no such hoster.");
		await db.update(workspace).set({ appsHosterId: hosterId }).where(eq(workspace.id, scope.workspace.id));
		apps.configChanged(scope.workspace.id, null);
		return c.json(await settingsOf(scope.org.id, hosterId), 200);
	});

	const projectOwner = async (c: Context<AppEnv>, id: string, need: "view" | "edit", slug: string) => {
		const { row, scope } = await requireProject(c, id, need);
		const r = await projectRepoBySlug(c, row.id, slug);
		return { row, scope, repo: r, owner: { scope: "container", orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: row.id } as Owner };
	};

	v1.openapi(ctrGet, async (c) => {
		const { id, repo: slug, name } = c.req.valid("param");
		const { owner, repo: r } = await projectOwner(c, id, "view", slug);
		const row = await find(owner, r.id, name);
		if (!row) throw new RequestError(404, "app_not_found", `This project has no app ${slug}/${name} of its own.`);
		return c.json(await toDto(row), 200);
	});

	v1.openapi(ctrPut, async (c) => {
		const { id, repo: slug, name } = c.req.valid("param");
		const { owner, repo: r, scope } = await projectOwner(c, id, "edit", slug);
		const row = await save(owner, r.id, name, c.req.valid("json").spec, scope.auth.user.id);
		changed(owner);
		return c.json(await toDto(row), 200);
	});

	v1.openapi(ctrDelete, async (c) => {
		const { id, repo: slug, name } = c.req.valid("param");
		const { owner, repo: r } = await projectOwner(c, id, "edit", slug);
		await db.delete(appConfig).where(and(ownerWhere(owner), eq(appConfig.repoId, r.id), eq(appConfig.name, name)));
		changed(owner);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(promote, async (c) => {
		const { id, repo: slug, name } = c.req.valid("param");
		const { owner, repo: r, scope } = await projectOwner(c, id, "edit", slug);
		const mine = await find(owner, r.id, name);
		if (!mine) throw new RequestError(404, "app_not_found", `This project has no app ${slug}/${name} of its own to promote.`);
		const wsOwner: Owner = { scope: "workspace", orgId: scope.org.id, workspaceId: scope.workspace.id };
		const row = await save(wsOwner, r.id, name, { ...mine.spec, disabled: mine.disabled }, scope.auth.user.id);
		await db.delete(appConfig).where(eq(appConfig.id, mine.id));
		changed(wsOwner);
		return c.json(await toDto(row), 200);
	});

	const orgRepo = async (orgId: string, slug: string) => {
		const [r] = await db.select().from(repo).where(and(eq(repo.orgId, orgId), eq(repo.slug, slug)));
		if (!r) throw new RequestError(404, "repo_not_found", `The organization has no repository ${slug}.`);
		return r;
	};

	v1.openapi(orgList, async (c) => {
		const { org: orgRef, repo: slug } = c.req.valid("param");
		const scope = await requireOrgMember(c, orgRef);
		const r = await orgRepo(scope.org.id, slug);
		const rows = await db.select().from(appConfig).where(and(ownerWhere({ scope: "org", orgId: scope.org.id }), inArray(appConfig.repoId, [r.id]))).orderBy(appConfig.name);
		return c.json({ configs: await Promise.all(rows.map(toDto)) }, 200);
	});

	v1.openapi(orgPut, async (c) => {
		const { org: orgRef, repo: slug, name } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const r = await orgRepo(scope.org.id, slug);
		const row = await save({ scope: "org", orgId: scope.org.id }, r.id, name, c.req.valid("json").spec, scope.auth.user.id);
		await orgChanged(scope.org.id, r.id);
		return c.json(await toDto(row), 200);
	});

	v1.openapi(orgDelete, async (c) => {
		const { org: orgRef, repo: slug, name } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const r = await orgRepo(scope.org.id, slug);
		await db.delete(appConfig).where(and(ownerWhere({ scope: "org", orgId: scope.org.id }), eq(appConfig.repoId, r.id), eq(appConfig.name, name)));
		await orgChanged(scope.org.id, r.id);
		return c.json({ ok: true as const }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AppEnvList, AppName, AppResolvedEnv, PutAppEnvBody, PutAppEnvVarBody } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { App } from "@yard/api/app.ts";
import { appEnv, repo, workspaceRepo } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { envSecretName, storedSecretRows } from "@yard/api/lib/apps/env.ts";
import { AppEnvironments } from "@yard/api/lib/apps/environments.ts";
import { type AppEnvRow, envOwnerWhere, envRows } from "@yard/api/lib/apps/resolve.ts";
import { projectRepoBySlug, requireProject, workspaceRepoBySlug } from "@yard/api/lib/apps/scope.ts";
import { deleteCustomerSecret, putCustomerSecret } from "@yard/api/lib/vault.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["apps"];

/** Whose env layer: a project's (`containerId`), an environment's (`environmentId`), or the workspace's own (neither). */
type Owner = { orgId: string; workspaceId: string; containerId: string | null; environmentId?: string | null };
const scopeOf = (owner: Owner) => (owner.containerId ? ("container" as const) : owner.environmentId ? ("environment" as const) : ("workspace" as const));

const EnvParam = z.object({ ws: z.string(), env: z.string() });
const EnvApp = EnvParam.extend({ repo: z.string(), name: AppName });
const envGet = createRoute({ method: "get", path: "/workspaces/{ws}/app-environments/{env}/env", tags, summary: "An environment's own env values for apps, which win over the workspace's for its apps only (secret values are never returned)", request: { params: EnvParam }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const envPut = createRoute({ method: "put", path: "/workspaces/{ws}/app-environments/{env}/env", tags, summary: "Replace an environment's own env values for apps; a secret sent without a value keeps the stored one", request: { params: EnvParam, body: jsonBody(PutAppEnvBody) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const envAppEnv = createRoute({ method: "get", path: "/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env", tags, summary: "Every variable one app of an environment runs with, its source and status (the environment's values over the workspace's)", request: { params: EnvApp }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const wsGet = createRoute({ method: "get", path: "/workspaces/{ws}/apps/env", tags, summary: "The workspace's env values for apps (secret values are never returned)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const wsPut = createRoute({ method: "put", path: "/workspaces/{ws}/apps/env", tags, summary: "Replace the workspace's env values for apps; a secret sent without a value keeps the stored one", request: { params: z.object({ ws: z.string() }), body: jsonBody(PutAppEnvBody) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const ctrGet = createRoute({ method: "get", path: "/containers/{id}/apps/env", tags, summary: "The project's env values for apps (secret values are never returned)", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const ctrPut = createRoute({ method: "put", path: "/containers/{id}/apps/env", tags, summary: "Replace the project's env values for apps; they win over the workspace's", request: { params: z.object({ id: z.string() }), body: jsonBody(PutAppEnvBody) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });

const VarName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "letters, digits and _");
const WsApp = z.object({ ws: z.string(), repo: z.string(), name: AppName });
const CtrApp = z.object({ id: z.string(), repo: z.string(), name: AppName });
const envVarPut = createRoute({ method: "put", path: "/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}", tags, summary: "Set one variable for one app in an environment's env: it wins over the workspace's for that environment at the next start", request: { params: EnvApp.extend({ var: VarName }), body: jsonBody(PutAppEnvVarBody) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const envVarDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}", tags, summary: "Remove one app's own value of a variable from an environment's env. 404 `env_not_found` when it has none.", request: { params: EnvApp.extend({ var: VarName }) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const wsAppEnv = createRoute({ method: "get", path: "/workspaces/{ws}/apps/{repo}/{name}/env", tags, summary: "Every variable one app of the workspace runs with: its value (a secret's is never returned), where it comes from (injected, a database, a link to a sibling app, the app's own default, or a layer's env value) and whether it needs a value or links to an app that is not there", request: { params: WsApp }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const ctrAppEnv = createRoute({ method: "get", path: "/containers/{id}/apps/{repo}/{name}/env", tags, summary: "Every variable one app of a project runs with, its source and status (the project's values over the workspace's)", request: { params: CtrApp }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const wsVarPut = createRoute({ method: "put", path: "/workspaces/{ws}/apps/{repo}/{name}/env/{var}", tags, summary: "Set one variable for one app in the workspace's env: a value of that app's own, which wins over what it inherits at the next start", request: { params: WsApp.extend({ var: VarName }), body: jsonBody(PutAppEnvVarBody) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const wsVarDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/apps/{repo}/{name}/env/{var}", tags, summary: "Remove one app's own value of a variable from the workspace's env: the app gets what it inherits again. 404 `env_not_found` when it has none.", request: { params: WsApp.extend({ var: VarName }) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const ctrVarPut = createRoute({ method: "put", path: "/containers/{id}/apps/{repo}/{name}/env/{var}", tags, summary: "Set one variable for one app in the project's env: it wins over the workspace's at the next start", request: { params: CtrApp.extend({ var: VarName }), body: jsonBody(PutAppEnvVarBody) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });
const ctrVarDelete = createRoute({ method: "delete", path: "/containers/{id}/apps/{repo}/{name}/env/{var}", tags, summary: "Remove one app's own value of a variable from the project's env. 404 `env_not_found` when it has none.", request: { params: CtrApp.extend({ var: VarName }) }, responses: { 200: jsonRes(AppResolvedEnv), ...errorResponses } });

/**
 * Env values of the workspace and project layers. They apply after an app's
 * own defaults, the project's last; nobody's personal values take part, so
 * everyone who starts an app gets the same env.
 */
export default function registerAppEnvRoutes(v1: App, deps: AppDeps): void {
	const { db, apps } = deps;

	const list = async (orgId: string, workspaceId: string, containerId: string | null, environmentId: string | null = null) => {
		const rows = await envRows(db, { workspaceId, containerId, environmentId });
		const stored = await storedSecretRows(db, orgId, rows);
		const slugs = new Map((await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, workspaceId))).map((r) => [r.id, r.slug]));
		const order = (r: AppEnvRow) => `${r.repoId ? slugs.get(r.repoId) : ""}\u0000${r.appName ?? ""}\u0000${r.name}`;
		return {
			entries: rows
				.sort((a, b) => order(a).localeCompare(order(b)))
				// A secret's value stays in the API: the answer says only that one is set.
				.map((r) => ({ repo: r.repoId ? (slugs.get(r.repoId) ?? null) : null, app: r.appName, name: r.name, value: r.secret ? null : r.value, secret: r.secret, set: r.secret ? stored.has(r.id) : r.value !== null })),
		};
	};

	const replace = async (owner: Owner, body: z.infer<typeof PutAppEnvBody>, userId: string) => {
		const repos = new Map((await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, owner.workspaceId))).map((r) => [r.slug, r.id]));
		const existing = await envRows(db, owner);
		const keyOf = (repoId: string | null, app: string | null, name: string) => `${repoId ?? ""}\u0000${app ?? ""}\u0000${name}`;
		const byKey = new Map(existing.map((r) => [keyOf(r.repoId, r.appName, r.name), r]));
		const seen = new Set<string>();
		for (const entry of body.entries) {
			const repoId = entry.repo ? repos.get(entry.repo) : null;
			if (entry.repo && !repoId) throw new RequestError(400, "repo_not_found", `No repository ${entry.repo} is in this workspace.`);
			if (entry.app && !repoId) throw new RequestError(400, "invalid_env", "An env value for one app also names its repository.");
			const key = keyOf(repoId ?? null, entry.app, entry.name);
			if (seen.has(key)) throw new RequestError(400, "invalid_env", `${entry.name} is set twice for the same apps.`);
			seen.add(key);
			const old = byKey.get(key);
			// A secret sent back without a value keeps what is stored.
			if (entry.secret && entry.value === null && !entry.sealed && !old?.secret) throw new RequestError(400, "invalid_env", `Give ${entry.name} a value.`);
			const values = { value: entry.secret ? null : (entry.value ?? ""), secret: entry.secret, updatedBy: userId, updatedAt: new Date() };
			const [row] = old
				? await db.update(appEnv).set(values).where(eq(appEnv.id, old.id)).returning()
				: await db.insert(appEnv).values({ scope: scopeOf(owner), orgId: owner.orgId, workspaceId: owner.workspaceId, containerId: owner.containerId, environmentId: owner.environmentId ?? null, repoId: repoId ?? null, appName: entry.app, name: entry.name, ...values }).returning();
			// A new secret value comes sealed to the org vault (decision 22); plain only from a client older than the vault.
			if (entry.secret) await putCustomerSecret(deps, "org", owner.orgId, envSecretName(row!.id), owner.orgId, { sealed: entry.sealed, value: entry.value });
			if (!entry.secret && old?.secret) await deleteCustomerSecret(deps, "org", owner.orgId, envSecretName(old.id));
		}
		for (const [key, old] of byKey) {
			if (seen.has(key)) continue;
			await db.delete(appEnv).where(eq(appEnv.id, old.id));
			if (old.secret) await deleteCustomerSecret(deps, "org", owner.orgId, envSecretName(old.id));
		}
		apps.configChanged(owner.workspaceId, owner.containerId);
	};

	/** The app's own row for a name in one layer (never a repository-wide or every-app one). */
	const ownRow = async (owner: Omit<Owner, "orgId">, repoId: string, app: string, name: string) => {
		const [found] = await db
			.select()
			.from(appEnv)
			.where(and(envOwnerWhere(owner), eq(appEnv.repoId, repoId), eq(appEnv.appName, app), eq(appEnv.name, name)));
		return found ?? null;
	};

	const setVar = async (owner: Owner, repoId: string, app: string, name: string, body: z.infer<typeof PutAppEnvVarBody>, userId: string) => {
		const old = await ownRow(owner, repoId, app, name);
		if (body.value === null && !body.sealed && !(body.secret && old?.secret)) throw new RequestError(400, "invalid_env", `Give ${name} a value.`);
		const values = { value: body.secret ? null : (body.value ?? ""), secret: body.secret, updatedBy: userId, updatedAt: new Date() };
		const [row] = old
			? await db.update(appEnv).set(values).where(eq(appEnv.id, old.id)).returning()
			: await db.insert(appEnv).values({ scope: scopeOf(owner), orgId: owner.orgId, workspaceId: owner.workspaceId, containerId: owner.containerId, environmentId: owner.environmentId ?? null, repoId, appName: app, name, ...values }).returning();
		if (body.secret) await putCustomerSecret(deps, "org", owner.orgId, envSecretName(row!.id), owner.orgId, { sealed: body.sealed, value: body.value });
		if (!body.secret && old?.secret) await deleteCustomerSecret(deps, "org", owner.orgId, envSecretName(old.id));
		apps.configChanged(owner.workspaceId, owner.containerId);
	};

	const removeVar = async (owner: Owner, repoId: string, app: string, name: string) => {
		const old = await ownRow(owner, repoId, app, name);
		if (!old) throw new RequestError(404, "env_not_found", `${app} has no value of its own for ${name} here.`);
		await db.delete(appEnv).where(eq(appEnv.id, old.id));
		if (old.secret) await deleteCustomerSecret(deps, "org", owner.orgId, envSecretName(old.id));
		apps.configChanged(owner.workspaceId, owner.containerId);
	};

	v1.openapi(wsAppEnv, async (c) => {
		const { ws, repo: slug, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		return c.json(await apps.envView({ workspace: scope.workspace }, { repo: slug, name }), 200);
	});

	v1.openapi(ctrAppEnv, async (c) => {
		const { id, repo: slug, name } = c.req.valid("param");
		const { row } = await requireProject(c, id, "view");
		return c.json(await apps.envView(row, { repo: slug, name }), 200);
	});

	v1.openapi(wsVarPut, async (c) => {
		const p = c.req.valid("param");
		const scope = await requireWorkspace(c, p.ws, "edit");
		const found = await workspaceRepoBySlug(c, scope.workspace.id, p.repo);
		await setVar({ orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: null }, found.id, p.name, p.var, c.req.valid("json"), scope.auth.user.id);
		return c.json(await apps.envView({ workspace: scope.workspace }, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(wsVarDelete, async (c) => {
		const p = c.req.valid("param");
		const scope = await requireWorkspace(c, p.ws, "edit");
		const found = await workspaceRepoBySlug(c, scope.workspace.id, p.repo);
		await removeVar({ orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: null }, found.id, p.name, p.var);
		return c.json(await apps.envView({ workspace: scope.workspace }, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(ctrVarPut, async (c) => {
		const p = c.req.valid("param");
		const { row, scope } = await requireProject(c, p.id, "edit");
		const found = await projectRepoBySlug(c, row.id, p.repo);
		await setVar({ orgId: scope.org.id, workspaceId: row.workspaceId, containerId: row.id }, found.id, p.name, p.var, c.req.valid("json"), scope.auth.user.id);
		return c.json(await apps.envView(row, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(ctrVarDelete, async (c) => {
		const p = c.req.valid("param");
		const { row, scope } = await requireProject(c, p.id, "edit");
		const found = await projectRepoBySlug(c, row.id, p.repo);
		await removeVar({ orgId: scope.org.id, workspaceId: row.workspaceId, containerId: row.id }, found.id, p.name, p.var);
		return c.json(await apps.envView(row, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(wsGet, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await list(scope.org.id, scope.workspace.id, null), 200);
	});

	v1.openapi(wsPut, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await replace({ orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: null }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await list(scope.org.id, scope.workspace.id, null), 200);
	});

	v1.openapi(ctrGet, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await list(scope.org.id, row.workspaceId, row.id), 200);
	});

	v1.openapi(ctrPut, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		await replace({ orgId: scope.org.id, workspaceId: row.workspaceId, containerId: row.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await list(scope.org.id, row.workspaceId, row.id), 200);
	});

	// ---- an environment's own layer (docs/hosting.md, Environments) ----

	const environments = new AppEnvironments(deps);
	const envOwner = async (c: Parameters<typeof requireWorkspace>[0], ws: string, env: string, need: "view" | "edit") => {
		const scope = await requireWorkspace(c, ws, need);
		const environment = await environments.find(scope.workspace, env);
		return { scope, environment, owner: { orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: null, environmentId: environment.id } };
	};

	v1.openapi(envGet, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment } = await envOwner(c, p.ws, p.env, "view");
		return c.json(await list(scope.org.id, scope.workspace.id, null, environment.id), 200);
	});

	v1.openapi(envPut, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment, owner } = await envOwner(c, p.ws, p.env, "edit");
		await replace(owner, c.req.valid("json"), scope.auth.user.id);
		return c.json(await list(scope.org.id, scope.workspace.id, null, environment.id), 200);
	});

	v1.openapi(envAppEnv, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment } = await envOwner(c, p.ws, p.env, "view");
		return c.json(await apps.envView({ workspace: scope.workspace, environment }, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(envVarPut, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment, owner } = await envOwner(c, p.ws, p.env, "edit");
		const found = await workspaceRepoBySlug(c, scope.workspace.id, p.repo);
		await setVar(owner, found.id, p.name, p.var, c.req.valid("json"), scope.auth.user.id);
		return c.json(await apps.envView({ workspace: scope.workspace, environment }, { repo: p.repo, name: p.name }), 200);
	});

	v1.openapi(envVarDelete, async (c) => {
		const p = c.req.valid("param");
		const { scope, environment, owner } = await envOwner(c, p.ws, p.env, "edit");
		const found = await workspaceRepoBySlug(c, scope.workspace.id, p.repo);
		await removeVar(owner, found.id, p.name, p.var);
		return c.json(await apps.envView({ workspace: scope.workspace, environment }, { repo: p.repo, name: p.name }), 200);
	});
}

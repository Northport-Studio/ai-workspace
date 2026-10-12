import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AppEnvList, PutAppEnvBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { appEnv, repo, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { type AppEnvRow, envRows } from "../lib/apps/resolve.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { deleteCustomerSecret, putCustomerSecret } from "../lib/vault.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["apps"];
const wsGet = createRoute({ method: "get", path: "/workspaces/{ws}/apps/env", tags, summary: "The workspace's env values for apps (secret values are never returned)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const wsPut = createRoute({ method: "put", path: "/workspaces/{ws}/apps/env", tags, summary: "Replace the workspace's env values for apps; a secret sent without a value keeps the stored one", request: { params: z.object({ ws: z.string() }), body: jsonBody(PutAppEnvBody) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const ctrGet = createRoute({ method: "get", path: "/containers/{id}/apps/env", tags, summary: "The project's env values for apps (secret values are never returned)", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });
const ctrPut = createRoute({ method: "put", path: "/containers/{id}/apps/env", tags, summary: "Replace the project's env values for apps; they win over the workspace's", request: { params: z.object({ id: z.string() }), body: jsonBody(PutAppEnvBody) }, responses: { 200: jsonRes(AppEnvList), ...errorResponses } });

/**
 * Env values of the workspace and project layers. They apply after an app's
 * own defaults, the project's last; nobody's personal values take part, so
 * everyone who starts an app gets the same env.
 */
export function registerAppEnvRoutes(v1: App, deps: AppDeps): void {
	const { db, apps } = deps;

	const list = async (workspaceId: string, containerId: string | null) => {
		const rows = await envRows(db, { workspaceId, containerId });
		const slugs = new Map((await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, workspaceId))).map((r) => [r.id, r.slug]));
		const order = (r: AppEnvRow) => `${r.repoId ? slugs.get(r.repoId) : ""}\u0000${r.appName ?? ""}\u0000${r.name}`;
		return {
			entries: rows
				.sort((a, b) => order(a).localeCompare(order(b)))
				// A secret's value stays in the API: the answer says only that one is set.
				.map((r) => ({ repo: r.repoId ? (slugs.get(r.repoId) ?? null) : null, app: r.appName, name: r.name, value: r.secret ? null : r.value, secret: r.secret, set: r.secret ? true : r.value !== null })),
		};
	};

	const replace = async (owner: { orgId: string; workspaceId: string; containerId: string | null }, body: z.infer<typeof PutAppEnvBody>, userId: string) => {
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
				: await db.insert(appEnv).values({ scope: owner.containerId ? "container" : "workspace", orgId: owner.orgId, workspaceId: owner.workspaceId, containerId: owner.containerId, repoId: repoId ?? null, appName: entry.app, name: entry.name, ...values }).returning();
			// A new secret value comes sealed to the org vault (decision 22); plain only from a client older than the vault.
			if (entry.secret) await putCustomerSecret(deps, "org", owner.orgId, `app-env:${row!.id}`, owner.orgId, { sealed: entry.sealed, value: entry.value });
			if (!entry.secret && old?.secret) await deleteCustomerSecret(deps, "org", owner.orgId, `app-env:${old.id}`);
		}
		for (const [key, old] of byKey) {
			if (seen.has(key)) continue;
			await db.delete(appEnv).where(eq(appEnv.id, old.id));
			if (old.secret) await deleteCustomerSecret(deps, "org", owner.orgId, `app-env:${old.id}`);
		}
		apps.configChanged(owner.workspaceId, owner.containerId);
	};

	v1.openapi(wsGet, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await list(scope.workspace.id, null), 200);
	});

	v1.openapi(wsPut, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await replace({ orgId: scope.org.id, workspaceId: scope.workspace.id, containerId: null }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await list(scope.workspace.id, null), 200);
	});

	v1.openapi(ctrGet, async (c) => {
		const { row } = await requireProject(c, c.req.valid("param").id, "view");
		return c.json(await list(row.workspaceId, row.id), 200);
	});

	v1.openapi(ctrPut, async (c) => {
		const { row, scope } = await requireProject(c, c.req.valid("param").id, "edit");
		await replace({ orgId: scope.org.id, workspaceId: row.workspaceId, containerId: row.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await list(row.workspaceId, row.id), 200);
	});
}

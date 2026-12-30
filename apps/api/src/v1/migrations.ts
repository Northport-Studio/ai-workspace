import { createRoute, z } from "@hono/zod-openapi";
import { DataMigrationList } from "@yard/shared/contract";
import { desc, eq, inArray } from "drizzle-orm";
import type { App } from "../app.ts";
import { dataMigration, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { resetFailed } from "../lib/migrate/index.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgOwner } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["migrations"];

const orgList = createRoute({ method: "get", path: "/orgs/{org}/migrations", tags, summary: "The data migrations of an org and its projects", request: { params: z.object({ org: z.string() }) }, responses: { 200: jsonRes(DataMigrationList), ...errorResponses } });
const retry = createRoute({ method: "post", path: "/projects/{project}/migrations/retry", tags, summary: "Start a project's failed data migrations again", request: { params: z.object({ project: z.string() }) }, responses: { 200: jsonRes(DataMigrationList), ...errorResponses } });
const adminList = createRoute({ method: "get", path: "/admin/migrations", tags, summary: "Every data migration on this instance (instance admins)", responses: { 200: jsonRes(DataMigrationList), ...errorResponses } });

type Row = typeof dataMigration.$inferSelect;
const dto = (r: Row) => ({
	id: r.id,
	name: r.name,
	scopeKind: r.scopeKind,
	scopeId: r.scopeId,
	state: r.state,
	attempt: r.attempt,
	progress: r.progress ?? null,
	error: r.error,
	startedAt: r.startedAt?.toISOString() ?? null,
	finishedAt: r.finishedAt?.toISOString() ?? null,
});

/** Where the model change's data migrations stand (plan D, DM1): for an org's owner, a project's owner, and instance admins. */
export function registerMigrationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(orgList, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		const projects = await db.select({ id: project.id }).from(project).where(eq(project.orgId, scope.org.id));
		const ids = [scope.org.id, ...projects.map((p) => p.id)];
		const rows = await db.select().from(dataMigration).where(inArray(dataMigration.scopeId, ids)).orderBy(desc(dataMigration.createdAt));
		return c.json({ migrations: rows.map(dto) }, 200);
	});

	v1.openapi(retry, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "own");
		await resetFailed(deps, scope.workspace.id);
		const rows = await db.select().from(dataMigration).where(eq(dataMigration.scopeId, scope.workspace.id)).orderBy(desc(dataMigration.createdAt));
		return c.json({ migrations: rows.map(dto) }, 200);
	});

	v1.openapi(adminList, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select().from(dataMigration).orderBy(desc(dataMigration.createdAt)).limit(500);
		return c.json({ migrations: rows.map(dto) }, 200);
	});
}

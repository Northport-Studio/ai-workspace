import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { DataMigrationList, ProjectLayout, ProjectLayoutMoveInput } from "@yard/shared/contract";
import { desc, eq, inArray } from "drizzle-orm";
import type { App } from "../app.ts";
import { dataMigration, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { layoutStatus, migrateProjectLayout } from "../lib/layout-v2.ts";
import { resetFailed } from "../lib/migrate/index.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { requireOrgOwner } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["migrations"];

const orgList = createRoute({ method: "get", path: "/orgs/{org}/migrations", tags, summary: "The data migrations of an org and its projects", request: { params: z.object({ org: z.string() }) }, responses: { 200: jsonRes(DataMigrationList), ...errorResponses } });
const retry = createRoute({ method: "post", path: "/projects/{project}/migrations/retry", tags, summary: "Start a project's failed data migrations again", request: { params: z.object({ project: z.string() }) }, responses: { 200: jsonRes(DataMigrationList), ...errorResponses } });
const layoutGet = createRoute({ method: "get", path: "/projects/{project}/layout", tags, summary: "A project's folder layout and its move to layout v2", request: { params: z.object({ project: z.string() }) }, responses: { 200: jsonRes(ProjectLayout), ...errorResponses } });
const layoutMove = createRoute({
	method: "post",
	path: "/projects/{project}/layout/migrate",
	tags,
	summary: "Move a project's folder to layout v2 (or only rehearse it); progress goes out as project.migration",
	request: { params: z.object({ project: z.string() }), body: { content: { "application/json": { schema: ProjectLayoutMoveInput } }, required: false } },
	responses: { 202: jsonRes(ProjectLayout), ...errorResponses },
});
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

	v1.openapi(layoutGet, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json(await layoutStatus(deps, scope.workspace.id), 200);
	});

	// Started here, run in the background (a move takes a minute or two): the banner follows `project.migration`.
	v1.openapi(layoutMove, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "own");
		const input = ProjectLayoutMoveInput.parse((await c.req.json().catch(() => ({}))) ?? {});
		const status = await layoutStatus(deps, scope.workspace.id);
		if (status.blocker) throw new RequestError(409, "runner_unavailable", status.blocker);
		if (status.migrationState !== "live" && status.migrationState !== "failed") throw new RequestError(409, "layout_moving", "This project is being moved already.");
		void migrateProjectLayout(deps, scope.workspace.id, { rehearseOnly: input.rehearse }).catch((err) => console.error(JSON.stringify({ tag: "layout_v2_move_failed", workspaceId: scope.workspace.id, error: String(err) })));
		return c.json(status, 202);
	});

	v1.openapi(adminList, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select().from(dataMigration).orderBy(desc(dataMigration.createdAt)).limit(500);
		return c.json({ migrations: rows.map(dto) }, 200);
	});
}

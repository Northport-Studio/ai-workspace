import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { CleanupRunInput, CleanupStep, DataMigrationList, MigrationCheck, MigrationDryRun, MigrationSoak, OrgMigrationFlag, OrgMigrationFlagInput, OrgRollbackInput, OrgRollbackResult, ProjectLayout, ProjectLayoutMoveInput } from "@yard/shared/contract";
import { desc, eq, inArray } from "drizzle-orm";
import type { App } from "../app.ts";
import { dataMigration, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { layoutStatus, migrateProjectLayout } from "../lib/layout-v2.ts";
import { migrationCheck } from "../lib/migrate/check.ts";
import { migrationSoak, runCleanupStep } from "../lib/migrate/cleanup.ts";
import { resetFailed } from "../lib/migrate/index.ts";
import { dryRun, orgFlags, resolveOrg, rollbackOrg, setOrgFlag } from "../lib/migrate/rollout.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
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
// The rollout (DM44): dry run, staged per org, rollback per org, the soak, and the gated cleanup.
const OrgParam = z.object({ org: z.string() });
const adminDryRun = createRoute({ method: "get", path: "/admin/migrations/dry-run", tags, summary: "What the rollout would do for each org, and what blocks it; changes nothing", request: { query: z.object({ org: z.string().optional() }) }, responses: { 200: jsonRes(MigrationDryRun), ...errorResponses } });
const adminCheck = createRoute({ method: "get", path: "/admin/migrations/check", tags, summary: "Every old table's rows and where they go, what the upgrade cannot place (kept aside, never dropped), and the dry run; changes nothing", request: { query: z.object({ org: z.string().optional() }) }, responses: { 200: jsonRes(MigrationCheck), ...errorResponses } });
const adminFlag = createRoute({ method: "put", path: "/admin/migrations/orgs/{org}/flag", tags, summary: "Turn the move to the new model on or off for one org (staged rollout)", request: { params: OrgParam, body: jsonBody(OrgMigrationFlagInput) }, responses: { 200: jsonRes(OrgMigrationFlag), ...errorResponses } });
const adminRollback = createRoute({ method: "post", path: "/admin/migrations/orgs/{org}/rollback", tags, summary: "Roll one org back: its flag off and its project folders back on layout 1", request: { params: OrgParam, body: jsonBody(OrgRollbackInput) }, responses: { 200: jsonRes(OrgRollbackResult), ...errorResponses } });
const adminSoak = createRoute({ method: "get", path: "/admin/migrations/soak", tags, summary: "Days since the last rollback, the cleanup gate and the cleanup steps", responses: { 200: jsonRes(MigrationSoak), ...errorResponses } });
const adminCleanup = createRoute({
	method: "post",
	path: "/admin/migrations/cleanup/{step}",
	tags,
	summary: "Run one cleanup step; refused (409 cleanup_refused) unless the soak gate is open and the step's id is typed to confirm",
	request: { params: z.object({ step: z.string() }), body: jsonBody(CleanupRunInput) },
	responses: { 200: jsonRes(CleanupStep), ...errorResponses },
});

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
		// An org that was turned off (or rolled back) is only rehearsed until an admin turns it on again.
		if (!input.rehearse && (await orgFlags(deps, [scope.workspace.orgId])).get(scope.workspace.orgId)?.state === "off") throw new RequestError(409, "migration_off", "The move to the new layout is turned off for this organization.");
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

	v1.openapi(adminDryRun, async (c) => {
		requireInstanceAdmin(c);
		const only = c.req.valid("query").org;
		return c.json(await dryRun(deps, only ? (await resolveOrg(deps, only)).id : undefined), 200);
	});

	v1.openapi(adminCheck, async (c) => {
		requireInstanceAdmin(c);
		const only = c.req.valid("query").org;
		return c.json(await migrationCheck(deps, only ? (await resolveOrg(deps, only)).id : undefined), 200);
	});

	v1.openapi(adminFlag, async (c) => {
		const auth = requireInstanceAdmin(c);
		const target = await resolveOrg(deps, c.req.valid("param").org);
		const input = c.req.valid("json");
		return c.json(await setOrgFlag(deps, target.id, input.state, auth.user.id, input.reason), 200);
	});

	v1.openapi(adminRollback, async (c) => {
		const auth = requireInstanceAdmin(c);
		const target = await resolveOrg(deps, c.req.valid("param").org);
		return c.json(await rollbackOrg(deps, target.id, auth.user.id, c.req.valid("json").reason), 200);
	});

	v1.openapi(adminSoak, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await migrationSoak(deps), 200);
	});

	v1.openapi(adminCleanup, async (c) => {
		const auth = requireInstanceAdmin(c);
		return c.json(await runCleanupStep(deps, c.req.valid("param").step, { confirm: c.req.valid("json").confirm, actor: auth.user.id }), 200);
	});
}

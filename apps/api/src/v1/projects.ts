import { createRoute, z } from "@hono/zod-openapi";
import { effectiveWorkspaceRole, RequestError } from "@yard/shared";
import { CreateProjectInput, CreateProjectResult, DuplicateProjectBody, DuplicateProjectResult, Project, ProjectKeyCheck, ProjectKeyCheckBody, ProjectList, UpdateProjectBody } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { project, projectMember, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { setFeature } from "../lib/feature-switch.ts";
import { seedWorkspaceMods } from "../lib/mods/catalog.ts";
import { duplicateProject } from "../lib/project-duplicate.ts";
import { checkKey, renameKey } from "../lib/project-key.ts";
import { createProjectRows, finishProject } from "../lib/project-templates.ts";
import { requireOrgEditor, requireOrgMember } from "../lib/scope.ts";
import { personalPolicy, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["projects"];
const ProjectParam = z.object({ project: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/projects", tags, summary: "Projects the caller can open", request: { params: z.object({ org: z.string() }) }, responses: { 200: jsonRes(ProjectList), ...errorResponses } });
const get = createRoute({ method: "get", path: "/projects/{project}", tags, summary: "One project", request: { params: ProjectParam }, responses: { 200: jsonRes(Project), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/projects/{project}", tags, summary: "Rename a project, or change its key or colour", request: { params: ProjectParam, body: jsonBody(UpdateProjectBody) }, responses: { 200: jsonRes(Project), ...errorResponses } });
const keyCheck = createRoute({ method: "post", path: "/projects/{project}/key-check", tags, summary: "Whether a key is free for this project, and one that is", request: { params: ProjectParam, body: jsonBody(ProjectKeyCheckBody) }, responses: { 200: jsonRes(ProjectKeyCheck), ...errorResponses } });

const create = createRoute({
	method: "post",
	path: "/orgs/{org}/projects",
	tags,
	summary: "Make a project, from a template or blank, with its repositories and grants in one transaction",
	request: { params: z.object({ org: z.string() }), body: jsonBody(CreateProjectInput) },
	responses: { 200: jsonRes(CreateProjectResult), ...errorResponses },
});

const duplicate = createRoute({
	method: "post",
	path: "/projects/{project}/duplicate",
	tags,
	summary: "Make a copy of a project: its settings, parts, saved views, repositories (cloned again), grants and members; its open items only with `items`",
	request: { params: ProjectParam, body: jsonBody(DuplicateProjectBody) },
	responses: { 200: jsonRes(DuplicateProjectResult), ...errorResponses },
});

type Row = typeof project.$inferSelect;
export const projectDto = (r: Row): Project => ({
	id: r.id,
	orgId: r.orgId,
	slug: r.slug,
	name: r.name,
	key: r.key,
	colour: r.colour,
	itemSeq: r.itemSeq,
	migrationState: r.migrationState,
	createdAt: r.createdAt.toISOString(),
});

/**
 * Projects as the new model names them (plan D, DM7): the same rows and `ws_` ids as workspaces. Making, archiving
 * and deleting one stay on `/v1/workspaces/...`, which keeps working as the old name for these.
 */
export function registerProjectRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		// The org research library project (`kind: library`) is reached from Research, not listed.
		const rows = await db.select().from(project).where(and(eq(project.orgId, scope.org.id), ne(project.status, "archived"), isNull(project.kind))).orderBy(desc(project.updatedAt));
		const grants = new Map(
			(rows.length ? await db.select().from(projectMember).where(and(eq(projectMember.userId, scope.auth.user.id), inArray(projectMember.workspaceId, rows.map((r) => r.id)))) : []).map((g) => [g.workspaceId, g.role]),
		);
		const runnerIds = [...new Set(rows.map((r) => r.runnerId).filter((id): id is string => !!id))];
		const runners = new Map((runnerIds.length ? await db.select().from(runner).where(inArray(runner.id, runnerIds)) : []).map((r) => [r.id, r]));
		const projects = rows.filter((row) =>
			effectiveWorkspaceRole({ orgRole: scope.role, memberRole: grants.get(row.id) ?? null, orgAccess: row.orgAccess, personalRunner: personalPolicy(row.runnerId ? runners.get(row.runnerId) : null), userId: scope.auth.user.id }),
		);
		return c.json({ projects: projects.map(projectDto) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (!deps.links.isOnline(body.runnerId)) {
			await deps.workspaces.usableRunner(scope.org.id, body.runnerId, scope.auth.user.id);
			throw new RequestError(409, "runner_offline", "That computer is offline. Pick one that is online.");
		}
		const made = await createProjectRows(deps, scope.org.id, scope.auth.user.id, body);
		// Photos is off by default: picking the part, or a template that has it, is what switches it on for the project.
		if ((body.parts || body.templateId) && made.result.parts.includes("photos")) await setFeature(db, { orgId: scope.org.id, feature: "photos", project: made.row.id, enabled: true, by: scope.auth.user.id });
		// Defaults any project gets, as `POST /orgs/{org}/workspaces` gives them; then the runner, after the commit.
		await deps.crew.seed(made.row.id, scope.org.id);
		await seedWorkspaceMods(db, scope.org.id, made.row.id, scope.auth.user.id, deps.env.NEW_WORKSPACE_MODS);
		void finishProject(deps, made.row, made.repoIds, scope.auth.user.id, made.site).catch((err) => console.error(JSON.stringify({ tag: "project_create_finish_failed", workspaceId: made.row.id, error: err instanceof Error ? err.message : String(err) })));
		return c.json({ project: projectDto(made.row), ...made.result }, 200);
	});

	// The copy is made like New project makes one: the rows in one transaction, then its crew, mods and computer.
	v1.openapi(duplicate, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		await requireOrgEditor(c, scope.workspace.orgId);
		const body = c.req.valid("json");
		const runnerId = body.runnerId ?? scope.workspace.runnerId;
		if (!runnerId) throw new RequestError(400, "runner_required", "Pick a computer for the copy.");
		if (!deps.links.isOnline(runnerId)) {
			await deps.workspaces.usableRunner(scope.workspace.orgId, runnerId, scope.auth.user.id);
			throw new RequestError(409, "runner_offline", "That computer is offline. Pick one that is online.");
		}
		const made = await duplicateProject(deps, scope.workspace, scope.auth.user.id, { ...body, runnerId });
		await deps.crew.seed(made.row.id, scope.workspace.orgId);
		await seedWorkspaceMods(db, scope.workspace.orgId, made.row.id, scope.auth.user.id, deps.env.NEW_WORKSPACE_MODS);
		void finishProject(deps, made.row, made.repoIds, scope.auth.user.id).catch((err) => console.error(JSON.stringify({ tag: "project_duplicate_finish_failed", workspaceId: made.row.id, error: err instanceof Error ? err.message : String(err) })));
		return c.json({ project: projectDto(made.row), ...made.result, sourceId: scope.workspace.id, views: made.views }, 200);
	});

	v1.openapi(get, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project);
		return c.json(projectDto(scope.workspace), 200);
	});

	v1.openapi(update, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "own");
		const body = c.req.valid("json");
		if (body.key !== undefined && body.key !== scope.workspace.key) await renameKey(db, scope.workspace.id, body.key);
		if (body.name !== undefined || body.colour !== undefined) {
			await db
				.update(project)
				.set({ ...(body.name !== undefined ? { name: body.name } : {}), ...(body.colour !== undefined ? { colour: body.colour } : {}) })
				.where(eq(project.id, scope.workspace.id));
		}
		const [row] = await db.select().from(project).where(eq(project.id, scope.workspace.id));
		return c.json(projectDto(row!), 200);
	});

	v1.openapi(keyCheck, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "own");
		return c.json(await checkKey(db, scope.workspace.orgId, scope.workspace.id, c.req.valid("json").key), 200);
	});
}

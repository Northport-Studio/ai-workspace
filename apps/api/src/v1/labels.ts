/**
 * Item labels (wave 18): an org's own set, offered in every project, and each project's. Any member reads the org's
 * and those of the projects they can open; making or changing an org label needs an org editor, a project's needs
 * edit access to the project. A label of a project the caller cannot open, or of another org, is not found. Names are
 * unique per scope, case ignored. Items take a label set with `PATCH /v1/items/{id}` (`labelIds`).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import { Label, LabelCreate, LabelList, LabelPatch } from "@yard/shared/contract";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { label, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgEditor, requireOrgMember } from "../lib/scope.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["items"];
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });

const list = createRoute({
	method: "get",
	path: "/orgs/{org}/labels",
	tags,
	summary: "The org's labels and those of the projects the caller can open (only one project's with `project`)",
	request: { params: orgParam, query: z.object({ project: z.string().optional() }) },
	responses: { 200: jsonRes(LabelList), ...errorResponses },
});
const create = createRoute({ method: "post", path: "/orgs/{org}/labels", tags, summary: "Make a label for the org or one of its projects", request: { params: orgParam, body: jsonBody(LabelCreate) }, responses: { 200: jsonRes(Label), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/labels/{id}", tags, summary: "Rename or recolour a label", request: { params: idParam, body: jsonBody(LabelPatch) }, responses: { 200: jsonRes(Label), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/labels/{id}", tags, summary: "Delete a label (it comes off every item)", request: { params: idParam }, responses: { 200: jsonRes(z.object({ ok: z.literal(true) })), ...errorResponses } });

type LabelRow = typeof label.$inferSelect;
const dto = (r: LabelRow): Label => ({ id: r.id, projectId: r.projectId, name: r.name, color: Math.min(10, Math.max(1, r.color)) });

export function registerLabelRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** May the caller change labels of this scope? A project they cannot open is not found. */
	const requireScope = async (c: Context<AppEnv>, orgId: string, projectId: string | null) => {
		if (!projectId) return void (await requireOrgEditor(c, orgId));
		const auth = requireAuth(c);
		const access = await workspaceAccess(db, auth.user.id, projectId, auth.apiKey);
		if (!access || access.org.id !== orgId) throw notFound("workspace_not_found");
		if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
	};

	const checkName = async (orgId: string, projectId: string | null, name: string, except?: string) => {
		const [taken] = await db
			.select({ id: label.id })
			.from(label)
			.where(and(eq(label.orgId, orgId), projectId ? eq(label.projectId, projectId) : isNull(label.projectId), sql`lower(${label.name}) = ${name.toLowerCase()}`, except ? ne(label.id, except) : undefined));
		if (taken) throw new RequestError(409, "label_exists", `There is a label called ${name} already.`);
	};

	/** The label, if the caller may see it: an org label to any member, a project's to those who can open it. */
	const labelFor = async (c: Context<AppEnv>, id: string) => {
		const auth = requireAuth(c);
		const [row] = await db.select().from(label).where(eq(label.id, id));
		if (!row) throw notFound("label_not_found");
		if (row.projectId) {
			if (!(await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey))) throw notFound("label_not_found");
		} else {
			await requireOrgMember(c, row.orgId).catch(() => {
				throw notFound("label_not_found");
			});
		}
		return row;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const only = c.req.valid("query").project;
		const projects = await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), only ? eq(project.id, only) : undefined));
		const open = new Set<string>();
		for (const p of projects) if (await workspaceAccess(db, scope.auth.user.id, p.id, scope.auth.apiKey)) open.add(p.id);
		if (only && !open.has(only)) throw notFound("workspace_not_found");
		const rows = await db.select().from(label).where(eq(label.orgId, scope.org.id)).orderBy(asc(sql`lower(${label.name})`));
		return c.json({ labels: rows.filter((r) => !r.projectId || open.has(r.projectId)).map(dto) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const projectId = body.projectId ?? null;
		await requireScope(c, scope.org.id, projectId);
		await checkName(scope.org.id, projectId, body.name);
		const [row] = await db.insert(label).values({ orgId: scope.org.id, projectId, name: body.name, color: body.color ?? 1, createdBy: scope.auth.user.id }).returning();
		return c.json(dto(row!), 200);
	});

	v1.openapi(patch, async (c) => {
		const row = await labelFor(c, c.req.valid("param").id);
		await requireScope(c, row.orgId, row.projectId);
		const body = c.req.valid("json");
		if (body.name === undefined && body.color === undefined) return c.json(dto(row), 200);
		if (body.name !== undefined) await checkName(row.orgId, row.projectId, body.name, row.id);
		const [next] = await db
			.update(label)
			.set({ ...(body.name !== undefined ? { name: body.name } : {}), ...(body.color !== undefined ? { color: body.color } : {}) })
			.where(eq(label.id, row.id))
			.returning();
		return c.json(dto(next!), 200);
	});

	v1.openapi(remove, async (c) => {
		const row = await labelFor(c, c.req.valid("param").id);
		await requireScope(c, row.orgId, row.projectId);
		await db.delete(label).where(eq(label.id, row.id));
		return c.json({ ok: true as const }, 200);
	});
}

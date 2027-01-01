import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { CreateProjectTemplateBody, ProjectTemplate, ProjectTemplateList, SaveAsTemplateBody } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { projectTemplate } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { createTemplate, listTemplates, templateDto, templateFromProject } from "../lib/project-templates.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["projects"];
const OrgParam = z.object({ org: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/project-templates", tags, summary: "Templates a new project can start from: the built-ins, then the org's own", request: { params: OrgParam }, responses: { 200: jsonRes(ProjectTemplateList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/project-templates", tags, summary: "Make an org template", request: { params: OrgParam, body: jsonBody(CreateProjectTemplateBody) }, responses: { 200: jsonRes(ProjectTemplate), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/orgs/{org}/project-templates/{id}", tags, summary: "Delete an org template; projects made from it keep what they have", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 204: { description: "Deleted" }, ...errorResponses } });
const saveAs = createRoute({ method: "post", path: "/projects/{project}/save-as-template", tags, summary: "Save a project's parts and repositories as an org template", request: { params: z.object({ project: z.string() }), body: jsonBody(SaveAsTemplateBody) }, responses: { 200: jsonRes(ProjectTemplate), ...errorResponses } });

/** Project templates (plan O, O4): anyone in the org reads them; admins write. Built-ins cannot be deleted. */
export function registerProjectTemplateRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ templates: (await listTemplates(db, scope.org.id)).map(templateDto) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		return c.json(templateDto(await createTemplate(db, scope.org.id, scope.auth.user.id, c.req.valid("json"))), 200);
	});

	v1.openapi(remove, async (c) => {
		const { org, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		const gone = await db.delete(projectTemplate).where(and(eq(projectTemplate.id, id), eq(projectTemplate.orgId, scope.org.id))).returning({ id: projectTemplate.id });
		if (!gone.length) throw new RequestError(404, "template_not_found");
		return c.body(null, 204);
	});

	v1.openapi(saveAs, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "own");
		await requireOrgAdmin(c, scope.workspace.orgId);
		return c.json(templateDto(await templateFromProject(db, scope.workspace.id, scope.auth.user.id, c.req.valid("json"))), 200);
	});
}

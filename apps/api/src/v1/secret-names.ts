/**
 * DM38: the names of an org's secrets (`secret_name`), the views people and agents use (`STRIPE_KEY`) over stored
 * values. A rename changes only the name: the sealed row's own name is in its AAD and is never rewritten. A name made
 * here gets a value of its own, stored as `secret:<snm_id>`. `owners` names are seen by org admins only, `members`
 * names by every member. A request (an agent asks for a secret) is a name with no value yet, listed as `requested`
 * and shown to members; an admin enters its value (`PUT …/value`) and may then make it `owners`.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, newId, RequestError } from "@yard/shared";
import { CreateSecretNameBody, PutProjectSecretBody, RequestSecretNameBody, SecretNameList, SecretNameText, SecretNameValue, SecretNameView, UpdateSecretNameBody } from "@yard/shared/contract";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { agent, project, secretName } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { hasCustomerSecret, putCustomerSecret } from "../lib/vault.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["vault"];
const OrgParam = z.object({ org: z.string() });
const NameParam = OrgParam.extend({ id: z.string() });
type Row = typeof secretName.$inferSelect;

const list = createRoute({ method: "get", path: "/orgs/{org}/secret-names", tags, summary: "The org's named secrets and the ones agents asked for; members see only names shared with members", request: { params: OrgParam, query: z.object({ project: z.string().optional() }) }, responses: { 200: jsonRes(SecretNameList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/secret-names", tags, summary: "Name a new secret and store its value (org admins)", request: { params: OrgParam, body: jsonBody(CreateSecretNameBody) }, responses: { 200: jsonRes(SecretNameView), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/orgs/{org}/secret-names/{id}", tags, summary: "Rename a secret or change who sees it (org admins); its stored value is not touched", request: { params: NameParam, body: jsonBody(UpdateSecretNameBody) }, responses: { 200: jsonRes(SecretNameView), ...errorResponses } });
const putValue = createRoute({ method: "put", path: "/orgs/{org}/secret-names/{id}/value", tags, summary: "Enter the value of a secret named here, or one an agent asked for (org admins)", request: { params: NameParam, body: jsonBody(SecretNameValue) }, responses: { 200: jsonRes(SecretNameView), ...errorResponses } });
const request = createRoute({ method: "post", path: "/orgs/{org}/secret-names/requests", tags, summary: "Ask for a secret by name, for an agent; an org admin enters its value", request: { params: OrgParam, body: jsonBody(RequestSecretNameBody) }, responses: { 200: jsonRes(SecretNameView), ...errorResponses } });

const ProjectParam = z.object({ project: z.string() });
const ProjectSecretParam = ProjectParam.extend({ name: SecretNameText });
const projectList = createRoute({ method: "get", path: "/projects/{project}/secrets", tags, summary: "A project's secrets, by name only (never a value); `owners` ones only for whoever set them and org admins", request: { params: ProjectParam }, responses: { 200: jsonRes(SecretNameList), ...errorResponses } });
const projectPut = createRoute({ method: "put", path: "/projects/{project}/secrets/{name}", tags, summary: "Set a project secret: the body is the value sealed to the org vault, never plaintext (project editors)", request: { params: ProjectSecretParam, body: jsonBody(PutProjectSecretBody) }, responses: { 200: jsonRes(SecretNameView), ...errorResponses } });

/** Who sees a name: `members` ones every member does; `owners` ones whoever named it and org admins. */
export const canSeeSecretName = (row: Pick<Row, "visibility" | "createdBy">, userId: string, admin: boolean): boolean => admin || row.visibility === "members" || row.createdBy === userId;

const notFound = () => new RequestError(404, "not_found", "No such secret.");
const taken = () => new RequestError(409, "name_taken", "A secret of that name is already there.");
/** Only a name made here owns its value (`secret:<id>`); a name over an action secret or app env is changed there. */
const ownValue = (row: Row) => row.sealedScope === "org" && row.sealedOwner === row.orgId && row.sealedName === `secret:${row.id}`;
const isUnique = (err: unknown) => /secret_name_org_project_name|unique/i.test(String((err as { message?: string })?.message ?? err)) || (err as { code?: string })?.code === "23505" || (err as { cause?: { code?: string } })?.cause?.code === "23505";

async function view(deps: AppDeps, row: Row): Promise<SecretNameView> {
	const set = row.sealedScope !== "instance" && (await hasCustomerSecret(deps, row.sealedScope, row.sealedOwner, row.sealedName));
	return {
		id: row.id,
		name: row.name,
		projectId: row.projectId,
		visibility: row.visibility,
		state: set ? "set" : row.requestedAt ? "requested" : "missing",
		requestedByAgentId: row.requestedByAgentId,
		requestedAt: row.requestedAt?.toISOString() ?? null,
		useCount: row.useCount,
		lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
		createdAt: row.createdAt.toISOString(),
	};
}

export function registerSecretNameRoutes(v1: App, deps: AppDeps): void {
	const findProject = async (orgId: string, projectId: string | null) => {
		if (!projectId) return;
		const [p] = await deps.db.select({ id: project.id }).from(project).where(and(eq(project.id, projectId), eq(project.orgId, orgId)));
		if (!p) throw new RequestError(404, "not_found", "No such project.");
	};
	const findName = async (orgId: string, id: string) => {
		const [row] = await deps.db.select().from(secretName).where(and(eq(secretName.id, id), eq(secretName.orgId, orgId)));
		if (!row) throw notFound();
		return row;
	};
	const insert = async (values: typeof secretName.$inferInsert) => {
		try {
			const [row] = await deps.db.insert(secretName).values(values).returning();
			return row!;
		} catch (err) {
			if (isUnique(err)) throw taken();
			throw err;
		}
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const { project: projectId } = c.req.valid("query");
		if (projectId) await findProject(scope.org.id, projectId);
		const where = [eq(secretName.orgId, scope.org.id)];
		if (projectId) where.push(eq(secretName.projectId, projectId));
		if (!isOrgAdmin(scope.role)) where.push(or(eq(secretName.visibility, "members"), eq(secretName.createdBy, scope.auth.user.id))!);
		const rows = await deps.db.select().from(secretName).where(and(...where)).orderBy(asc(secretName.name), asc(secretName.id));
		return c.json({ names: await Promise.all(rows.map((r) => view(deps, r))) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		await findProject(scope.org.id, body.projectId);
		if (!body.sealed && body.value === undefined) throw new RequestError(400, "missing_value", "Enter the secret's value.");
		const id = newId("snm");
		const row = await insert({ id, orgId: scope.org.id, projectId: body.projectId, name: body.name, sealedScope: "org", sealedOwner: scope.org.id, sealedName: `secret:${id}`, visibility: body.visibility, createdBy: scope.auth.user.id });
		try {
			await putCustomerSecret(deps, "org", scope.org.id, row.sealedName, scope.org.id, { sealed: body.sealed ?? null, value: body.value ?? null });
		} catch (err) {
			await deps.db.delete(secretName).where(eq(secretName.id, row.id));
			throw err;
		}
		await audit(deps, c, { actorId: scope.auth.user.id, action: "secret_name.create", targetKind: "secret_name", targetId: row.id, payload: { orgId: scope.org.id, name: row.name } });
		return c.json(await view(deps, row), 200);
	});

	v1.openapi(update, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const row = await findName(scope.org.id, id);
		const body = c.req.valid("json");
		let next = row;
		if (body.name !== undefined || body.visibility !== undefined) {
			try {
				[next] = (await deps.db
					.update(secretName)
					.set({ ...(body.name !== undefined ? { name: body.name } : {}), ...(body.visibility !== undefined ? { visibility: body.visibility } : {}) })
					.where(eq(secretName.id, row.id))
					.returning()) as [Row];
			} catch (err) {
				if (isUnique(err)) throw taken();
				throw err;
			}
		}
		await audit(deps, c, { actorId: scope.auth.user.id, action: "secret_name.update", targetKind: "secret_name", targetId: row.id, payload: { orgId: scope.org.id, from: row.name, name: next.name, visibility: next.visibility } });
		return c.json(await view(deps, next), 200);
	});

	v1.openapi(putValue, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const row = await findName(scope.org.id, id);
		if (!ownValue(row)) throw new RequestError(409, "secret_elsewhere", "This secret's value is set where it is used (the action, app or monitor).");
		const body = c.req.valid("json");
		if (!(await putCustomerSecret(deps, "org", scope.org.id, row.sealedName, scope.org.id, { sealed: body.sealed ?? null, value: body.value ?? null }))) throw new RequestError(400, "missing_value", "Enter the secret's value.");
		await audit(deps, c, { actorId: scope.auth.user.id, action: "secret_name.set", targetKind: "secret_name", targetId: row.id, payload: { orgId: scope.org.id, name: row.name } });
		return c.json(await view(deps, row), 200);
	});

	v1.openapi(request, async (c) => {
		// Any member: a request holds no value, and its name is shown to members (they asked for it).
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		await findProject(scope.org.id, body.projectId);
		if (body.agentId) {
			const [a] = await deps.db.select({ id: agent.id }).from(agent).where(and(eq(agent.id, body.agentId), eq(agent.orgId, scope.org.id)));
			if (!a) throw new RequestError(404, "not_found", "No such agent.");
		}
		// Asked again for a name already there: that row, unchanged.
		const [had] = await deps.db
			.select()
			.from(secretName)
			.where(and(eq(secretName.orgId, scope.org.id), body.projectId ? eq(secretName.projectId, body.projectId) : isNull(secretName.projectId), eq(secretName.name, body.name)));
		if (had) {
			if (!canSeeSecretName(had, scope.auth.user.id, isOrgAdmin(scope.role))) throw taken();
			return c.json(await view(deps, had), 200);
		}
		const id = newId("snm");
		const row = await insert({ id, orgId: scope.org.id, projectId: body.projectId, name: body.name, sealedScope: "org", sealedOwner: scope.org.id, sealedName: `secret:${id}`, visibility: "members", requestedByAgentId: body.agentId, requestedAt: new Date() });
		await audit(deps, c, { actorId: scope.auth.user.id, action: "secret_name.request", targetKind: "secret_name", targetId: row.id, payload: { orgId: scope.org.id, name: row.name, agentId: body.agentId } });
		return c.json(await view(deps, row), 200);
	});

	v1.openapi(projectList, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const admin = isOrgAdmin(scope.orgRole);
		const rows = await deps.db.select().from(secretName).where(and(eq(secretName.orgId, scope.org.id), eq(secretName.projectId, scope.workspace.id))).orderBy(asc(secretName.name));
		const seen = rows.filter((r) => canSeeSecretName(r, scope.auth.user.id, admin));
		return c.json({ names: await Promise.all(seen.map((r) => view(deps, r))) }, 200);
	});

	v1.openapi(projectPut, async (c) => {
		const { project: projectId, name } = c.req.valid("param");
		const scope = await requireWorkspace(c, projectId, "edit");
		const admin = isOrgAdmin(scope.orgRole);
		const body = c.req.valid("json");
		const [had] = await deps.db.select().from(secretName).where(and(eq(secretName.orgId, scope.org.id), eq(secretName.projectId, scope.workspace.id), eq(secretName.name, name)));
		let row: Row;
		if (had) {
			// One the caller cannot see is not there for them; one they see but do not own is an admin's or its owner's to change.
			if (!canSeeSecretName(had, scope.auth.user.id, admin)) throw notFound();
			if (!admin && had.createdBy !== scope.auth.user.id) throw new RequestError(403, "forbidden", "Only whoever set this secret, or an org admin, can change it.");
			if (!ownValue(had)) throw new RequestError(409, "secret_elsewhere", "This secret's value is set where it is used (the action, app or monitor).");
			row = had;
			if (body.visibility && body.visibility !== had.visibility) [row] = (await deps.db.update(secretName).set({ visibility: body.visibility }).where(eq(secretName.id, had.id)).returning()) as [Row];
		} else {
			const id = newId("snm");
			row = await insert({ id, orgId: scope.org.id, projectId: scope.workspace.id, name, sealedScope: "org", sealedOwner: scope.org.id, sealedName: `secret:${id}`, visibility: body.visibility ?? "owners", createdBy: scope.auth.user.id });
		}
		try {
			// Sealed only: the body has no plaintext field, so the API never holds the value.
			await putCustomerSecret(deps, "org", scope.org.id, row.sealedName, scope.org.id, { sealed: body.sealed, value: null });
		} catch (err) {
			if (!had) await deps.db.delete(secretName).where(eq(secretName.id, row.id));
			throw err;
		}
		await audit(deps, c, { actorId: scope.auth.user.id, action: "secret_name.set", targetKind: "secret_name", targetId: row.id, payload: { orgId: scope.org.id, projectId: scope.workspace.id, name: row.name } });
		return c.json(await view(deps, row), 200);
	});
}

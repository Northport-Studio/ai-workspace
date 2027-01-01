/**
 * The login vault (plan D, DM39): an org admin's list of the sign-ins its automations use. Never with an API key
 * (on `keyRefusal`'s deny-list): a stored session is a credential. The session is sealed by the client and stored as
 * the org's `login:<lgn_id>`; nothing here returns it.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { newId, notFound, RequestError } from "@yard/shared";
import { CreateLoginBody, LoginSessionBody, LoginVaultEntry, LoginVaultList } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { loginVaultEntry, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { listLogins, loginDto, loginSealedName, markLoggedIn } from "../lib/logins.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { requireAuth } from "../middleware/auth.ts";
import { isUniqueViolation } from "../lib/project-key.ts";

const tags = ["logins"];
const Ok = z.object({ ok: z.literal(true) });
const OrgParam = z.object({ org: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/vault/logins", tags, summary: "The org's stored sign-ins (no session is returned)", request: { params: OrgParam, query: z.object({ project: z.string().max(64).optional() }) }, responses: { 200: jsonRes(LoginVaultList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/vault/logins", tags, summary: "Add a sign-in for automations, with its session sealed to the vault", request: { params: OrgParam, body: jsonBody(CreateLoginBody) }, responses: { 200: jsonRes(LoginVaultEntry), ...errorResponses } });
const session = createRoute({ method: "post", path: "/vault/logins/{id}/session", tags, summary: "Re-login: store a new sealed session for a sign-in", request: { params: z.object({ id: z.string() }), body: jsonBody(LoginSessionBody) }, responses: { 200: jsonRes(LoginVaultEntry), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/vault/logins/{id}", tags, summary: "Remove a sign-in and its stored session", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerLoginRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(list, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		return c.json({ logins: await listLogins(deps, scope.org.id, c.req.valid("query").project) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		let projectId: string | null = null;
		if (body.project) {
			const [p] = await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), eq(project.id, body.project)));
			if (!p) throw notFound("project_not_found");
			projectId = p.id;
		}
		const id = newId("lgn");
		const label = body.label || body.domain;
		const vault = body.sealed ? await deps.vaults.requireVault(scope.org.id) : null;
		try {
			await db.insert(loginVaultEntry).values({ id, orgId: scope.org.id, projectId, domain: body.domain, label, sealedName: loginSealedName(id), retainDays: body.retainDays, createdBy: scope.auth.user.id });
		} catch (err) {
			if (isUniqueViolation(err)) throw new RequestError(409, "login_label_taken", `There is already a sign-in named “${label}”${projectId ? " in this project" : ""}.`);
			throw err;
		}
		if (vault && body.sealed) {
			await deps.sealed.put("org", scope.org.id, loginSealedName(id), vault.id, body.sealed);
			await markLoggedIn(db, id, body.expiresAt ? new Date(body.expiresAt) : null);
		}
		const [row] = await db.select().from(loginVaultEntry).where(eq(loginVaultEntry.id, id));
		return c.json(loginDto(row!, [], !!body.sealed), 200);
	});

	/** The login `id` for an admin of its org; 404 for anyone outside it, 403 for its other members. */
	async function adminRow(c: Parameters<typeof requireOrgAdmin>[0], id: string) {
		requireAuth(c);
		const [row] = await db.select().from(loginVaultEntry).where(eq(loginVaultEntry.id, id));
		if (!row) throw notFound("login_not_found");
		// Authorize with the caller (an admin of the login's org; anyone else gets 404), act on the row.
		await requireOrgAdmin(c, row.orgId).catch((err: unknown) => {
			throw err instanceof RequestError && err.status === 403 ? err : notFound("login_not_found");
		});
		return row;
	}

	v1.openapi(session, async (c) => {
		const row = await adminRow(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		const vault = await deps.vaults.requireVault(row.orgId);
		await deps.sealed.put("org", row.orgId, row.sealedName, vault.id, body.sealed);
		await markLoggedIn(db, row.id, body.expiresAt ? new Date(body.expiresAt) : null);
		const entry = (await listLogins(deps, row.orgId)).find((l) => l.id === row.id);
		if (!entry) throw notFound("login_not_found");
		return c.json(entry, 200);
	});

	v1.openapi(remove, async (c) => {
		const row = await adminRow(c, c.req.valid("param").id);
		await deps.sealed.delete("org", row.orgId, row.sealedName);
		await db.delete(loginVaultEntry).where(and(eq(loginVaultEntry.id, row.id), eq(loginVaultEntry.orgId, row.orgId)));
		return c.json({ ok: true as const }, 200);
	});
}

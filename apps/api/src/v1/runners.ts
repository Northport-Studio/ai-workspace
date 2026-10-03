import { createRoute, z } from "@hono/zod-openapi";
import { randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CreatedRunner, CreateRunnerBody, Ok, RotatedRunnerToken, Runner } from "@yard/shared/contract";
import { and, eq, isNull, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { installCommands, runnerCompose } from "../lib/install-scripts.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["runners"];
const OrgParam = z.object({ org: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/runners", tags, summary: "Runners this organization can use", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ runners: z.array(Runner) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/runners", tags, summary: "Register a runner for this organization", request: { params: OrgParam, body: jsonBody(CreateRunnerBody) }, responses: { 200: jsonRes(CreatedRunner), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/orgs/{org}/runners/{id}", tags, summary: "Remove an organization's runner", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const rotate = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/rotate-token",
	tags,
	summary: "Give an organization's runner a new token; the old one stops working",
	request: { params: OrgParam.extend({ id: z.string() }) },
	responses: { 200: jsonRes(RotatedRunnerToken), ...errorResponses },
});
const rotateOfficial = createRoute({
	method: "post",
	path: "/admin/runners/{id}/rotate-token",
	tags,
	summary: "Give an official runner a new token (instance admins)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(RotatedRunnerToken), ...errorResponses },
});
const createOfficial = createRoute({
	method: "post",
	path: "/admin/runners",
	tags,
	summary: "Register an official runner (instance admins)",
	request: { body: jsonBody(CreateRunnerBody.extend({ tier: z.enum(["standard", "pro"]).default("standard") })) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});

type RunnerRow = typeof runner.$inferSelect;

export function registerRunnerRoutes(v1: App, deps: AppDeps): void {
	const { db, links, env } = deps;

	const toRunner = async (row: RunnerRow): Promise<z.infer<typeof Runner>> => ({
		id: row.id,
		name: row.name,
		kind: row.scope === "org" ? "org" : row.tier === "pro" ? "official-pro" : "official",
		online: links.isOnline(row.id),
		capabilities: links.capabilities(row.id) ?? row.capabilities ?? null,
		version: row.version,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		workspaceCount: await deps.runnerWorkspaceCount(row.id),
		createdAt: row.createdAt.toISOString(),
	});

	const newToken = () => `yrn_${randomToken(32)}`;

	/** What a person runs on the machine to (re)connect it with `token`. */
	const instructions = async (row: RunnerRow, token: string) => {
		const install = installCommands(env.PUBLIC_API_URL, token);
		return { runner: await toRunner(row), token, command: `yard runner up --api ${env.PUBLIC_API_URL} --token ${token}`, installCommand: install.sh, installCommandWindows: install.ps1, compose: { url: install.composeUrl, file: runnerCompose(env.PUBLIC_API_URL), env: install.composeEnv } };
	};

	async function register(values: { scope: "official" | "org"; orgId: string | null; name: string; tier: "standard" | "pro"; createdBy: string }) {
		const token = newToken();
		const [row] = await db
			.insert(runner)
			.values({ ...values, tokenHash: await sha256Hex(token) })
			.returning();
		return instructions(row!, token);
	}

	/**
	 * A new token, and the old one revoked. An online runner gets the new one over its link first and saves it, so it
	 * stays connected and comes back with it after a restart; only then is the old hash replaced. A runner that is
	 * offline, too old to know the method, or fails to save it is revoked all the same (the admin asked for the old
	 * token to stop working) and dropped; the answer then carries the command to reconnect it.
	 */
	async function rotateToken(row: RunnerRow) {
		const token = newToken();
		let delivered = false;
		let fromEnv = false;
		if (links.isOnline(row.id)) {
			try {
				fromEnv = (await links.call(row.id, "runner.rotateToken", { token }, { timeoutMs: 15_000 })).fromEnv;
				delivered = true;
			} catch {
				delivered = false;
			}
		}
		const [updated] = await db
			.update(runner)
			.set({ tokenHash: await sha256Hex(token) })
			.where(eq(runner.id, row.id))
			.returning();
		// The connection was opened with the old token: one that did not take the new one must not outlive it.
		if (!delivered) links.disconnect(row.id, "token rotated");
		return { ...(await instructions(updated!, token)), delivered, fromEnv };
	}

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select()
			.from(runner)
			.where(or(eq(runner.orgId, scope.org.id), eq(runner.scope, "official")))
			.orderBy(runner.scope, runner.createdAt);
		return c.json({ runners: await Promise.all(rows.map(toRunner)) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const { name } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.orgId, scope.org.id), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "A runner with this name already exists.");
		return c.json(await register({ scope: "org", orgId: scope.org.id, name, tier: "standard", createdBy: scope.auth.user.id }), 200);
	});

	v1.openapi(remove, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		// Scoped by org in the same statement: an official runner or another org's runner is simply not found.
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		if ((await deps.runnerWorkspaceCount(row.id)) > 0) throw new RequestError(409, "runner_in_use", "Move or archive this runner's workspaces first.");
		await db.delete(runner).where(eq(runner.id, row.id));
		links.disconnect(row.id, "runner removed");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rotate, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await rotateToken(row), 200);
	});

	v1.openapi(rotateOfficial, async (c) => {
		requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, c.req.valid("param").id), eq(runner.scope, "official")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await rotateToken(row), 200);
	});

	v1.openapi(createOfficial, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { name, tier } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(isNull(runner.orgId), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "An official runner with this name already exists.");
		return c.json(await register({ scope: "official", orgId: null, name, tier, createdBy: auth.user.id }), 200);
	});
}

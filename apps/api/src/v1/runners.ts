import { createRoute, z } from "@hono/zod-openapi";
import { randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CreatedRunner, CreateRunnerBody, Ok, RotatedRunnerToken, Runner, RunnerUpdateStarted, SetRunnerDirectBody } from "@yard/shared/contract";
import { and, eq, isNull, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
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
const updateOrg = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/update",
	tags,
	summary: "Have an online organization runner install the newest build and restart (org admins)",
	request: { params: OrgParam.extend({ id: z.string() }) },
	responses: { 200: jsonRes(RunnerUpdateStarted), ...errorResponses },
});
const updateAny = createRoute({
	method: "post",
	path: "/admin/runners/{id}/update",
	tags,
	summary: "Have any online runner install the newest build and restart (instance admins)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(RunnerUpdateStarted), ...errorResponses },
});
const DeviceParams = OrgParam.extend({ id: z.string() });
const deviceRoute = (action: "approve" | "reject" | "reset", official: boolean) =>
	createRoute({
		method: "post",
		path: official ? `/admin/runners/{id}/device/${action}` : `/orgs/{org}/runners/{id}/device/${action}`,
		tags,
		summary:
			action === "approve"
				? `Pin the runner to the machine it connected from instead (${official ? "instance admins" : "org admins"}); a waiting connection goes live`
				: action === "reject"
					? `Refuse the other machine (${official ? "instance admins" : "org admins"}); its connection is closed`
					: `Forget the runner's machine (${official ? "instance admins" : "org admins"}); the next connection is pinned on trust`,
		request: { params: official ? z.object({ id: z.string() }) : DeviceParams },
		responses: { 200: jsonRes(Runner), ...errorResponses },
	});
const setDirect = createRoute({ method: "put", path: "/orgs/{org}/runners/{id}/direct", tags, summary: "Give a pinned runner its own https address for terminals and downloads (org admins); checked at once", request: { params: DeviceParams, body: jsonBody(SetRunnerDirectBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const clearDirect = createRoute({ method: "delete", path: "/orgs/{org}/runners/{id}/direct", tags, summary: "Stop using the runner's own address (org admins)", request: { params: DeviceParams }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const verifyDirect = createRoute({ method: "post", path: "/orgs/{org}/runners/{id}/direct/verify", tags, summary: "Check now that the runner's address answers as this runner (org admins)", request: { params: DeviceParams }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const createOfficial = createRoute({
	method: "post",
	path: "/admin/runners",
	tags,
	summary: "Register an official runner (instance admins)",
	request: { body: jsonBody(CreateRunnerBody.extend({ tier: z.enum(["standard", "pro"]).default("standard") })) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});

type RunnerRow = typeof runner.$inferSelect;

/**
 * A runner's own address: an https origin (plain http only for localhost, for development), never the web app's or
 * the API's own.
 */
function directOrigin(raw: string, env: AppDeps["env"]): string {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new RequestError(400, "invalid_request", "Not a URL. Use https://runner-1.example.com");
	}
	const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
	if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new RequestError(400, "invalid_request", "A runner's address must be https (browsers refuse plain http from the app).");
	if (url.pathname !== "/" || url.search || url.hash || url.username) throw new RequestError(400, "invalid_request", "Only the origin: https://runner-1.example.com, without a path.");
	if ([env.PUBLIC_API_URL, env.PUBLIC_WEB_URL, ...env.WEB_ORIGINS].some((o) => o.replace(/\/$/, "") === url.origin)) throw new RequestError(400, "invalid_request", "That is the app's own address.");
	return url.origin;
}

export function registerRunnerRoutes(v1: App, deps: AppDeps): void {
	const { db, links, env } = deps;

	const deviceOf = async (row: RunnerRow): Promise<z.infer<typeof Runner>["device"]> => {
		const change = await deps.devices.pendingChange(row.id);
		return {
			state: change ? "pending" : row.devicePublicKey ? "pinned" : "unpinned",
			hostname: row.deviceHostname,
			os: row.deviceOs,
			pinnedAt: row.devicePinnedAt?.toISOString() ?? null,
			change: change
				? { id: change.id, hostname: change.hostname, os: change.os, arch: change.arch, ip: change.ip, firstSeenAt: change.firstSeenAt.toISOString(), lastSeenAt: change.lastSeenAt.toISOString(), waiting: deps.devices.isHeld(row.id) }
				: null,
		};
	};

	const toRunner = async (row: RunnerRow, withDevice = true): Promise<z.infer<typeof Runner>> => ({
		id: row.id,
		name: row.name,
		kind: row.scope === "org" ? "org" : row.tier === "pro" ? "official-pro" : "official",
		online: links.isOnline(row.id),
		capabilities: links.capabilities(row.id) ?? row.capabilities ?? null,
		version: row.version,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		workspaceCount: await deps.runnerWorkspaceCount(row.id),
		createdAt: row.createdAt.toISOString(),
		device: withDevice ? await deviceOf(row) : null,
		direct: withDevice && row.directUrl ? { url: row.directUrl, status: row.directStatus ?? "unverified", checkedAt: row.directCheckedAt?.toISOString() ?? null, error: row.directError } : null,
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

	/** Asks an online runner to install the newest build and restart. Runners built before this call existed do not know it. */
	async function updateRunner(row: RunnerRow) {
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This runner is offline. It can be updated once it reconnects.");
		try {
			// The download happens before the answer.
			return await links.call(row.id, "runner.update", {}, { timeoutMs: 10 * 60_000 });
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "unknown_method") throw new RequestError(409, "runner_update_unsupported", `This runner (${row.version ?? "an older build"}) predates updates from the app. Run yard update on its machine once; after that it can be updated from here.`);
			if (code && ["runner_busy", "up_to_date", "update_unavailable", "update_in_progress"].includes(code)) throw new RequestError(409, code, (err as Error).message);
			throw err;
		}
	}

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select()
			.from(runner)
			.where(or(eq(runner.orgId, scope.org.id), eq(runner.scope, "official")))
			.orderBy(runner.scope, runner.createdAt);
		return c.json({ runners: await Promise.all(rows.map((row) => toRunner(row, row.scope === "org"))) }, 200);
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

	deps.runnerDto = (row) => toRunner(row);

	/** Approve, reject or reset; the runner is found by the caller's scope first. */
	const decideDevice = async (row: RunnerRow, action: "approve" | "reject" | "reset", by: string) => {
		if (action === "reset") await deps.devices.reset(row, by);
		else {
			const change = await deps.devices.pendingChange(row.id);
			if (!change) throw new RequestError(409, "no_device_change", "This runner has no machine waiting for a decision.");
			if (action === "approve") await deps.devices.approve(row, change, by);
			else await deps.devices.reject(row, change, by);
		}
		const [fresh] = await db.select().from(runner).where(eq(runner.id, row.id));
		return toRunner(fresh!);
	};
	for (const action of ["approve", "reject", "reset"] as const) {
		v1.openapi(deviceRoute(action, false), async (c) => {
			const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
			const scope = await requireOrgAdmin(c, orgRef);
			const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
			if (!row) throw new RequestError(404, "runner_not_found");
			return c.json(await decideDevice(row, action, scope.auth.user.id), 200);
		});
		v1.openapi(deviceRoute(action, true), async (c) => {
			const auth = requireInstanceAdmin(c);
			const [row] = await db.select().from(runner).where(and(eq(runner.id, (c.req.valid("param") as { id: string }).id), eq(runner.scope, "official")));
			if (!row) throw new RequestError(404, "runner_not_found");
			return c.json(await decideDevice(row, action, auth.user.id), 200);
		});
	}

	/** An org runner of the caller's org, for an admin. */
	const orgRunner = async (c: Parameters<typeof requireOrgAdmin>[0], orgRef: string, id: string) => {
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return row;
	};
	const fresh = async (id: string) => toRunner((await db.select().from(runner).where(eq(runner.id, id)))[0]!);

	v1.openapi(setDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		if (!row.devicePublicKey) throw new RequestError(409, "runner_not_pinned", "Only a runner pinned to its machine can have its own address. Update the runner (0.7.0 or later) and let it connect.");
		const url = directOrigin(c.req.valid("json").url, env);
		await db.update(runner).set({ directUrl: url, directStatus: "unverified", directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
		await deps.direct.verify({ ...row, directUrl: url });
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(clearDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await db.update(runner).set({ directUrl: null, directStatus: null, directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(verifyDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		if (!row.directUrl) throw new RequestError(409, "no_direct_url", "This runner has no address of its own.");
		await deps.direct.verify(row);
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(updateOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		return c.json(await updateRunner(await orgRunner(c, orgRef, id)), 200);
	});

	v1.openapi(updateAny, async (c) => {
		const auth = requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(eq(runner.id, c.req.valid("param").id));
		if (!row) throw new RequestError(404, "runner_not_found");
		const result = await updateRunner(row);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.updated", targetKind: "runner", targetId: row.id, payload: { from: result.from, to: result.to } });
		return c.json(result, 200);
	});

	v1.openapi(createOfficial, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { name, tier } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(isNull(runner.orgId), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "An official runner with this name already exists.");
		return c.json(await register({ scope: "official", orgId: null, name, tier, createdBy: auth.user.id }), 200);
	});
}

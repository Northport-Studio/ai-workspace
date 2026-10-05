import { createRoute, z } from "@hono/zod-openapi";
import { compareVersions, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CreatedRunner, CreateRunnerBody, Ok, RotatedRunnerToken, Runner, RunnerUpdateStarted, SetRunnerDirectBody, UpdatePersonalRunnerBody, UpdateRunnerBody } from "@yard/shared/contract";
import { and, eq, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { runner, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { installCommands, runnerCompose } from "../lib/install-scripts.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireAuth, requireInstanceAdmin } from "../middleware/auth.ts";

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
const patchOrg = createRoute({ method: "patch", path: "/orgs/{org}/runners/{id}", tags, summary: "Change how many agent turns an organization's runner runs at once (org admins)", request: { params: OrgParam.extend({ id: z.string() }), body: jsonBody(UpdateRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const patchAny = createRoute({ method: "patch", path: "/admin/runners/{id}", tags, summary: "Change how many agent turns any runner runs at once (instance admins)", request: { params: z.object({ id: z.string() }), body: jsonBody(UpdateRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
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

const MeParam = z.object({ id: z.string() });
const meList = createRoute({ method: "get", path: "/me/runners", tags, summary: "The caller's personal runners", responses: { 200: jsonRes(z.object({ runners: z.array(Runner) })), ...errorResponses } });
const meCreate = createRoute({ method: "post", path: "/me/runners", tags, summary: "Register a personal runner: only the caller can put workspaces on it", request: { body: jsonBody(CreateRunnerBody) }, responses: { 200: jsonRes(CreatedRunner), ...errorResponses } });
const meUpdate = createRoute({ method: "patch", path: "/me/runners/{id}", tags, summary: "Change a personal runner: whether others may edit the workspaces on it (they can always view them), and how many agent turns it runs at once", request: { params: MeParam, body: jsonBody(UpdatePersonalRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const meRemove = createRoute({ method: "delete", path: "/me/runners/{id}", tags, summary: "Remove a personal runner", request: { params: MeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const meRotate = createRoute({ method: "post", path: "/me/runners/{id}/rotate-token", tags, summary: "Give a personal runner a new token; the old one stops working", request: { params: MeParam }, responses: { 200: jsonRes(RotatedRunnerToken), ...errorResponses } });
const meDevice = (action: "approve" | "reject" | "reset") =>
	createRoute({
		method: "post",
		path: `/me/runners/{id}/device/${action}`,
		tags,
		summary: action === "approve" ? "Pin the personal runner to the machine it connected from instead" : action === "reject" ? "Refuse the other machine; its connection is closed" : "Forget the runner's machine; the next connection is pinned on trust",
		request: { params: MeParam },
		responses: { 200: jsonRes(Runner), ...errorResponses },
	});
const meSetDirect = createRoute({ method: "put", path: "/me/runners/{id}/direct", tags, summary: "Give a pinned personal runner its own https address; checked at once", request: { params: MeParam, body: jsonBody(SetRunnerDirectBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const meClearDirect = createRoute({ method: "delete", path: "/me/runners/{id}/direct", tags, summary: "Stop using the personal runner's own address", request: { params: MeParam }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const meVerifyDirect = createRoute({ method: "post", path: "/me/runners/{id}/direct/verify", tags, summary: "Check now that the personal runner's address answers as this runner", request: { params: MeParam }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const createOfficial = createRoute({
	method: "post",
	path: "/admin/runners",
	tags,
	summary: "Register an official runner (instance admins)",
	request: { body: jsonBody(CreateRunnerBody.extend({ tier: z.enum(["standard", "pro"]).default("standard") })) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});

type RunnerRow = typeof runner.$inferSelect;

/** The first runner that takes its turn limit from the API (`runner.setConcurrency`, and a waiting turn started on request). */
export const MIN_CONCURRENCY_VERSION = "0.9.0";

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

	/** `viewerId` marks which personal runners are the caller's; `withDevice` is false for runners the caller does not manage. */
	const toRunner = async (row: RunnerRow, withDevice = true, viewerId: string | null = null): Promise<z.infer<typeof Runner>> => ({
		id: row.id,
		name: row.name,
		kind: row.scope === "personal" ? "personal" : row.scope === "org" ? "org" : row.tier === "pro" ? "official-pro" : "official",
		online: links.isOnline(row.id),
		capabilities: links.capabilities(row.id) ?? row.capabilities ?? null,
		version: row.version,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		workspaceCount: await deps.runnerWorkspaceCount(row.id),
		createdAt: row.createdAt.toISOString(),
		device: withDevice ? await deviceOf(row) : null,
		direct: withDevice && row.directUrl ? { url: row.directUrl, status: row.directStatus ?? "unverified", checkedAt: row.directCheckedAt?.toISOString() ?? null, error: row.directError } : null,
		owner: row.scope === "personal" && row.ownerId ? { id: row.ownerId, name: (await db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId)))[0]?.name ?? "" } : null,
		mine: row.scope === "personal" && !!viewerId && row.ownerId === viewerId,
		othersCanEdit: row.scope === "personal" && row.othersCanEdit,
		agentConcurrency: row.agentConcurrency,
		private: row.privateContent,
	});

	const newToken = () => `yrn_${randomToken(32)}`;

	/** What a person runs on the machine to (re)connect it with `token`. */
	const instructions = async (row: RunnerRow, token: string, viewerId: string | null = null) => {
		const install = installCommands(env.PUBLIC_API_URL, token);
		return { runner: await toRunner(row, true, viewerId), token, command: `yard runner up --api ${env.PUBLIC_API_URL} --token ${token}`, installCommand: install.sh, installCommandWindows: install.ps1, compose: { url: install.composeUrl, file: runnerCompose(env.PUBLIC_API_URL), env: install.composeEnv } };
	};

	async function register(values: { scope: "official" | "org" | "personal"; orgId: string | null; ownerId?: string; name: string; tier: "standard" | "pro"; createdBy: string }) {
		const token = newToken();
		const [row] = await db
			.insert(runner)
			.values({ ...values, tokenHash: await sha256Hex(token) })
			.returning();
		return instructions(row!, token, values.ownerId ?? null);
	}

	/**
	 * A new token, and the old one revoked. An online runner gets the new one over its link first and saves it, so it
	 * stays connected and comes back with it after a restart; only then is the old hash replaced. A runner that is
	 * offline, too old to know the method, or fails to save it is revoked all the same (the admin asked for the old
	 * token to stop working) and dropped; the answer then carries the command to reconnect it.
	 */
	async function rotateToken(row: RunnerRow, viewerId: string | null = null) {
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
		return { ...(await instructions(updated!, token, viewerId)), delivered, fromEnv };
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

	/**
	 * Saves how many agent turns the runner runs at once and tells an online runner, so turns that were waiting start
	 * right away. The setting also travels with every turn, which covers a runner that was offline or restarted.
	 */
	async function setConcurrency(row: RunnerRow, agentConcurrency: number | null) {
		if (row.version && compareVersions(row.version, MIN_CONCURRENCY_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This runner (${row.version}) is too old to take this setting. Update it to ${MIN_CONCURRENCY_VERSION} or later first.`);
		await db.update(runner).set({ agentConcurrency }).where(eq(runner.id, row.id));
		if (links.isOnline(row.id)) await links.call(row.id, "runner.setConcurrency", { agentConcurrency }, { timeoutMs: 15_000 }).catch((err) => console.error(JSON.stringify({ tag: "runner_concurrency_failed", runnerId: row.id, error: String(err) })));
	}

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db
			.select()
			.from(runner)
			.where(or(eq(runner.orgId, scope.org.id), eq(runner.scope, "official"), and(eq(runner.scope, "personal"), eq(runner.ownerId, scope.auth.user.id))))
			.orderBy(runner.scope, runner.createdAt);
		return c.json({ runners: await Promise.all(rows.map((row) => toRunner(row, row.scope !== "official", scope.auth.user.id))) }, 200);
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
	const decideDevice = async (row: RunnerRow, action: "approve" | "reject" | "reset", by: string, viewerId: string | null = null) => {
		if (action === "reset") await deps.devices.reset(row, by);
		else {
			const change = await deps.devices.pendingChange(row.id);
			if (!change) throw new RequestError(409, "no_device_change", "This runner has no machine waiting for a decision.");
			if (action === "approve") await deps.devices.approve(row, change, by);
			else await deps.devices.reject(row, change, by);
		}
		const [fresh] = await db.select().from(runner).where(eq(runner.id, row.id));
		return toRunner(fresh!, true, viewerId);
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
	const fresh = async (id: string, viewerId: string | null = null) => toRunner((await db.select().from(runner).where(eq(runner.id, id)))[0]!, true, viewerId);

	// The direct-address and removal steps are the same for an organization's runner and a personal one; only who may reach the row differs.
	const applyDirect = async (row: RunnerRow, rawUrl: string) => {
		if (!row.devicePublicKey) throw new RequestError(409, "runner_not_pinned", "Only a runner pinned to its machine can have its own address. Update the runner (0.7.0 or later) and let it connect.");
		const url = directOrigin(rawUrl, env);
		await db.update(runner).set({ directUrl: url, directStatus: "unverified", directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
		await deps.direct.verify({ ...row, directUrl: url });
	};
	const dropDirect = async (row: RunnerRow) => {
		await db.update(runner).set({ directUrl: null, directStatus: null, directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
	};
	const checkDirect = async (row: RunnerRow) => {
		if (!row.directUrl) throw new RequestError(409, "no_direct_url", "This runner has no address of its own.");
		await deps.direct.verify(row);
	};
	const removeRow = async (row: RunnerRow) => {
		if ((await deps.runnerWorkspaceCount(row.id)) > 0) throw new RequestError(409, "runner_in_use", "Move or archive this runner's workspaces first.");
		await db.delete(runner).where(eq(runner.id, row.id));
		links.disconnect(row.id, "runner removed");
	};

	v1.openapi(setDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await applyDirect(row, c.req.valid("json").url);
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(clearDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await dropDirect(row);
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(verifyDirect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await checkDirect(row);
		return c.json(await fresh(row.id), 200);
	});

	// ---- personal runners: the caller's own, in every organization they are in ----

	/** A personal runner of the caller's. Anyone else's reads as not found. */
	const myRunner = async (c: Parameters<typeof requireAuth>[0], id: string) => {
		const auth = requireAuth(c);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.scope, "personal"), eq(runner.ownerId, auth.user.id)));
		if (!row) throw new RequestError(404, "runner_not_found");
		return { row, me: auth.user.id };
	};

	v1.openapi(meList, async (c) => {
		const auth = requireAuth(c);
		const rows = await db.select().from(runner).where(and(eq(runner.scope, "personal"), eq(runner.ownerId, auth.user.id))).orderBy(runner.createdAt);
		return c.json({ runners: await Promise.all(rows.map((row) => toRunner(row, true, auth.user.id))) }, 200);
	});

	v1.openapi(meCreate, async (c) => {
		const auth = requireAuth(c);
		const { name } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "personal"), eq(runner.ownerId, auth.user.id), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "You already have a runner with this name.");
		return c.json(await register({ scope: "personal", orgId: null, ownerId: auth.user.id, name, tier: "standard", createdBy: auth.user.id }), 200);
	});

	v1.openapi(meUpdate, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		const { othersCanEdit, agentConcurrency } = c.req.valid("json");
		if (agentConcurrency !== undefined) await setConcurrency(row, agentConcurrency);
		if (othersCanEdit !== undefined) await db.update(runner).set({ othersCanEdit }).where(eq(runner.id, row.id));
		// Open editors follow: everyone's role on what this runner hosts just changed.
		if (othersCanEdit !== undefined && othersCanEdit !== row.othersCanEdit) {
			for (const ws of await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.runnerId, row.id))) deps.broker.publish(`ws:${ws.id}`, "workspace.status", { workspaceId: ws.id, access: true });
		}
		return c.json(await fresh(row.id, me), 200);
	});

	v1.openapi(meRemove, async (c) => {
		const { row } = await myRunner(c, c.req.valid("param").id);
		await removeRow(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(meRotate, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await rotateToken(row, me), 200);
	});

	for (const action of ["approve", "reject", "reset"] as const) {
		v1.openapi(meDevice(action), async (c) => {
			const { row, me } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
			return c.json(await decideDevice(row, action, me, me), 200);
		});
	}

	v1.openapi(meSetDirect, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		await applyDirect(row, c.req.valid("json").url);
		return c.json(await fresh(row.id, me), 200);
	});

	v1.openapi(meClearDirect, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		await dropDirect(row);
		return c.json(await fresh(row.id, me), 200);
	});

	v1.openapi(meVerifyDirect, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		await checkDirect(row);
		return c.json(await fresh(row.id, me), 200);
	});

	v1.openapi(patchOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await setConcurrency(row, c.req.valid("json").agentConcurrency);
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(patchAny, async (c) => {
		const auth = requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(eq(runner.id, c.req.valid("param").id));
		if (!row) throw new RequestError(404, "runner_not_found");
		const { agentConcurrency } = c.req.valid("json");
		await setConcurrency(row, agentConcurrency);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.concurrency", targetKind: "runner", targetId: row.id, payload: { agentConcurrency } });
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
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "official"), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "An official runner with this name already exists.");
		return c.json(await register({ scope: "official", orgId: null, name, tier, createdBy: auth.user.id }), 200);
	});
}

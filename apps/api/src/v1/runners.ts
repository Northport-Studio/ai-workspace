import { accessChanged } from "../lib/access-changed.ts";
import { isOrgAdmin, RequestError } from "@yard/shared";
import { RestartRunnerBody, UpdateRunnerNowBody } from "@yard/shared/contract";
import { and, eq, or } from "drizzle-orm";
import type { Context } from "hono";
import type { App } from "../app.ts";
import { runner, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { forgetSetupToken } from "../lib/runner-setup.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth, requireInstanceAdmin } from "../middleware/auth.ts";
import { registerRunnerHostingRoutes } from "./runners/hosting.ts";
import { type RunnerRow, runnerService, watchRunnerReports } from "./runners/service.ts";
import {
	busyOrg,
	cancelUpdateAny,
	cancelUpdateOrg,
	clearDirect,
	create,
	createOfficial,
	deviceRoute,
	list,
	meBusy,
	meCancelUpdate,
	meClearDirect,
	meCreate,
	meDevice,
	meList,
	meRemove,
	meRestart,
	meRotate,
	meSetDirect,
	meSetup,
	meUpdate,
	meUpdateNow,
	meVerifyDirect,
	patchAny,
	patchOrg,
	queueAny,
	queueMe,
	queueOrg,
	queueWorkspace,
	remove,
	restartOrg,
	retryAny,
	retryMe,
	retryOrg,
	retryWorkspace,
	rotate,
	rotateOfficial,
	setDirect,
	setupOfficial,
	setupOrg,
	updateAny,
	updateOrg,
	verifyDirect,
} from "./runners/routes.ts";

/** Route definitions are in `runners/routes.ts`, what they do with a runner row in `runners/service.ts`, a runner's hosting routes in `runners/hosting.ts`. */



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
	if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new RequestError(400, "invalid_request", "A computer's address must be https (browsers refuse plain http from the app).");
	if (url.pathname !== "/" || url.search || url.hash || url.username) throw new RequestError(400, "invalid_request", "Only the origin: https://runner-1.example.com, without a path.");
	if ([env.PUBLIC_API_URL, env.PUBLIC_WEB_URL, ...env.WEB_ORIGINS].some((o) => o.replace(/\/$/, "") === url.origin)) throw new RequestError(400, "invalid_request", "That is the app's own address.");
	return url.origin;
}

export function registerRunnerRoutes(v1: App, deps: AppDeps): void {
	const { db, links, env } = deps;
	const { toRunner, register, setupAgain, rotateToken, busyWork, updateRunner, restartRunner, cancelUpdate, applySettings, queueOf, retryFailed } = runnerService(deps);
	watchRunnerReports(deps);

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
		if (clash) throw new RequestError(409, "name_taken", "A computer with this name already exists.");
		return c.json(await register({ scope: "org", orgId: scope.org.id, name, tier: "standard", createdBy: scope.auth.user.id }), 200);
	});

	v1.openapi(remove, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		// Scoped by org in the same statement: an official runner or another org's runner is simply not found.
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		if ((await deps.runnerWorkspaceCount(row.id)) > 0) throw new RequestError(409, "runner_in_use", "Move or archive this computer's workspaces first.");
		await db.delete(runner).where(eq(runner.id, row.id));
		await forgetSetupToken(deps, row.id);
		links.disconnect(row.id, "runner removed");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(rotate, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await rotateToken(row, scope.auth.user.id), 200);
	});

	v1.openapi(setupOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await setupAgain(row), 200);
	});

	v1.openapi(setupOfficial, async (c) => {
		requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, c.req.valid("param").id), eq(runner.scope, "official")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await setupAgain(row), 200);
	});

	v1.openapi(rotateOfficial, async (c) => {
		const auth = requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, c.req.valid("param").id), eq(runner.scope, "official")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await rotateToken(row, auth.user.id), 200);
	});

	deps.runnerDto = (row) => toRunner(row);

	/** Approve, reject or reset; the runner is found by the caller's scope first. */
	const decideDevice = async (row: RunnerRow, action: "approve" | "reject" | "reset", by: string, viewerId: string | null = null) => {
		if (action === "reset") await deps.devices.reset(row, by);
		else {
			const change = await deps.devices.pendingChange(row.id);
			if (!change) throw new RequestError(409, "no_device_change", "This computer has no machine waiting for a decision.");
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
		if (!row.devicePublicKey) throw new RequestError(409, "runner_not_pinned", "Only a computer pinned to its machine can have its own address. Update the computer (0.7.0 or later) and let it connect.");
		const url = directOrigin(rawUrl, env);
		await db.update(runner).set({ directUrl: url, directStatus: "unverified", directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
		await deps.direct.verify({ ...row, directUrl: url });
	};
	const dropDirect = async (row: RunnerRow) => {
		await db.update(runner).set({ directUrl: null, directStatus: null, directCheckedAt: null, directError: null }).where(eq(runner.id, row.id));
	};
	const checkDirect = async (row: RunnerRow) => {
		if (!row.directUrl) throw new RequestError(409, "no_direct_url", "This computer has no address of its own.");
		await deps.direct.verify(row);
	};
	const removeRow = async (row: RunnerRow) => {
		if ((await deps.runnerWorkspaceCount(row.id)) > 0) throw new RequestError(409, "runner_in_use", "Move or archive this computer's workspaces first.");
		await db.delete(runner).where(eq(runner.id, row.id));
		await forgetSetupToken(deps, row.id);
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
		if (clash) throw new RequestError(409, "name_taken", "You already have a computer with this name.");
		return c.json(await register({ scope: "personal", orgId: null, ownerId: auth.user.id, name, tier: "standard", createdBy: auth.user.id }), 200);
	});

	v1.openapi(meUpdate, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		const { othersCanEdit, agentConcurrency, load } = c.req.valid("json");
		await applySettings(row, { agentConcurrency, load });
		if (othersCanEdit !== undefined) await db.update(runner).set({ othersCanEdit }).where(eq(runner.id, row.id));
		// Open editors follow: everyone's role on what this runner hosts just changed.
		if (othersCanEdit !== undefined && othersCanEdit !== row.othersCanEdit) {
			for (const ws of await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.runnerId, row.id))) {
				deps.broker.publish(`ws:${ws.id}`, "workspace.status", { workspaceId: ws.id, access: true });
				// Shells of people who may no longer edit there end (`ws/terminal.ts`).
				accessChanged(deps.broker, { workspaceId: ws.id });
			}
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
		return c.json(await rotateToken(row, me, me), 200);
	});

	v1.openapi(meSetup, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await setupAgain(row, me), 200);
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
		await applySettings(row, c.req.valid("json"));
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(patchAny, async (c) => {
		const auth = requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(eq(runner.id, c.req.valid("param").id));
		if (!row) throw new RequestError(404, "runner_not_found");
		const { agentConcurrency, load } = c.req.valid("json");
		await applySettings(row, { agentConcurrency, load });
		if (agentConcurrency !== undefined) await audit(deps, c, { actorId: auth.user.id, action: "runner.concurrency", targetKind: "runner", targetId: row.id, payload: { agentConcurrency } });
		if (load && Object.keys(load).length) await audit(deps, c, { actorId: auth.user.id, action: "runner.load", targetKind: "runner", targetId: row.id, payload: load });
		return c.json(await fresh(row.id), 200);
	});

	const anyRunner = async (id: string) => {
		const [row] = await db.select().from(runner).where(eq(runner.id, id));
		if (!row) throw new RequestError(404, "runner_not_found");
		return row;
	};
	const userRow = async (id: string) => (await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, id)))[0]!;

	v1.openapi(queueOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		// Any member: an admin sees every turn, anyone else the counts and only their own turns.
		const scope = await requireOrgMember(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return c.json(await queueOf(row, isOrgAdmin(scope.role) ? {} : { onlyOwner: scope.auth.user.id }), 200);
	});
	v1.openapi(queueAny, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await queueOf(await anyRunner(c.req.valid("param").id)), 200);
	});
	v1.openapi(queueMe, async (c) => {
		const { row } = await myRunner(c, c.req.valid("param").id);
		return c.json(await queueOf(row), 200);
	});
	v1.openapi(queueWorkspace, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		if (!scope.workspace.runnerId) return c.json({ host: null, hostedApps: 0, counts: { running: 0, queued: 0, held: 0, failed: 0 }, entries: [] }, 200);
		return c.json(await queueOf(await anyRunner(scope.workspace.runnerId), { workspaceId: scope.workspace.id }), 200);
	});
	v1.openapi(retryOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		return c.json(await retryFailed(row, await userRow(requireAuth(c).user.id), c.req.valid("json").workspaceId), 200);
	});
	v1.openapi(retryAny, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await anyRunner(c.req.valid("param").id);
		const result = await retryFailed(row, await userRow(auth.user.id), c.req.valid("json").workspaceId);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.retry_failed", targetKind: "runner", targetId: row.id, payload: result });
		return c.json(result, 200);
	});
	v1.openapi(retryMe, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await retryFailed(row, await userRow(me), c.req.valid("json").workspaceId), 200);
	});
	v1.openapi(retryWorkspace, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		if (!scope.workspace.runnerId) return c.json({ chats: 0, projects: 0 }, 200);
		return c.json(await retryFailed(await anyRunner(scope.workspace.runnerId), await userRow(scope.auth.user.id), scope.workspace.id), 200);
	});

	/** The optional body of an update: `force`, `whenIdle`. */
	const updateBodyOf = async (c: Context): Promise<{ force: boolean; whenIdle: boolean }> => {
		const raw = await c.req.json().catch(() => ({}));
		const parsed = UpdateRunnerNowBody.safeParse(raw ?? {});
		return parsed.success ? parsed.data : { force: false, whenIdle: false };
	};

	v1.openapi(updateOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		return c.json(await updateRunner(row, requireAuth(c).user.id, await updateBodyOf(c)), 200);
	});

	const restartBodyOf = async (c: Context): Promise<boolean> => {
		const parsed = RestartRunnerBody.safeParse((await c.req.json().catch(() => ({}))) ?? {});
		return parsed.success ? parsed.data.force : false;
	};

	v1.openapi(restartOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		return c.json(await restartRunner(row, requireAuth(c).user.id, await restartBodyOf(c)), 200);
	});

	v1.openapi(meRestart, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await restartRunner(row, me, await restartBodyOf(c)), 200);
	});

	v1.openapi(busyOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		return c.json(await busyWork(row, requireAuth(c).user.id), 200);
	});

	v1.openapi(cancelUpdateOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const row = await orgRunner(c, orgRef, id);
		await cancelUpdate(row);
		return c.json(await fresh(row.id), 200);
	});

	v1.openapi(meUpdateNow, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await updateRunner(row, me, await updateBodyOf(c)), 200);
	});

	v1.openapi(meBusy, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		return c.json(await busyWork(row, me), 200);
	});

	v1.openapi(meCancelUpdate, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		await cancelUpdate(row);
		return c.json(await fresh(row.id, me), 200);
	});

	v1.openapi(updateAny, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await anyRunner(c.req.valid("param").id);
		const body = await updateBodyOf(c);
		const result = await updateRunner(row, auth.user.id, body);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.updated", targetKind: "runner", targetId: row.id, payload: "pending" in result ? { whenIdle: true } : { from: result.from, to: result.to, force: body.force } });
		return c.json(result, 200);
	});

	v1.openapi(cancelUpdateAny, async (c) => {
		requireInstanceAdmin(c);
		const row = await anyRunner(c.req.valid("param").id);
		await cancelUpdate(row);
		return c.json(await fresh(row.id), 200);
	});

	registerRunnerHostingRoutes(v1, deps, { orgRunner, myRunner });

	v1.openapi(createOfficial, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { name, tier } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "official"), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "An official computer with this name already exists.");
		return c.json(await register({ scope: "official", orgId: null, name, tier, createdBy: auth.user.id }), 200);
	});
}

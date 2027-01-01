import { createRoute, z } from "@hono/zod-openapi";
import { effectiveWorkspaceRole, isOrgAdmin, RequestError } from "@yard/shared";
import { CreateWorkspaceBody, Ok, SetQuickStartBody, SetShareRoleBody, SetWorkspaceLogoBody, Share, ShareInviteBody, ShareInviteResult, UpdateWorkspaceBody, Workspace, UnarchiveBody } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged as announceAccess } from "../lib/access-changed.ts";
import { normaliseHistoryRemote } from "../lib/history-remote.ts";
import { provisionInput, SETUP_STUCK_MS } from "../lib/workspaces.ts";
import { seedWorkspaceMods } from "../lib/mods/catalog.ts";
import { orgMember, repo, runner, user, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { checkLogo, githubOwnerLogo } from "../lib/workspace-logo.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgEditor, requireOrgMember } from "../lib/scope.ts";

import { personalPolicy, requireWorkspace } from "../lib/workspace-scope.ts";
import { createInvite } from "./invites.ts";
import { assignKey } from "../lib/project-key.ts";

const tags = ["workspaces"];
const OrgParam = z.object({ org: z.string() });
const WsParam = z.object({ ws: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/workspaces", tags, summary: "Workspaces the caller can open", request: { params: OrgParam, query: z.object({ archived: z.enum(["true", "false"]).optional() }) }, responses: { 200: jsonRes(z.object({ workspaces: z.array(Workspace) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/workspaces", tags, summary: "Create a workspace on a runner", request: { params: OrgParam, body: jsonBody(CreateWorkspaceBody) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const bySlug = createRoute({ method: "get", path: "/orgs/{org}/workspaces/{slug}", tags, summary: "One workspace, by its URL slug", request: { params: OrgParam.extend({ slug: z.string() }) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const get = createRoute({ method: "get", path: "/workspaces/{ws}", tags, summary: "One workspace", request: { params: WsParam }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/workspaces/{ws}", tags, summary: "Update workspace settings, or move it to another runner", request: { params: WsParam, body: jsonBody(UpdateWorkspaceBody) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const setQuickStart = createRoute({ method: "put", path: "/workspaces/{ws}/quick-start", tags, summary: "Hide the Quick start guide for everyone in the workspace, or show it again", request: { params: WsParam, body: jsonBody(SetQuickStartBody) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const setLogo = createRoute({ method: "put", path: "/workspaces/{ws}/logo", tags, summary: "Set the workspace's logo", request: { params: WsParam, body: jsonBody(SetWorkspaceLogoBody) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const clearLogo = createRoute({ method: "delete", path: "/workspaces/{ws}/logo", tags, summary: "Remove the workspace's logo (its initials show)", request: { params: WsParam }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const retry = createRoute({ method: "post", path: "/workspaces/{ws}/retry", tags, summary: "Retry provisioning after a failure, or when setup is taking longer than usual", request: { params: WsParam }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const resetFiles = createRoute({
	method: "post",
	path: "/workspaces/{ws}/reset-files",
	tags,
	summary: "Start a failed or stuck workspace's files again on its runner, keeping its repositories, projects and canvas",
	description: "The runner moves what is left of the workspace's home to its trash and provisions an empty one; repositories are cloned again and projects' boxes made again. Owners only, for a workspace that failed or has been setting up for more than two minutes.",
	request: { params: WsParam },
	responses: { 200: jsonRes(Workspace), ...errorResponses },
});
const unarchive = createRoute({ method: "post", path: "/workspaces/{ws}/unarchive", tags, summary: "Bring an archived workspace back onto a runner", request: { params: WsParam, body: jsonBody(UnarchiveBody) }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const archive = createRoute({ method: "post", path: "/workspaces/{ws}/archive", tags, summary: "Stop the runtime; files stay in storage for the retention period", request: { params: WsParam }, responses: { 200: jsonRes(Workspace), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/workspaces/{ws}", tags, summary: "Delete an archived workspace", request: { params: WsParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const share = createRoute({ method: "get", path: "/workspaces/{ws}/share", tags, summary: "Who can open this workspace", request: { params: WsParam }, responses: { 200: jsonRes(Share), ...errorResponses } });
const setRole = createRoute({ method: "put", path: "/workspaces/{ws}/share/members/{userId}", tags, summary: "Grant, change or clear one person's role", request: { params: WsParam.extend({ userId: z.string() }), body: jsonBody(SetShareRoleBody) }, responses: { 200: jsonRes(Share), ...errorResponses } });
const invite = createRoute({ method: "post", path: "/workspaces/{ws}/share/invite", tags, summary: "Share with someone by email", request: { params: WsParam, body: jsonBody(ShareInviteBody) }, responses: { 200: jsonRes(ShareInviteResult), ...errorResponses } });

/** In setup for longer than usual: owners may retry it or reset its files. */
const setupStuck = (row: { status: string; updatedAt: Date }, now = Date.now()) => row.status === "provisioning" && now - row.updatedAt.getTime() > SETUP_STUCK_MS;

export function registerWorkspaceRoutes(v1: App, deps: AppDeps): void {
	const { db, links, workspaces, rooms } = deps;

	// Someone who joins through a share invite gets the workspace role the invite carried.
	deps.inviteAccepted.push(async ({ invite: inv, userId }) => {
		if (!inv.workspaceId || !inv.workspaceRole || inv.workspaceRole === "owner") return;
		await db.insert(workspaceMember).values({ workspaceId: inv.workspaceId, userId, role: inv.workspaceRole }).onConflictDoUpdate({ target: [workspaceMember.workspaceId, workspaceMember.userId], set: { role: inv.workspaceRole } });
	});

	async function describeShare(scope: Awaited<ReturnType<typeof requireWorkspace>>) {
		const members = await db
			.select({ userId: user.id, name: user.name, email: user.email, orgRole: orgMember.role })
			.from(orgMember)
			.innerJoin(user, eq(user.id, orgMember.userId))
			.where(eq(orgMember.orgId, scope.org.id))
			.orderBy(orgMember.createdAt);
		const grants = new Map((await db.select().from(workspaceMember).where(eq(workspaceMember.workspaceId, scope.workspace.id))).map((g) => [g.userId, g.role]));
		const [hostRunner] = scope.workspace.runnerId ? await db.select().from(runner).where(eq(runner.id, scope.workspace.runnerId)) : [];
		const personalRunner = personalPolicy(hostRunner);
		return {
			orgName: scope.org.name,
			orgAccess: scope.workspace.orgAccess,
			members: members.map((m) => ({
				...m,
				role: effectiveWorkspaceRole({ orgRole: m.orgRole, memberRole: grants.get(m.userId) ?? null, orgAccess: scope.workspace.orgAccess, personalRunner, userId: m.userId }),
				explicit: grants.has(m.userId) && !isOrgAdmin(m.orgRole),
			})),
		};
	}

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const wantArchived = c.req.valid("query").archived === "true";
		// The org research library project (`kind: library`) is reached from Research, not listed.
		const rows = await db.select().from(workspace).where(and(eq(workspace.orgId, scope.org.id), isNull(workspace.kind))).orderBy(desc(workspace.updatedAt));
		const grants = new Map(
			(await db.select().from(workspaceMember).where(and(eq(workspaceMember.userId, scope.auth.user.id), rows.length ? inArray(workspaceMember.workspaceId, rows.map((r) => r.id)) : undefined))).map((g) => [g.workspaceId, g.role]),
		);
		const runners = new Map((await db.select().from(runner)).map((r) => [r.id, r]));

		const out = [];
		for (const row of rows) {
			if ((row.status === "archived") !== wantArchived) continue;
			const role = effectiveWorkspaceRole({ orgRole: scope.role, memberRole: grants.get(row.id) ?? null, orgAccess: row.orgAccess, personalRunner: personalPolicy(row.runnerId ? runners.get(row.runnerId) : null), userId: scope.auth.user.id });
			if (role) out.push(await workspaces.toDto(row, role, row.runnerId ? (runners.get(row.runnerId) ?? null) : null));
		}
		return c.json({ workspaces: out }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const target = await workspaces.usableRunner(scope.org.id, body.runnerId, scope.auth.user.id);
		if (!links.isOnline(target.id)) throw new RequestError(409, "runner_offline", "That computer is offline. Pick one that is online.");
		const gpu = (links.capabilities(target.id)?.gpu.length ?? 0) > 0;
		// The bucket is chosen once, here, and stays: changing the org's buckets later never moves this workspace.
		let storageBucketId: string | null = null;
		if (body.storageBucketId) {
			const choice = (await deps.storage.choices(scope.org.id)).find((b) => b.id === body.storageBucketId);
			if (!choice || !choice.acceptsNew) throw new RequestError(400, "invalid_request", "That bucket does not take new workspaces.");
			storageBucketId = choice.id;
		} else storageBucketId = (await deps.storage.defaultBucketRow(scope.org.id))?.id ?? null;
		const [row] = await db
			.insert(workspace)
			.values({ orgId: scope.org.id, runnerId: target.id, name: body.name, slug: await workspaces.freeSlug(scope.org.id, body.name), useGpu: !!body.useGpu && gpu, createdBy: scope.auth.user.id, storageBucketId, closedProjectRetentionDays: body.closedProjectRetentionDays })
			.returning();
		// Its key (`YARD`), unique in the org (plan D, DM7).
		row!.key = await assignKey(db, row!.id);
		await deps.crew.seed(row!.id, scope.org.id);
		await seedWorkspaceMods(db, scope.org.id, row!.id, scope.auth.user.id, deps.env.NEW_WORKSPACE_MODS);
		void workspaces.provision(row!);
		return c.json(await workspaces.toDto(row!, "owner", target), 200);
	});

	v1.openapi(bySlug, async (c) => {
		const { org: orgRef, slug } = c.req.valid("param");
		const orgScope = await requireOrgMember(c, orgRef);
		const [row] = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.orgId, orgScope.org.id), eq(workspace.slug, slug)));
		if (!row) throw new RequestError(404, "workspace_not_found");
		// Same access rule as every other workspace route: no access reads as not found.
		const scope = await requireWorkspace(c, row.id);
		return c.json(await workspaces.toDto(scope.workspace, scope.role, undefined, { documents: true }), 200);
	});

	v1.openapi(get, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await workspaces.toDto(scope.workspace, scope.role, undefined, { documents: true }), 200);
	});

	v1.openapi(setQuickStart, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const hidden = c.req.valid("json").hidden;
		const row = (hidden ? !scope.workspace.quickStartHiddenAt : !!scope.workspace.quickStartHiddenAt) ? await workspaces.set(scope.workspace.id, { quickStartHiddenAt: hidden ? new Date() : null }) : scope.workspace;
		// Everyone with the workspace open reads it again: the guide goes from, or comes back to, their sidebar.
		deps.broker.publish(`ws:${scope.workspace.id}`, "workspace.status", { workspaceId: scope.workspace.id, access: false });
		return c.json(await workspaces.toDto(row ?? scope.workspace, scope.role, undefined, { documents: true }), 200);
	});

	v1.openapi(update, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const { runnerId, name, limits, historyRemote, ...rest } = c.req.valid("json");
		const ws = scope.workspace;
		const values: Partial<typeof workspace.$inferInsert> = { ...rest };
		const shmMb = limits?.shmMb === undefined ? ws.shmMb : limits.shmMb;
		const limitsChanged = limits !== undefined && (limits.cpus !== ws.limitCpus || limits.memoryMb !== ws.limitMemoryMb || shmMb !== ws.shmMb);
		if (limitsChanged) Object.assign(values, { limitCpus: limits!.cpus, limitMemoryMb: limits!.memoryMb, shmMb });
		if (limits !== undefined) {
			// What a check run may borrow sits on top of the memory limit: without one there is nothing to raise.
			const memoryMb = limits.memoryMb;
			const check = memoryMb === null ? null : limits.checkMemoryMb === undefined ? ws.checkMemoryMb : limits.checkMemoryMb;
			if (check !== null && memoryMb !== null && check < memoryMb) throw new RequestError(400, "check_memory_below_limit", "Check runs may use at least the memory limit.");
			if (check !== ws.checkMemoryMb) values.checkMemoryMb = check;
		}
		// Pull requests are opened for pushed branches, so the one switch needs the other.
		const autoPush = rest.autoOpenPr && rest.autoPush === undefined ? true : (rest.autoPush ?? ws.autoPush);
		const autoOpenPr = autoPush && (rest.autoOpenPr ?? ws.autoOpenPr);
		if (rest.autoPush !== undefined || rest.autoOpenPr !== undefined) Object.assign(values, { autoPush, autoOpenPr });
		if (historyRemote !== undefined) values.historyRemote = normaliseHistoryRemote(historyRemote, deps.env);
		if (name && name !== ws.name) {
			values.name = name;
			values.slug = await workspaces.freeSlug(ws.orgId, name, ws.id);
		}

		// Set here until these move to the Agents tab: the crew follows them.
		if (rest.defaultAgent !== undefined || rest.defaultModel !== undefined || rest.defaultEffort !== undefined) await deps.crew.followDefaults(ws.id, { provider: rest.defaultAgent === undefined ? ws.defaultAgent : rest.defaultAgent, model: rest.defaultModel === undefined ? ws.defaultModel : rest.defaultModel, effort: rest.defaultEffort === undefined ? ws.defaultEffort : rest.defaultEffort });

		if (runnerId && runnerId !== ws.runnerId) {
			if (ws.status !== "ready") throw new RequestError(409, "workspace_not_ready", "Only a ready workspace can be moved.");
			const target = await workspaces.usableRunner(ws.orgId, runnerId, scope.auth.user.id);
			if (!links.isOnline(target.id)) throw new RequestError(409, "runner_offline", "The computer you picked is offline.");
			const announceMoving = (row: typeof ws) => {
				const payload = { workspaceId: row.id, status: row.status, error: row.error, runnerId: row.runnerId };
				deps.broker.publish(`org:${row.orgId}`, "workspace.status", payload);
				deps.broker.publish(`ws:${row.id}`, "workspace.status", payload);
			};

			if (ws.runnerId && links.isOnline(ws.runnerId)) {
				// Both machines are there: the files go straight from one to the other. The workspace stays on its
				// current runner until the copy is complete, so nothing is lost if it fails half way.
				rooms.closeWorkspace(ws.id);
				const moving = await workspaces.set(ws.id, { ...values, status: "provisioning", error: null });
				announceMoving(moving!);
				void workspaces.move(moving!, target);
				return c.json(await workspaces.toDto(moving!, scope.role), 200);
			}

			// The current runner is not reachable. The only other copy is the one in the organization's bucket, so
			// without a bucket (or before anything was synced) there is nothing to move, and the workspace waits.
			if (!(await deps.storage.resolve({ orgId: ws.orgId, workspaceId: ws.id }))) {
				throw new RequestError(
					409,
					ws.runnerId ? "runner_offline" : "storage_required",
					ws.runnerId
						? "The current computer is offline and this organization has no storage bucket, so the only copy of this workspace is on that computer. Move it when the computer is back, or connect storage first."
						: "This workspace has no computer to copy from, and the organization has no storage bucket to restore it from.",
				);
			}
			if (!ws.lastSyncedAt) throw new RequestError(409, "nothing_synced", "Nothing of this workspace has reached storage yet, so there is no copy to restore. Move it when its computer is back.");
			// Restored from the last synced copy; the old runner is told to let go of its own when it reconnects.
			rooms.closeWorkspace(ws.id);
			const moved = await workspaces.set(ws.id, { ...values, runnerId: target.id, status: "provisioning", error: null });
			announceMoving(moved!);
			void workspaces.provision(moved!, { restore: true, restoredBy: scope.auth.user.id });
			return c.json(await workspaces.toDto(moved!, scope.role, target), 200);
		}

		if (rest.useGpu !== undefined && rest.useGpu !== ws.useGpu) {
			// The runner restarts this workspace's boxes with or without the GPU, so it has to be there to hear it.
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
			if (rest.useGpu && !(links.capabilities(ws.runnerId)?.gpu.length ?? 0)) throw new RequestError(409, "no_gpu", "This workspace's computer has no GPU.");
			await links.call(ws.runnerId, "workspace.provision", { ...(await provisionInput(db, ws)), gpu: rest.useGpu, docker: rest.useDocker ?? ws.useDocker, kvm: ws.useKvm }, { timeoutMs: 180_000 });
		}

		if (rest.useDocker !== undefined && rest.useDocker !== ws.useDocker) {
			// Like the GPU: the runner restarts the boxes with or without the sidecar's socket, so it has to hear it.
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
			if (rest.useDocker && !links.capabilities(ws.runnerId)?.sandboxedDocker) throw new RequestError(409, "no_sandboxed_docker", "This workspace's computer has no Sysbox runtime, so Docker cannot run inside its containers. See the computer docs: Docker inside containers.");
			await links.call(ws.runnerId, "workspace.provision", { ...(await provisionInput(db, ws)), gpu: rest.useGpu ?? ws.useGpu, docker: rest.useDocker, kvm: ws.useKvm }, { timeoutMs: 180_000 });
		}

		if (rest.useKvm !== undefined && rest.useKvm !== ws.useKvm) {
			// Like the GPU: a box gets (or loses) the device only when it is made, so the runner restarts them.
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
			if (rest.useKvm && !links.capabilities(ws.runnerId)?.kvm) throw new RequestError(409, "no_kvm", "This workspace's computer has no hardware virtualisation (/dev/kvm).");
			await links.call(ws.runnerId, "workspace.provision", { ...(await provisionInput(db, ws)), gpu: rest.useGpu ?? ws.useGpu, docker: rest.useDocker ?? ws.useDocker, kvm: rest.useKvm }, { timeoutMs: 180_000 });
		}

		if (limitsChanged) {
			// Same as the GPU: the runner applies it by restarting the workspace's boxes, so it has to hear it.
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
			await links.call(ws.runnerId, "workspace.provision", { ...(await provisionInput(db, ws)), gpu: rest.useGpu ?? ws.useGpu, docker: rest.useDocker ?? ws.useDocker, kvm: rest.useKvm ?? ws.useKvm, limits: { cpus: limits!.cpus, memoryMb: limits!.memoryMb, shmMb } }, { timeoutMs: 180_000 });
		}

		// A note about a move that did not happen has been seen once the settings are saved again.
		if (ws.status === "ready" && ws.error && Object.keys(values).length) values.error = null;
		const row = Object.keys(values).length ? await workspaces.set(ws.id, values) : ws;
		// Name, defaults and who may open it: everyone with the workspace open reads it again.
		if (Object.keys(values).length) deps.broker.publish(`ws:${ws.id}`, "workspace.status", { workspaceId: ws.id, access: rest.orgAccess !== undefined });
		if (rest.orgAccess !== undefined) announceAccess(deps.broker, { workspaceId: ws.id });
		return c.json(await workspaces.toDto(row ?? ws, scope.role), 200);
	});

	v1.openapi(setLogo, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		let values: Pick<typeof workspace.$inferInsert, "logo" | "logoSource" | "logoRef">;
		if (body.source === "github") {
			const [found] = await deps.db.select({ fullName: repo.fullName }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, scope.workspace.id), eq(workspaceRepo.repoId, body.repoId)));
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not in this workspace.");
			values = { logo: await githubOwnerLogo(found.fullName), logoSource: "github", logoRef: found.fullName };
		} else values = { logo: checkLogo(body.dataUrl), logoSource: body.source, logoRef: body.ref ?? null };
		const row = await workspaces.set(scope.workspace.id, values);
		deps.broker.publish(`org:${scope.workspace.orgId}`, "workspace.status", { workspaceId: scope.workspace.id, logo: true });
		deps.broker.publish(`ws:${scope.workspace.id}`, "workspace.status", { workspaceId: scope.workspace.id, logo: true });
		return c.json(await workspaces.toDto(row ?? scope.workspace, scope.role), 200);
	});

	v1.openapi(clearLogo, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await workspaces.set(scope.workspace.id, { logo: null, logoSource: null, logoRef: null });
		deps.broker.publish(`org:${scope.workspace.orgId}`, "workspace.status", { workspaceId: scope.workspace.id, logo: true });
		deps.broker.publish(`ws:${scope.workspace.id}`, "workspace.status", { workspaceId: scope.workspace.id, logo: true });
		return c.json(await workspaces.toDto(row ?? scope.workspace, scope.role), 200);
	});

	v1.openapi(retry, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		if (scope.workspace.status !== "error" && !setupStuck(scope.workspace)) throw new RequestError(409, "not_failed", "This workspace is not in a failed state.");
		if (!scope.workspace.runnerId || !links.isOnline(scope.workspace.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline.");
		const row = await workspaces.set(scope.workspace.id, { status: "provisioning", error: null });
		void workspaces.provision(row!);
		return c.json(await workspaces.toDto(row!, scope.role), 200);
	});

	v1.openapi(resetFiles, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		if (scope.workspace.status !== "error" && !setupStuck(scope.workspace)) throw new RequestError(409, "not_failed", "Only a workspace that failed, or has been setting up for more than two minutes, can have its files reset.");
		const row = await workspaces.resetFiles(scope.workspace, scope.auth.user.id);
		return c.json(await workspaces.toDto(row, scope.role), 200);
	});

	v1.openapi(unarchive, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const ws = scope.workspace;
		if (ws.status !== "archived") return c.json(await workspaces.toDto(ws, scope.role), 200);
		const wanted = c.req.valid("json").runnerId ?? ws.runnerId;
		if (!wanted) throw new RequestError(409, "runner_required", "Pick a computer to put this workspace back on.");
		const target = await workspaces.usableRunner(ws.orgId, wanted, scope.auth.user.id);
		if (!links.isOnline(target.id)) throw new RequestError(409, "runner_offline", "That computer is offline. Pick another one, or try again when it is back.");
		const row = await workspaces.set(ws.id, { runnerId: target.id, status: "provisioning", error: null });
		deps.broker.publish(`org:${ws.orgId}`, "workspace.status", { workspaceId: ws.id, status: "provisioning" });
		void workspaces.unarchive(row!, scope.auth.user.id);
		return c.json(await workspaces.toDto(row!, scope.role, target), 200);
	});

	v1.openapi(archive, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const ws = scope.workspace;
		if (ws.status === "archived") return c.json(await workspaces.toDto(ws, scope.role), 200);
		const row = await workspaces.archive(ws);
		return c.json(await workspaces.toDto(row, scope.role), 200);
	});

	v1.openapi(remove, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		if (scope.workspace.status !== "archived") throw new RequestError(409, "not_archived", "Archive the workspace before deleting it.");
		await db.delete(workspace).where(eq(workspace.id, scope.workspace.id));
		workspaces.forget(scope.workspace.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(share, async (c) => c.json(await describeShare(await requireWorkspace(c, c.req.valid("param").ws)), 200));

	/** Open tabs re-read the workspace, so someone whose access changed sees it at once. */
	const accessChanged = (workspaceId: string, userId?: string) => {
		deps.broker.publish(`ws:${workspaceId}`, "workspace.status", { workspaceId, access: true });
		// Live sockets and terminals of someone who lost access close (ws/hub.ts).
		announceAccess(deps.broker, { workspaceId, ...(userId ? { userId } : {}) });
	};

	v1.openapi(setRole, async (c) => {
		const { ws, userId } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "own");
		const { role } = c.req.valid("json");
		// The grant is only for people in this org; the lookup is scoped so another org's user id does nothing.
		const [member] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, scope.org.id), eq(orgMember.userId, userId)));
		if (!member) throw new RequestError(404, "member_not_found");
		if (isOrgAdmin(member.role)) throw new RequestError(409, "is_admin", "Org owners and admins always have full access.");
		if (role === null) await db.delete(workspaceMember).where(and(eq(workspaceMember.workspaceId, scope.workspace.id), eq(workspaceMember.userId, userId)));
		else await db.insert(workspaceMember).values({ workspaceId: scope.workspace.id, userId, role }).onConflictDoUpdate({ target: [workspaceMember.workspaceId, workspaceMember.userId], set: { role } });
		accessChanged(scope.workspace.id, userId);
		return c.json(await describeShare(scope), 200);
	});

	v1.openapi(invite, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const { email, role } = c.req.valid("json");
		const [existing] = await db
			.select({ id: user.id, orgRole: orgMember.role })
			.from(user)
			.innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.orgId, scope.org.id)))
			.where(eq(user.email, email));
		if (existing) {
			if (!isOrgAdmin(existing.orgRole)) {
				await db.insert(workspaceMember).values({ workspaceId: scope.workspace.id, userId: existing.id, role }).onConflictDoUpdate({ target: [workspaceMember.workspaceId, workspaceMember.userId], set: { role } });
				accessChanged(scope.workspace.id, existing.id);
			}
			return c.json({ outcome: "granted" as const, url: null }, 200);
		}
		// Bringing someone new into the org is an admin's call.
		if (!isOrgAdmin(scope.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can invite people who are not in the organization yet.");
		await deps.limiter.hit(`invite:${scope.org.id}`, { max: 40, windowMs: 3600_000 });
		const created = await createInvite(deps, { orgId: scope.org.id, orgName: scope.org.name, createdBy: scope.auth.user, email, role: role === "viewer" ? "viewer" : "member", workspaceId: scope.workspace.id, workspaceRole: role });
		return c.json({ outcome: "invited" as const, url: created.url }, 200);
	});
}

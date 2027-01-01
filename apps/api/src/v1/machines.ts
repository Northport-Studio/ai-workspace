/**
 * Machines (plan O, O19–O22). The computers, boxes and phones an org's projects live on, and how each keeps them:
 * a primary holds a copy (every file, or the newest that fit), an on-demand machine holds what was opened lately, a
 * runner-only machine holds nothing of its own. The org's policy says what happens when a primary fills up and when to
 * warn. A one-time code adds a machine from its own terminal (`yard machines add <name> --code …`).
 *
 * Who sees what: an org's machines are its org machines and the personal machines of its members (phones are listed as
 * upload sources). An org machine is managed by org admins, a personal one by its owner; anyone else gets 404 for a
 * machine outside the org and 403 for one they may only look at. The API never touches files: copies are pulled and
 * let go of by the runner (`sync.pull`, `sync.evict`), and never on the runner a project lives on.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, randomToken, RequestError, sha256Hex } from "@yard/shared";
import { CreateMachineCodeBody, isLowSpace, MachineCode, MachineList, MachinePolicy, type MachineRow, type MachineStorageMode, PatchMachinePolicyBody, PatchMachineStorageBody, PutMachineKeepBody, RedeemedMachine, RedeemMachineCodeBody, WakeMachineBody, WakeMachineResult } from "@yard/shared/contract";
import { MACHINE_WAKE_FEATURE, type StoragePolicyParams } from "@yard/shared/protocol";
import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { App } from "../app.ts";
import { machine, machineCode, machineOrg, machinePin, machineProject, org, orgMember, project, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { billingProvider } from "../lib/billing/provider.ts";
import { installCommands } from "../lib/install-scripts.ts";
import { notify, settle } from "../lib/notify.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { publishOrg } from "../lib/realtime.ts";
import { issueSetupToken, newRunnerToken } from "../lib/runner-setup.ts";
import { findMembership, type OrgScope, requireOrgAdmin, requireOrgEditor, requireOrgMember } from "../lib/scope.ts";
import { clientIp } from "../middleware/auth.ts";
import { backupOf } from "./billing.ts";

const tags = ["machines"];
const OrgParam = z.object({ org: z.string() });
const IdParam = z.object({ id: z.string() });
type MachineDb = typeof machine.$inferSelect;
type OrgDb = typeof org.$inferSelect;

/** A code works once, for 15 minutes. */
export const MACHINE_CODE_TTL_MS = 15 * 60_000;
/** A primary that stays offline this long, in an org that stops and warns, is reported. */
const OFFLINE_WARN_MS = 10 * 60_000;

const list = createRoute({ method: "get", path: "/orgs/{org}/machines", tags, summary: "The org's machines, how each keeps its projects, and the machines policy", request: { params: OrgParam }, responses: { 200: jsonRes(MachineList), ...errorResponses } });
const storage = createRoute({ method: "patch", path: "/runners/{id}/storage", tags, summary: "How a machine keeps an org's projects (its owner, or org admins for an org machine)", request: { params: IdParam, body: jsonBody(PatchMachineStorageBody) }, responses: { 200: jsonRes(MachineList), ...errorResponses } });
const keep = createRoute({ method: "put", path: "/runners/{id}/keep", tags, summary: "The projects a machine always keeps, whatever its mode", request: { params: IdParam, body: jsonBody(PutMachineKeepBody) }, responses: { 200: jsonRes(MachineList), ...errorResponses } });
const policy = createRoute({ method: "patch", path: "/orgs/{org}/machine-policy", tags, summary: "When a primary fills up, when to warn, how long on-demand copies stay (org admins)", request: { params: OrgParam, body: jsonBody(PatchMachinePolicyBody) }, responses: { 200: jsonRes(MachinePolicy), ...errorResponses } });
const code = createRoute({ method: "post", path: "/orgs/{org}/machine-codes", tags, summary: "A one-time code that adds a machine (15 minutes, once); an org machine for admins, a personal one otherwise", request: { params: OrgParam, body: jsonBody(CreateMachineCodeBody) }, responses: { 200: jsonRes(MachineCode), ...errorResponses } });
const wake = createRoute({ method: "post", path: "/runners/{id}/wake", tags, summary: "Wake a sleeping machine with Wake-on-LAN, sent by an online machine on its network that the caller may use (its owner, or org admins for an org machine)", request: { params: IdParam, body: jsonBody(WakeMachineBody) }, responses: { 200: jsonRes(WakeMachineResult), ...errorResponses } });
const redeem = createRoute({ method: "post", path: "/machine-codes/redeem", tags, summary: "Add a machine with a one-time code (no sign-in; rate-limited)", request: { body: jsonBody(RedeemMachineCodeBody) }, responses: { 200: jsonRes(RedeemedMachine), ...errorResponses } });

const policyOf = (o: OrgDb): MachinePolicy => ({
	fillPolicy: o.storageFillPolicy,
	warnGb: ([20, 50, 100].includes(o.storageWarnGb) ? o.storageWarnGb : 50) as MachinePolicy["warnGb"],
	onDemandKeepDays: ([7, 14, 30].includes(o.onDemandKeepDays) ? o.onDemandKeepDays : 14) as MachinePolicy["onDemandKeepDays"],
	cellular: o.cellularSync,
});

type MachineOrgRow = typeof machineOrg.$inferSelect;
export const modeOf = (mo: Pick<MachineOrgRow, "role" | "copyMode"> | undefined): MachineStorageMode => (!mo ? "full" : mo.role === "primary" ? mo.copyMode : mo.role);
export const roleOf = (mode: MachineStorageMode): Pick<MachineOrgRow, "role" | "copyMode"> => (mode === "full" || mode === "newest" ? { role: "primary", copyMode: mode } : { role: mode, copyMode: "full" });

/** The policy a runner applies to one project. `pins`: the paths kept on this machine ("Keep on this Mac"), never evicted. */
export function storagePolicy(mode: MachineStorageMode, opts: { kept: boolean; freeBytes: number | null; warnGb: number; keepDays: number; openedAt: Date | null; pins?: string[] }): StoragePolicyParams {
	const keep = (opts.pins ?? []).slice(0, 500);
	if (opts.kept) return { mode: "full", keep };
	const budget = opts.freeBytes == null ? undefined : Math.max(0, opts.freeBytes - opts.warnGb * 1024 ** 3);
	return { mode, keep, ...(mode === "newest" && budget != null ? { budgetBytes: budget } : {}), ...(mode === "on_demand" ? { keepDays: opts.keepDays, ...(opts.openedAt ? { openedAt: opts.openedAt.getTime() } : {}) } : {}) };
}

type WakeTarget = Pick<MachineDb, "id" | "kind" | "capabilities"> & Partial<Pick<MachineDb, "lastPublicIp">>;
type Waker = Pick<MachineDb, "id" | "name" | "displayName" | "kind" | "capabilities"> & Partial<Pick<MachineDb, "lastPublicIp">>;

/**
 * How near a relay is to the machine to wake, best first: `lan`, the same LAN (same broadcast address) behind the same
 * public address; `lan_unverified`, the same broadcast address where one of them has no public address known (a home
 * network's 192.168.1.255 is everyone's, so a known, different public address rules it out); `site`, another subnet
 * behind the same public address, which gets a directed broadcast the router may pass. Null: not on its network.
 */
export function wakeReach(target: { broadcast: string; publicIp: string | null; gatewayMac?: string | null }, w: { broadcast: string | null; publicIp: string | null; gatewayMac?: string | null }): "lan" | "lan_unverified" | "site" | null {
	const bothIps = !!target.publicIp && !!w.publicIp;
	if (bothIps && target.publicIp !== w.publicIp) return null;
	const bothGateways = !!target.gatewayMac && !!w.gatewayMac;
	if (bothGateways && target.gatewayMac!.toLowerCase() !== w.gatewayMac!.toLowerCase()) return null;
	if (w.broadcast === target.broadcast && (bothIps || bothGateways)) return "lan";
	return bothIps ? "site" : null;
}

const REACH_RANK = { lan: 0, lan_unverified: 1, site: 2 } as const;
const nameOfMachine = (m: Pick<MachineDb, "name" | "displayName">) => m.displayName ?? m.name;

/**
 * How a sleeping machine gets woken: by the nearest online machine on its network (`wakeReach`) that can send the
 * Wake-on-LAN packet, out of `machines`, the ones the caller may use (the route picks them). Each refusal says why, in
 * words the web shows as they are (409).
 */
export function wakePlan(target: WakeTarget, machines: Waker[], isOnline: (id: string) => boolean): { via: Waker; mac: string; broadcast: string; reach: "lan" | "lan_unverified" | "site" } {
	if (target.kind === "phone") throw new RequestError(409, "cannot_wake_phone", "A phone can't be woken from here. Open Yard on the phone instead.");
	if (target.kind === "box") throw new RequestError(409, "cannot_wake_box", "A box has no power switch to wake; it starts on its own when a run needs it.");
	if (isOnline(target.id)) throw new RequestError(409, "already_online", "This machine is already awake.");
	const info = target.capabilities?.wake;
	if (!info) throw new RequestError(409, "no_wake_address", "This machine never said how to wake it. Update its runner to 0.74.0 or later and turn on Wake-on-LAN in its network settings, or wake it by hand.");
	const up = machines.filter((w) => w.id !== target.id && w.kind !== "phone" && isOnline(w.id));
	if (!up.length) throw new RequestError(409, "no_waker", "None of the machines you can use is online to send the wake signal. Wake it by hand, or keep one machine on its network awake.");
	const near = up
		.map((w) => ({ w, reach: wakeReach({ broadcast: info.broadcast, publicIp: target.lastPublicIp ?? null, gatewayMac: info.gatewayMac }, { broadcast: w.capabilities?.wake?.broadcast ?? null, publicIp: w.lastPublicIp ?? null, gatewayMac: w.capabilities?.wake?.gatewayMac }) }))
		.filter((x): x is { w: Waker; reach: "lan" | "lan_unverified" | "site" } => x.reach !== null)
		.sort((a, b) => REACH_RANK[a.reach] - REACH_RANK[b.reach] || Number(!!b.w.lastPublicIp) - Number(!!a.w.lastPublicIp));
	const names = (list: Waker[]) => (list.length > 3 ? `${list.slice(0, 2).map(nameOfMachine).join(", ")} and ${list.length - 2} more` : list.map(nameOfMachine).join(", "));
	if (!near.length) throw new RequestError(409, "no_waker", `No machine on its network is online to send the wake signal (${names(up)} ${up.length === 1 ? "is" : "are"} online elsewhere). Wake it by hand, or keep one machine on its network awake.`);
	const able = near.find((x) => (x.w.capabilities?.features ?? []).includes(MACHINE_WAKE_FEATURE));
	if (!able) {
		const old = near.map((x) => x.w);
		throw new RequestError(409, "waker_outdated", `${names(old)} ${old.length === 1 ? "is" : "are"} on its network but can't send the wake signal yet. Update ${old.length === 1 ? "its runner" : "their runners"} to 0.74.0 or later.`);
	}
	return { via: able.w, mac: info.mac, broadcast: info.broadcast, reach: able.reach };
}

export function registerMachineRoutes(v1: App, deps: AppDeps): void {
	const { db, links, env } = deps;
	const billing = billingProvider(env);

	/** The machines the org's people use: its own, and its members' personal ones. Official runners are not listed. */
	async function machinesOf(orgId: string): Promise<MachineDb[]> {
		const members = db.select({ id: orgMember.userId }).from(orgMember).where(eq(orgMember.orgId, orgId));
		return db
			.select()
			.from(machine)
			.where(or(and(eq(machine.scope, "org"), eq(machine.orgId, orgId)), and(eq(machine.scope, "personal"), inArray(machine.ownerId, members))));
	}

	const canManage = (m: MachineDb, scope: OrgScope) => (m.scope === "org" ? isOrgAdmin(scope.role) : m.ownerId === scope.auth.user.id);

	function statusOf(m: MachineDb, o: OrgDb, mo: MachineOrgRow | undefined): MachineRow["status"] {
		const online = links.isOnline(m.id);
		if (!online) return m.setupTokenHash && !m.lastSeenAt ? "setup" : "offline";
		if (isLowSpace(m.diskFreeBytes, o.storageWarnGb)) return o.storageFillPolicy === "stop_and_warn" && mo?.role === "primary" ? "stopped" : "low_space";
		return "online";
	}

	async function listOf(scope: OrgScope) {
		const o = scope.org;
		const rows = await machinesOf(o.id);
		const ids = rows.map((r) => r.id);
		const [roles, keeps, owners] = ids.length
			? await Promise.all([
					db.select().from(machineOrg).where(and(eq(machineOrg.orgId, o.id), inArray(machineOrg.machineId, ids))),
					db
						.select({ machineId: machineProject.machineId, projectId: machineProject.projectId })
						.from(machineProject)
						.innerJoin(project, eq(project.id, machineProject.projectId))
						.where(and(inArray(machineProject.machineId, ids), eq(machineProject.keep, true), eq(project.orgId, o.id))),
					db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, rows.map((r) => r.ownerId).filter((x): x is string => !!x))),
				])
			: [[], [], []];
		const machines: MachineRow[] = rows
			.map((m) => {
				const mo = roles.find((r) => r.machineId === m.id);
				const mode = m.kind === "phone" ? "runner_only" : modeOf(mo);
				const owner = m.ownerId ? (owners.find((u) => u.id === m.ownerId) ?? { id: m.ownerId, name: "" }) : null;
				return {
					id: m.id,
					name: m.displayName ?? m.name,
					kind: m.kind ?? "computer",
					scope: m.scope,
					owner,
					online: links.isOnline(m.id),
					status: statusOf(m, o, mo),
					primary: mode === "full" || mode === "newest",
					mode,
					disk: m.diskTotalBytes != null && m.diskFreeBytes != null && m.diskReportedAt ? { totalBytes: m.diskTotalBytes, freeBytes: m.diskFreeBytes, reportedAt: m.diskReportedAt.toISOString() } : null,
					keepProjectIds: keeps.filter((k) => k.machineId === m.id).map((k) => k.projectId),
					region: m.region,
					version: m.version,
					lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
					canManage: canManage(m, scope),
				};
			})
			.sort((a, b) => a.name.localeCompare(b.name));
		const b = await backupOf(db, o.id);
		return { machines, policy: policyOf(o), backup: { available: billing.configured, ...b }, canManage: isOrgAdmin(scope.role) };
	}

	/** A machine the caller may manage for this org: 404 outside it, 403 when they may only look. */
	async function managed(scope: OrgScope, id: string): Promise<MachineDb> {
		const m = (await machinesOf(scope.org.id)).find((r) => r.id === id);
		if (!m) throw new RequestError(404, "runner_not_found");
		if (!canManage(m, scope)) throw new RequestError(403, "forbidden", m.scope === "org" ? "Only org admins can change an org machine." : "Only its owner can change a personal machine.");
		return m;
	}

	/**
	 * Has the runner pull what its new mode wants, or let go of what it no longer does. Best effort: an offline or older
	 * runner catches up when it next syncs. Never on the runner a project lives on, which holds the project itself.
	 */
	async function applyStorage(m: MachineDb, o: OrgDb, mode: MachineStorageMode): Promise<void> {
		if (m.kind === "phone" || !links.isOnline(m.id)) return;
		const projects = await db
			.select({ id: project.id, keep: machineProject.keep, openedAt: machineProject.openedAt })
			.from(project)
			.leftJoin(machineProject, and(eq(machineProject.projectId, project.id), eq(machineProject.machineId, m.id)))
			.where(and(eq(project.orgId, o.id), isNull(project.archivedAt), or(isNull(project.runnerId), ne(project.runnerId, m.id))))
			.limit(200);
		const pins = projects.length ? await db.select({ projectId: machinePin.projectId, path: machinePin.path }).from(machinePin).where(and(eq(machinePin.machineId, m.id), inArray(machinePin.projectId, projects.map((p) => p.id)))) : [];
		for (const p of projects) {
			const params = storagePolicy(mode, { kept: !!p.keep, freeBytes: m.diskFreeBytes, warnGb: o.storageWarnGb, keepDays: o.onDemandKeepDays, openedAt: p.openedAt, pins: pins.filter((x) => x.projectId === p.id).map((x) => x.path) });
			const method = params.mode === "full" || params.mode === "newest" ? "sync.pull" : "sync.evict";
			const call = method === "sync.pull" ? links.call(m.id, "sync.pull", { workspaceId: p.id, policy: params, opened: false }, { timeoutMs: 120_000 }) : links.call(m.id, "sync.evict", { workspaceId: p.id, policy: params }, { timeoutMs: 120_000 });
			void Promise.resolve(call).catch((err: unknown) => console.warn(JSON.stringify({ tag: "machine_storage_apply_failed", runnerId: m.id, workspaceId: p.id, method, error: String(err instanceof Error ? err.message : err) })));
		}
	}

	/** The orgs a machine serves: its own org, or every org its owner is in. */
	async function orgsOf(m: Pick<MachineDb, "scope" | "orgId" | "ownerId">): Promise<OrgDb[]> {
		if (m.scope === "org" && m.orgId) return db.select().from(org).where(eq(org.id, m.orgId));
		if (m.scope === "personal" && m.ownerId) {
			return (await db.select({ o: org }).from(org).innerJoin(orgMember, eq(orgMember.orgId, org.id)).where(eq(orgMember.userId, m.ownerId))).map((r) => r.o);
		}
		return [];
	}

	/** Who hears about a machine: its owner, or the org's admins for an org machine. */
	async function recipientsOf(m: MachineDb): Promise<string[]> {
		if (m.scope === "personal") return m.ownerId ? [m.ownerId] : [];
		if (!m.orgId) return [];
		const rows = await db.select({ id: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, m.orgId), inArray(orgMember.role, ["owner", "admin"])));
		return rows.map((r) => r.id);
	}

	const subject = { lowSpace: (id: string) => `low_space:${id}`, offline: (id: string) => `machine_offline:${id}` };

	// O19/O22: the disk the runner reports, on connect and every few minutes.
	links.on("runner.disk", async (runnerId, p) => {
		const [m] = await db.update(machine).set({ diskTotalBytes: p.totalBytes, diskFreeBytes: p.freeBytes, diskReportedAt: new Date(p.at) }).where(eq(machine.id, runnerId)).returning();
		if (!m || m.scope === "official") return;
		const orgs = await orgsOf(m);
		const low = orgs.some((o) => isLowSpace(p.freeBytes, o.storageWarnGb));
		for (const o of orgs) publishOrg(deps.broker, o.id, "machine.storage", { orgId: o.id, machineId: m.id, freeBytes: p.freeBytes, totalBytes: p.totalBytes, lowSpace: isLowSpace(p.freeBytes, o.storageWarnGb) });
		if (low && !m.lowSpaceWarnedAt) {
			await db.update(machine).set({ lowSpaceWarnedAt: new Date() }).where(eq(machine.id, m.id));
			const stops = orgs.some((o) => o.storageFillPolicy === "stop_and_warn");
			const gb = Math.floor(p.freeBytes / 1024 ** 3);
			const slug = orgs[0]?.slug ?? "";
			for (const userId of await recipientsOf(m)) {
				await notify(deps, { userId, workspaceId: null, kind: "error", title: `${m.displayName ?? m.name} is low on space`, body: stops ? `${gb} GB free. It stopped taking new copies until space is freed.` : `${gb} GB free. It keeps the newest files and lets older copies go.`, href: `/${slug}/settings/org/machines/${m.id}`, subject: subject.lowSpace(m.id) });
			}
		} else if (!low && m.lowSpaceWarnedAt) {
			await db.update(machine).set({ lowSpaceWarnedAt: null }).where(eq(machine.id, m.id));
			await settle(deps, subject.lowSpace(m.id));
		}
	});

	links.onStatus(async (runnerId, online) => {
		const [m] = await db.select().from(machine).where(eq(machine.id, runnerId));
		if (!m || m.scope === "official") return;
		const orgs = await orgsOf(m);
		for (const o of orgs) publishOrg(deps.broker, o.id, "machine.status", { orgId: o.id, machineId: m.id, online });
		if (online) return void (await settle(deps, subject.offline(m.id)));
		// A primary of an org that stops and warns: its copies are the ones people rely on, so a long absence is reported.
		const timer = setTimeout(() => {
			void (async () => {
				if (links.isOnline(m.id)) return;
				const watching = orgs.filter((o) => o.storageFillPolicy === "stop_and_warn");
				if (!watching.length) return;
				const roles = await db.select().from(machineOrg).where(and(eq(machineOrg.machineId, m.id), inArray(machineOrg.orgId, watching.map((o) => o.id))));
				const primaryIn = watching.find((o) => (roles.find((r) => r.orgId === o.id)?.role ?? "primary") === "primary");
				if (!primaryIn) return;
				for (const userId of await recipientsOf(m)) {
					await notify(deps, { userId, workspaceId: null, kind: "error", title: `${m.displayName ?? m.name} is offline`, body: "A primary machine has been offline for 10 minutes. Its copies are not kept up to date until it is back.", href: `/${primaryIn.slug}/settings/org/machines/${m.id}`, subject: subject.offline(m.id) });
				}
			})().catch((err: unknown) => console.warn(JSON.stringify({ tag: "machine_offline_check_failed", runnerId: m.id, error: String(err instanceof Error ? err.message : err) })));
		}, OFFLINE_WARN_MS);
		(timer as { unref?: () => void }).unref?.();
	});

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await listOf(scope), 200);
	});

	v1.openapi(storage, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgMember(c, body.org);
		const m = await managed(scope, c.req.valid("param").id);
		if (m.kind === "phone" && body.mode !== "runner_only") throw new RequestError(409, "phone_upload_only", "A phone only uploads; it never keeps copies.");
		const role = roleOf(body.mode);
		await db
			.insert(machineOrg)
			.values({ machineId: m.id, orgId: scope.org.id, ...role })
			.onConflictDoUpdate({ target: [machineOrg.machineId, machineOrg.orgId], set: role });
		await audit(deps, c, { actorId: scope.auth.user.id, action: "machine.storage", targetKind: "runner", targetId: m.id, payload: { org: scope.org.id, mode: body.mode } });
		await applyStorage(m, scope.org, body.mode);
		publishOrg(deps.broker, scope.org.id, "machine.storage", { orgId: scope.org.id, machineId: m.id });
		return c.json(await listOf(scope), 200);
	});

	v1.openapi(keep, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgMember(c, body.org);
		const m = await managed(scope, c.req.valid("param").id);
		const ids = [...new Set(body.projectIds)];
		const found = ids.length ? await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), inArray(project.id, ids))) : [];
		if (found.length !== ids.length) throw new RequestError(404, "project_not_found");
		const orgProjects = db.select({ id: project.id }).from(project).where(eq(project.orgId, scope.org.id));
		await db.transaction(async (tx) => {
			await tx
				.update(machineProject)
				.set({ keep: false })
				.where(and(eq(machineProject.machineId, m.id), inArray(machineProject.projectId, orgProjects)));
			if (ids.length) {
				await tx
					.insert(machineProject)
					.values(ids.map((projectId) => ({ machineId: m.id, projectId, keep: true })))
					.onConflictDoUpdate({ target: [machineProject.machineId, machineProject.projectId], set: { keep: true } });
			}
		});
		await audit(deps, c, { actorId: scope.auth.user.id, action: "machine.keep", targetKind: "runner", targetId: m.id, payload: { org: scope.org.id, projects: ids.length } });
		const [mo] = await db.select().from(machineOrg).where(and(eq(machineOrg.machineId, m.id), eq(machineOrg.orgId, scope.org.id)));
		await applyStorage(m, scope.org, modeOf(mo));
		return c.json(await listOf(scope), 200);
	});

	v1.openapi(wake, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgMember(c, body.org);
		const all = await machinesOf(scope.org.id);
		const m = all.find((r) => r.id === c.req.valid("param").id);
		if (!m) throw new RequestError(404, "runner_not_found");
		if (!canManage(m, scope)) throw new RequestError(403, "forbidden", m.scope === "org" ? "Only org admins can wake an org machine." : "Only its owner can wake a personal machine.");
		// The relay is any machine the caller may use: the org's own machines, and their own personal ones. Another
		// member's personal machine is theirs alone (it may be used only by its owner), so it never sends for someone else.
		const relays = all.filter((r) => (r.scope === "org" && r.orgId === scope.org.id) || (r.scope === "personal" && r.ownerId === scope.auth.user.id));
		const plan = wakePlan(m, relays, (id) => links.isOnline(id));
		try {
			await links.call(plan.via.id, "machine.wake", { mac: plan.mac, broadcast: plan.broadcast }, { timeoutMs: 10_000 });
		} catch (err) {
			throw new RequestError(502, "wake_failed", `${nameOfMachine(plan.via)} could not send the wake signal: ${err instanceof Error ? err.message : String(err)}`);
		}
		await audit(deps, c, { actorId: scope.auth.user.id, action: "machine.wake", targetKind: "runner", targetId: m.id, payload: { org: scope.org.id, via: plan.via.id, reach: plan.reach } });
		const name = nameOfMachine(plan.via);
		const where = plan.reach === "site" ? " (from another part of its network: it arrives if the router passes it on)" : "";
		return c.json({ via: { id: plan.via.id, name }, message: `Sent the wake signal through ${name}${where}. It shows as online once it is up, usually within a minute.` }, 200);
	});

	v1.openapi(policy, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const set = {
			...(body.fillPolicy ? { storageFillPolicy: body.fillPolicy } : {}),
			...(body.warnGb ? { storageWarnGb: body.warnGb } : {}),
			...(body.onDemandKeepDays ? { onDemandKeepDays: body.onDemandKeepDays } : {}),
			...(body.cellular !== undefined ? { cellularSync: body.cellular } : {}),
		};
		const [row] = Object.keys(set).length ? await db.update(org).set(set).where(eq(org.id, scope.org.id)).returning() : [scope.org];
		await audit(deps, c, { actorId: scope.auth.user.id, action: "machine.policy", targetKind: "org", targetId: scope.org.id, payload: set });
		return c.json(policyOf(row ?? scope.org), 200);
	});

	v1.openapi(code, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const value = `ymc_${randomToken(18)}`;
		const expiresAt = new Date(Date.now() + MACHINE_CODE_TTL_MS);
		await db.insert(machineCode).values({ orgId: scope.org.id, codeHash: await sha256Hex(value), name: body.name ?? null, region: body.region ?? null, createdBy: scope.auth.user.id, expiresAt });
		await audit(deps, c, { actorId: scope.auth.user.id, action: "machine.code", targetKind: "org", targetId: scope.org.id, payload: { name: body.name ?? null } });
		const name = body.name ?? "my-machine";
		const region = body.region ? ` --region ${body.region}` : "";
		const server = env.PUBLIC_API_URL.replace(/\/$/, "");
		const command = `yard machines add ${name} --code ${value} --server ${server}${region}`;
		return c.json(
			{
				code: value,
				expiresAt: expiresAt.toISOString(),
				command,
				serverCommand: `${installCommands(server).sh} && ${command} --host "$(hostname)"`,
				downloadUrl: `${env.PUBLIC_WEB_URL}/download`,
			},
			200,
		);
	});

	v1.openapi(redeem, async (c) => {
		// No sign-in: the code is the credential. Per address, so codes cannot be guessed.
		await deps.limiter.hit(`machine-code:${clientIp(c)}`, LIMITS.machineCodeRedeem);
		const body = c.req.valid("json");
		const now = new Date();
		// Once: the first to mark it used wins; an expired or used code is the same as an unknown one.
		const [used] = await db
			.update(machineCode)
			.set({ usedAt: now })
			.where(and(eq(machineCode.codeHash, await sha256Hex(body.code)), isNull(machineCode.usedAt), gt(machineCode.expiresAt, now)))
			.returning();
		if (!used) throw new RequestError(404, "code_invalid", "This code is not valid. Codes work once, for 15 minutes: make a new one in Settings → Machines.");
		const member = used.createdBy ? await findMembership(db, used.createdBy, used.orgId) : null;
		if (!member || member.role === "viewer" || member.role === "guest") throw new RequestError(404, "code_invalid", "This code is not valid any more.");
		const name = body.name;
		const personal = !isOrgAdmin(member.role);
		const clash = await db
			.select({ id: machine.id })
			.from(machine)
			.where(personal ? and(eq(machine.scope, "personal"), eq(machine.ownerId, used.createdBy!), eq(machine.name, name)) : and(eq(machine.orgId, used.orgId), eq(machine.name, name)));
		if (clash.length) throw new RequestError(409, "name_taken", "A machine with this name already exists.");
		const [row] = await db
			.insert(machine)
			.values({
				scope: personal ? "personal" : "org",
				orgId: personal ? null : used.orgId,
				ownerId: personal ? used.createdBy : null,
				name,
				tier: "standard",
				createdBy: used.createdBy,
				region: body.region ?? used.region,
				deviceHostname: body.host ?? null,
				tokenHash: await sha256Hex(newRunnerToken()),
			})
			.returning();
		const setupToken = await issueSetupToken(deps, row!.id);
		await db.update(machineCode).set({ runnerId: row!.id }).where(eq(machineCode.id, used.id));
		await audit(deps, c, { actorId: used.createdBy, action: "machine.add", targetKind: "runner", targetId: row!.id, payload: { org: used.orgId, scope: row!.scope } });
		return c.json({ runnerId: row!.id, name, org: member.org.slug, setupToken, server: env.PUBLIC_API_URL }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { accessChanged } from "../lib/access-changed.ts";
import { compareVersions, isOrgAdmin, manualRunnerUpdate, RequestError, sha256Hex } from "@yard/shared";
import { CreatedRunner, CreateRunnerBody, Ok, RetryFailedBody, RetryFailedResult, RotatedRunnerToken, Runner, RunnerEdgeBody, RunnerHosting, RunnerHostingBody, RunnerHostingDomainBody, RunnerProxyConfig, RunnerRouteCheck, RunnerHostingDoctor, RunnerHostingDoctorApply, RunnerHostingDoctorApplyBody, RunnerBusy, RunnerQueue, type RunnerBusyItem, type RunnerLoadSettings, RunnerUpdateResult, RestartRunnerBody, RunnerRestartResult, UpdateRunnerNowBody, SetRunnerDirectBody, UpdatePersonalRunnerBody, UpdateRunnerBody } from "@yard/shared/contract";
import { BehindConfigError, behindConfig, diagnoseRoute, directProofMessage, isPrivateHost, PROXY_FLAVORS, sampleHost } from "@yard/shared/protocol";
import { and, count, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { Context } from "hono";
import type { App } from "../app.ts";
import { chat, chatMessage, chatQueue, container, hostedInstance, runner, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { LIVE_STATES, MULTI_DOMAIN_RUNNER_VERSION } from "../lib/hosting.ts";
import { domainStatus, validateDomain } from "../lib/hosting-domains.ts";
import { installCommands, runnerCompose } from "../lib/install-scripts.ts";
import { forgetSetupToken, issueSetupToken, newRunnerToken, readSetupToken } from "../lib/runner-setup.ts";
import { RunnerPromotions } from "../lib/runner-promotion.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { loadPolicyOf } from "../lib/chat/engine.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace, runnerKind, workspaceAccess } from "../lib/workspace-scope.ts";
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
const setupOrg = createRoute({
	method: "get",
	path: "/orgs/{org}/runners/{id}/setup",
	tags,
	summary: "The setup steps of an organization's runner no machine has connected yet, with its setup token (org admins). 409 `runner_set_up` once one has",
	request: { params: OrgParam.extend({ id: z.string() }) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});
const setupOfficial = createRoute({
	method: "get",
	path: "/admin/runners/{id}/setup",
	tags,
	summary: "The setup steps of an official runner no machine has connected yet, with its setup token (instance admins)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});
const rotateOfficial = createRoute({
	method: "post",
	path: "/admin/runners/{id}/rotate-token",
	tags,
	summary: "Give an official runner a new token (instance admins)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(RotatedRunnerToken), ...errorResponses },
});
const patchOrg = createRoute({ method: "patch", path: "/orgs/{org}/runners/{id}", tags, summary: "Change how many agent turns an organization's runner runs at once, and when they wait for its load (org admins)", request: { params: OrgParam.extend({ id: z.string() }), body: jsonBody(UpdateRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const patchAny = createRoute({ method: "patch", path: "/admin/runners/{id}", tags, summary: "Change how many agent turns any runner runs at once, and when they wait for its load (instance admins)", request: { params: z.object({ id: z.string() }), body: jsonBody(UpdateRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const updateOrg = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/update",
	tags,
	summary:
		"Have an online organization runner install the newest build and restart (org admins). While something runs on it, 409 `runner_busy` lists it (`work`, as `/busy` does); with `force` it updates anyway, and the agent turns it cut off carry on by themselves once it is back. With `whenIdle` it answers `{ pending: true }` and the runner installs once nothing runs (runner 0.30.0+; an older one: 409 `runner_update_when_idle_unsupported`).",
	request: { params: OrgParam.extend({ id: z.string() }), body: { content: { "application/json": { schema: UpdateRunnerNowBody } }, required: false } },
	responses: { 200: jsonRes(RunnerUpdateResult), ...errorResponses },
});
const restartOrg = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/restart",
	tags,
	summary: "Restart an online organization runner on the build it has (org admins). While something runs on it, 409 `runner_busy` lists it; with `force` it restarts anyway and the agent turns it cut off carry on once it is back.",
	request: { params: OrgParam.extend({ id: z.string() }), body: { content: { "application/json": { schema: RestartRunnerBody } }, required: false } },
	responses: { 200: jsonRes(RunnerRestartResult), ...errorResponses },
});
const cancelUpdateOrg = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/cancel-update",
	tags,
	summary: "Drop an update that waits for an organization runner to be idle (org admins)",
	request: { params: OrgParam.extend({ id: z.string() }) },
	responses: { 200: jsonRes(Runner), ...errorResponses },
});
const busyOrg = createRoute({
	method: "get",
	path: "/orgs/{org}/runners/{id}/busy",
	tags,
	summary: "What runs on an organization runner now and an update would stop: agent turns, terminals, background work (org admins). Work in workspaces the caller cannot see is only counted.",
	request: { params: OrgParam.extend({ id: z.string() }) },
	responses: { 200: jsonRes(RunnerBusy), ...errorResponses },
});
const updateAny = createRoute({
	method: "post",
	path: "/admin/runners/{id}/update",
	tags,
	summary: "Have any online runner install the newest build and restart (instance admins). `force` and `whenIdle` as for an organization runner.",
	request: { params: z.object({ id: z.string() }), body: { content: { "application/json": { schema: UpdateRunnerNowBody } }, required: false } },
	responses: { 200: jsonRes(RunnerUpdateResult), ...errorResponses },
});
const cancelUpdateAny = createRoute({
	method: "post",
	path: "/admin/runners/{id}/cancel-update",
	tags,
	summary: "Drop an update that waits for any runner to be idle (instance admins)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(Runner), ...errorResponses },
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

const queueOrg = createRoute({ method: "get", path: "/orgs/{org}/runners/{id}/queue", tags, summary: "What runs and waits on an organization's runner, and what failed (org members; only admins see other people's turns)", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(RunnerQueue), ...errorResponses } });
const queueAny = createRoute({ method: "get", path: "/admin/runners/{id}/queue", tags, summary: "What runs and waits on any runner, and what failed (instance admins)", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(RunnerQueue), ...errorResponses } });
const queueMe = createRoute({ method: "get", path: "/me/runners/{id}/queue", tags, summary: "What runs and waits on a personal runner, and what failed", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(RunnerQueue), ...errorResponses } });
const queueWorkspace = createRoute({ method: "get", path: "/workspaces/{ws}/runner-queue", tags, summary: "This workspace's turns on its runner, and how busy the runner is (read only)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(RunnerQueue), ...errorResponses } });
const retryOrg = createRoute({ method: "post", path: "/orgs/{org}/runners/{id}/retry-failed", tags, summary: "Queue every failed project and chat on an organization's runner again (org admins)", request: { params: OrgParam.extend({ id: z.string() }), body: jsonBody(RetryFailedBody) }, responses: { 200: jsonRes(RetryFailedResult), ...errorResponses } });
const retryAny = createRoute({ method: "post", path: "/admin/runners/{id}/retry-failed", tags, summary: "Queue every failed project and chat on any runner again (instance admins)", request: { params: z.object({ id: z.string() }), body: jsonBody(RetryFailedBody) }, responses: { 200: jsonRes(RetryFailedResult), ...errorResponses } });
const retryMe = createRoute({ method: "post", path: "/me/runners/{id}/retry-failed", tags, summary: "Queue every failed project and chat on a personal runner again", request: { params: z.object({ id: z.string() }), body: jsonBody(RetryFailedBody) }, responses: { 200: jsonRes(RetryFailedResult), ...errorResponses } });
const retryWorkspace = createRoute({ method: "post", path: "/workspaces/{ws}/retry-failed", tags, summary: "Queue every failed project and chat of this workspace again", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(RetryFailedResult), ...errorResponses } });

const MeParam = z.object({ id: z.string() });
const meList = createRoute({ method: "get", path: "/me/runners", tags, summary: "The caller's personal runners", responses: { 200: jsonRes(z.object({ runners: z.array(Runner) })), ...errorResponses } });
const meCreate = createRoute({ method: "post", path: "/me/runners", tags, summary: "Register a personal runner: only the caller can put workspaces on it", request: { body: jsonBody(CreateRunnerBody) }, responses: { 200: jsonRes(CreatedRunner), ...errorResponses } });
const meUpdate = createRoute({ method: "patch", path: "/me/runners/{id}", tags, summary: "Change a personal runner: whether others may edit the workspaces on it (they can always view them), and how many agent turns it runs at once", request: { params: MeParam, body: jsonBody(UpdatePersonalRunnerBody) }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const meRemove = createRoute({ method: "delete", path: "/me/runners/{id}", tags, summary: "Remove a personal runner", request: { params: MeParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const meRotate = createRoute({ method: "post", path: "/me/runners/{id}/rotate-token", tags, summary: "Give a personal runner a new token; the old one stops working", request: { params: MeParam }, responses: { 200: jsonRes(RotatedRunnerToken), ...errorResponses } });
const meSetup = createRoute({ method: "get", path: "/me/runners/{id}/setup", tags, summary: "The setup steps of a personal runner no machine has connected yet, with its setup token. 409 `runner_set_up` once one has", request: { params: MeParam }, responses: { 200: jsonRes(CreatedRunner), ...errorResponses } });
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
const meUpdateNow = createRoute({
	method: "post",
	path: "/me/runners/{id}/update",
	tags,
	summary: "Have an online personal runner install the newest build and restart. `force` and `whenIdle`, and the 409 `runner_busy` answer, as for an organization runner.",
	request: { params: MeParam, body: { content: { "application/json": { schema: UpdateRunnerNowBody } }, required: false } },
	responses: { 200: jsonRes(RunnerUpdateResult), ...errorResponses },
});
const meRestart = createRoute({
	method: "post",
	path: "/me/runners/{id}/restart",
	tags,
	summary: "Restart an online personal runner on the build it has. `force` and the 409 `runner_busy` answer as for an organization runner.",
	request: { params: MeParam, body: { content: { "application/json": { schema: RestartRunnerBody } }, required: false } },
	responses: { 200: jsonRes(RunnerRestartResult), ...errorResponses },
});
const meBusy = createRoute({
	method: "get",
	path: "/me/runners/{id}/busy",
	tags,
	summary: "What runs on a personal runner now and an update would stop. Work in workspaces the caller cannot see is only counted.",
	request: { params: MeParam },
	responses: { 200: jsonRes(RunnerBusy), ...errorResponses },
});
const meCancelUpdate = createRoute({ method: "post", path: "/me/runners/{id}/cancel-update", tags, summary: "Drop an update that waits for a personal runner to be idle", request: { params: MeParam }, responses: { 200: jsonRes(Runner), ...errorResponses } });
const meVerifyDirect = createRoute({ method: "post", path: "/me/runners/{id}/direct/verify", tags, summary: "Check now that the personal runner's address answers as this runner", request: { params: MeParam }, responses: { 200: jsonRes(Runner), ...errorResponses } });
// Hosting (docs/hosting.md): the same three for an org's runner, a personal one and an official one, with the permissions of the runner's other settings.
const hostingRoutes = <P extends z.ZodObject>(prefix: string, who: string, params: P) => ({
	get: createRoute({ method: "get", path: `${prefix}/hosting`, tags, summary: `A runner's hosting: settings, its domain's status and DNS records, and its live state (${who})`, request: { params }, responses: { 200: jsonRes(RunnerHosting), ...errorResponses } }),
	put: createRoute({
		method: "put",
		path: `${prefix}/hosting`,
		tags,
		summary: `Turn hosting on or off and configure it: domain, TLS, max apps, free subdomains, hosting-only (${who}). A new domain starts pending until its TXT record is seen`,
		request: { params, body: jsonBody(RunnerHostingBody) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
	proxyConfig: createRoute({
		method: "get",
		path: `${prefix}/hosting/proxy-config`,
		tags,
		summary: `The config to paste into the reverse proxy in front of this runner (Traefik/Coolify, nginx or Caddy), for its verified domains and listen address (${who})`,
		request: { params, query: z.object({ flavor: z.enum(["traefik", "nginx", "caddy"]).default("traefik"), upstream: z.enum(["loopback", "bridge"]).default("loopback") }) },
		responses: { 200: jsonRes(RunnerProxyConfig), ...errorResponses },
	}),
	testRoute: createRoute({
		method: "post",
		path: `${prefix}/hosting/test-route`,
		tags,
		summary: `Test that a sample host under the runner's verified domain reaches it through the proxy in front, and say what is missing: DNS, a router or the certificate (${who})`,
		request: { params },
		responses: { 200: jsonRes(RunnerRouteCheck), ...errorResponses },
	}),
	doctor: createRoute({
		method: "post",
		path: `${prefix}/hosting/doctor`,
		tags,
		summary: `Run the runner's hosting doctor (read only): the deployment mode found, a checklist, and a proposed fix as a diff. Changes nothing (${who}). 409 when the runner is offline or too old`,
		request: { params },
		responses: { 200: jsonRes(RunnerHostingDoctor), ...errorResponses },
	}),
	doctorApply: createRoute({
		method: "post",
		path: `${prefix}/hosting/doctor/apply`,
		tags,
		summary: `Apply the doctor's proposal with this id, and only what it listed; the doctor then runs again with the route test. A proposal that changed since the report is refused (${who}; audited)`,
		request: { params, body: jsonBody(RunnerHostingDoctorApplyBody) },
		responses: { 200: jsonRes(RunnerHostingDoctorApply), ...errorResponses },
	}),
	verify: createRoute({ method: "post", path: `${prefix}/hosting/verify`, tags, summary: `Check the runner's hosting domains (their TXT records) and proxy address now (${who})`, request: { params }, responses: { 200: jsonRes(RunnerHosting), ...errorResponses } }),
	addDomain: createRoute({
		method: "post",
		path: `${prefix}/hosting/domains`,
		tags,
		summary: `Add another domain to a runner's hosting (${who}). It starts pending until its TXT record is seen; the first one becomes the default`,
		request: { params, body: jsonBody(RunnerHostingDomainBody) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
	removeDomain: createRoute({
		method: "delete",
		path: `${prefix}/hosting/domains/{domain}`,
		tags,
		summary: `Give up one of a runner's hosting domains (${who}). Removing the default makes the next verified one the default`,
		request: { params: params.extend({ domain: z.string() }) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
});
const orgHosting = hostingRoutes("/orgs/{org}/runners/{id}", "org admins", OrgParam.extend({ id: z.string() }));
const meHosting = hostingRoutes("/me/runners/{id}", "its owner", z.object({ id: z.string() }));
const adminHosting = hostingRoutes("/admin/runners/{id}", "instance admins, official runners", z.object({ id: z.string() }));
const setEdge = createRoute({
	method: "put",
	path: "/admin/runners/{id}/hosting/edge",
	tags,
	summary: "Make an official runner the public edge, or stop (instance admins). The edge forwards free subdomains to customer runners and runs no apps",
	request: { params: z.object({ id: z.string() }), body: jsonBody(RunnerEdgeBody) },
	responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
});
const vouchDomain = createRoute({
	method: "post",
	path: "/admin/runners/{id}/hosting/domain/vouch",
	tags,
	summary: "Mark an official runner's hosting domain verified without DNS (instance admins; audited)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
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

/** The first runner that takes its turn limit from the API (`runner.setConcurrency`, and a waiting turn started on request). */
export const MIN_CONCURRENCY_VERSION = "0.9.0";
/** Runners from this build on can wait for their work to end before they update (`runner.update` with `whenIdle`). */
export const WHEN_IDLE_VERSION = "0.30.0";
/** The first runner with a load gate (`runner.setLoadPolicy`). */
export const MIN_LOAD_VERSION = "0.12.0";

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
	const promotions = new RunnerPromotions(deps);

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
		kind: runnerKind(row),
		online: links.isOnline(row.id),
		capabilities: links.capabilities(row.id) ?? row.capabilities ?? null,
		version: row.version,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		workspaceCount: await deps.runnerWorkspaceCount(row.id),
		createdAt: row.createdAt.toISOString(),
		setupPending: withDevice && row.setupTokenHash !== null,
		device: withDevice ? await deviceOf(row) : null,
		direct: withDevice && row.directUrl ? { url: row.directUrl, status: row.directStatus ?? "unverified", checkedAt: row.directCheckedAt?.toISOString() ?? null, error: row.directError } : null,
		owner: row.scope === "personal" && row.ownerId ? { id: row.ownerId, name: (await db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId)))[0]?.name ?? "" } : null,
		mine: row.scope === "personal" && !!viewerId && row.ownerId === viewerId,
		othersCanEdit: row.scope === "personal" && row.othersCanEdit,
		agentConcurrency: row.agentConcurrency,
		load: loadPolicyOf(row),
		updatePending: row.updatePending,
		acceptsRemoteRuns: row.acceptsRemoteRuns,
		hosting: {
			enabled: row.hostingEnabled,
			domain: row.hostingDomain,
			domainStatus: row.hostingDomain ? ((await deps.hosting.domains.rowFor(row.id, row.hostingDomain))?.status ?? null) : null,
			publicSubdomains: row.hostingPublicSubdomains,
			edge: row.hostingEdge,
			acceptsWorkspaces: row.acceptsWorkspaces,
		},
		promotion: withDevice ? await promotions.summary(row.id) : null,
		token: withDevice && row.tokenRotatedAt ? { rotatedAt: row.tokenRotatedAt.toISOString(), rotatedBy: row.tokenRotatedBy ? { id: row.tokenRotatedBy, name: (await db.select({ name: user.name }).from(user).where(eq(user.id, row.tokenRotatedBy)))[0]?.name ?? "" } : null } : null,
	});

	/** What a person runs on the machine to (re)connect it with `token`. */
	const instructions = async (row: RunnerRow, token: string, viewerId: string | null = null) => {
		const install = installCommands(env.PUBLIC_API_URL, token);
		return { runner: await toRunner(row, true, viewerId), token, command: `yard runner up --api ${env.PUBLIC_API_URL} --token ${token}`, installCommand: install.sh, installCommandWindows: install.ps1, compose: { url: install.composeUrl, file: runnerCompose(env.PUBLIC_API_URL), env: install.composeEnv } };
	};

	async function register(values: { scope: "official" | "org" | "personal"; orgId: string | null; ownerId?: string; name: string; tier: "standard" | "pro"; createdBy: string }) {
		// A placeholder runner token nobody has: the machine connects with the setup token and is handed the real one.
		const [row] = await db
			.insert(runner)
			.values({ ...values, tokenHash: await sha256Hex(newRunnerToken()) })
			.returning();
		const setup = await issueSetupToken(deps, row!.id);
		return instructions((await db.select().from(runner).where(eq(runner.id, row!.id)))[0]!, setup, values.ownerId ?? null);
	}

	/** The setup steps again, while no machine has connected with the setup token. */
	async function setupAgain(row: RunnerRow, viewerId: string | null = null) {
		const token = await readSetupToken(deps, row);
		if (!token) throw new RequestError(409, "runner_set_up", row.setupTokenHash ? "The setup token can no longer be read. Rotate the token to get a new one." : "This runner has connected already. Rotate its token to set it up on another machine.");
		return instructions(row, token, viewerId);
	}

	/**
	 * A new token, and the old one revoked. An online runner gets the new one over its link first and saves it, so it
	 * stays connected and comes back with it after a restart; only then is the old hash replaced. A runner that is
	 * offline, too old to know the method, or fails to save it is revoked all the same (the admin asked for the old
	 * token to stop working) and dropped; the answer then carries the command to reconnect it, with a new setup token
	 * (the runner is set up again, and its settings show the steps until it has connected).
	 */
	async function rotateToken(row: RunnerRow, by: string, viewerId: string | null = null) {
		const token = newRunnerToken();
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
		if (!delivered) {
			const setup = await issueSetupToken(deps, row.id);
			// The connection was opened with the old token: one that did not take the new one must not outlive it.
			links.disconnect(row.id, "token rotated");
			const [updated] = await db.select().from(runner).where(eq(runner.id, row.id));
			return { ...(await instructions(updated!, setup, viewerId)), delivered, fromEnv };
		}
		const [updated] = await db
			.update(runner)
			.set({ tokenHash: await sha256Hex(token), setupTokenHash: null, tokenRotatedAt: new Date(), tokenRotatedBy: by })
			.where(eq(runner.id, row.id))
			.returning();
		await forgetSetupToken(deps, row.id);
		return { ...(await instructions(updated!, token, viewerId)), delivered, fromEnv };
	}

	/** The build an online runner runs now (its hello), else the last one it reported. */
	const versionOf = (row: RunnerRow): string | null => links.version(row.id) ?? row.version;
	/** Whether the runner can wait for its work to end before it updates (`runner.update` with `whenIdle`). */
	const canWaitForIdle = (row: RunnerRow): boolean => {
		const version = versionOf(row);
		return !!version && compareVersions(version, WHEN_IDLE_VERSION) >= 0;
	};

	/**
	 * What runs on the runner now, as `viewerId` may see it: each hold's workspace, project and chat when they may open
	 * that workspace; the others only counted. An older runner cannot say (`listed` false): its list is empty whatever
	 * runs, and its update refuses while busy as before.
	 */
	async function busyWork(row: RunnerRow, viewerId: string): Promise<z.infer<typeof RunnerBusy>> {
		const info = { whenIdle: canWaitForIdle(row), version: versionOf(row) };
		if (!links.isOnline(row.id)) return { work: [], hidden: 0, listed: false, ...info };
		const found = await links.call(row.id, "runner.busyWork", {}, { timeoutMs: 15_000 }).catch(() => null);
		if (!found) return { work: [], hidden: 0, listed: false, ...info };
		const work: RunnerBusyItem[] = [];
		let hidden = 0;
		const access = new Map<string, Awaited<ReturnType<typeof workspaceAccess>>>();
		for (const hold of found.work) {
			if (!hold.workspaceId) {
				hidden += 1;
				continue;
			}
			if (!access.has(hold.workspaceId)) access.set(hold.workspaceId, await workspaceAccess(db, viewerId, hold.workspaceId));
			const seen = access.get(hold.workspaceId);
			if (!seen) {
				hidden += 1;
				continue;
			}
			const [project] = hold.container ? await db.select({ id: container.id, slug: container.slug, title: container.title }).from(container).where(and(eq(container.workspaceId, hold.workspaceId), eq(container.slug, hold.container), isNull(container.deletedAt))) : [];
			work.push({ kind: hold.kind, workspace: { id: seen.workspace.id, name: seen.workspace.name, slug: seen.workspace.slug }, project: project ?? null, chatId: hold.turnId ? deps.chats.chatOfTurn(hold.turnId) : null, since: hold.since });
		}
		return { work, hidden, listed: true, ...info };
	}

	/**
	 * Asks an online runner to install the newest build and restart. Runners built before this call existed do not know
	 * it. While something runs it refuses with what that is, unless `force`: then the turns running there are marked to
	 * carry on once it is back, whatever their workspace's "carry on interrupted work" says, and it updates anyway. With
	 * `whenIdle` a busy runner keeps the update until its last work ends and answers `{ pending: true }`; one too old for
	 * that is refused before it is asked (an older runner ignores the field and would refuse as busy, or update at once).
	 */
	async function updateRunner(row: RunnerRow, viewerId: string, options: { force?: boolean; whenIdle?: boolean } = {}) {
		const force = options.force === true;
		const whenIdle = !force && options.whenIdle === true;
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This runner is offline. It can be updated once it reconnects.");
		// One that cannot update itself (a Windows build before 0.50.2, a checkout) is told how to, instead of failing on the runner.
		// A Windows build before 0.50.2 is not asked at all: it would refuse as a checkout. A checkout says so itself (below).
		const manual = manualRunnerUpdate({ version: versionOf(row), capabilities: links.capabilities(row.id) ?? row.capabilities }, env.PUBLIC_API_URL);
		if (manual?.kind === "windows-reinstall") throw new RequestError(409, "runner_update_manual", `${manual.text} ${manual.command}`, { command: manual.command });
		if (whenIdle && !canWaitForIdle(row)) throw new RequestError(409, "runner_update_when_idle_unsupported", `This runner (${versionOf(row) ?? "an older build"}) cannot wait until it is idle. Stop and update it, or update it once nothing runs on it.`);
		if (force) deps.chats.markForResume(row.id);
		try {
			// The download happens before the answer.
			const result = await links.call(row.id, "runner.update", force ? { force } : whenIdle ? { whenIdle } : {}, { timeoutMs: 10 * 60_000 });
			const pending = "pending" in result;
			if (pending !== row.updatePending) await db.update(runner).set({ updatePending: pending }).where(eq(runner.id, row.id));
			return result;
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (force) deps.chats.unmarkForResume(row.id);
			if (code === "unknown_method") throw new RequestError(409, "runner_update_unsupported", `This runner (${row.version ?? "an older build"}) predates updates from the app. Run yard update on its machine once; after that it can be updated from here.`);
			if (whenIdle && code === "invalid_params") throw new RequestError(409, "runner_update_when_idle_unsupported", `This runner (${versionOf(row) ?? "an older build"}) cannot wait until it is idle. Stop and update it, or update it once nothing runs on it.`);
			if (code === "runner_busy") throw new RequestError(409, code, (err as Error).message, await busyWork(row, viewerId));
			if (code === "update_unavailable" && manual) throw new RequestError(409, "runner_update_manual", `${manual.text} ${manual.command}`, { command: manual.command });
			if (code && ["up_to_date", "update_unavailable", "update_in_progress"].includes(code)) throw new RequestError(409, code, (err as Error).message);
			throw err;
		}
	}

	/** Asks an online runner to restart on the build it has. Refuses while busy unless `force`, as an update does. */
	async function restartRunner(row: RunnerRow, viewerId: string, force: boolean) {
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This runner is offline. It can be restarted once it reconnects.");
		if (force) deps.chats.markForResume(row.id);
		try {
			return await links.call(row.id, "runner.restart", force ? { force } : {}, { timeoutMs: 30_000 });
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (force) deps.chats.unmarkForResume(row.id);
			if (code === "unknown_method") throw new RequestError(409, "runner_restart_unsupported", `This runner (${row.version ?? "an older build"}) cannot be restarted from the app. Update it once (Update, or yard update on its machine); after that it can.`);
			if (code === "runner_busy") throw new RequestError(409, code, (err as Error).message, await busyWork(row, viewerId));
			if (code && ["restart_unavailable", "update_in_progress"].includes(code)) throw new RequestError(409, code, (err as Error).message);
			throw err;
		}
	}

	/** Drops an update that waits for the runner to be idle. A runner too old to wait has none to drop. */
	async function cancelUpdate(row: RunnerRow): Promise<void> {
		if (links.isOnline(row.id) && canWaitForIdle(row)) await links.call(row.id, "runner.cancelUpdate", {}, { timeoutMs: 15_000 });
		await db.update(runner).set({ updatePending: false }).where(eq(runner.id, row.id));
	}

	// What the runner says about a waiting update. It is kept in memory only, so a runner that drops has none any more;
	// one that still has one says so again as it connects.
	links.on("runner.updatePending", async (runnerId, p) => {
		await db.update(runner).set({ updatePending: p.pending }).where(eq(runner.id, runnerId));
	});
	// The owner changed this runner's local control on its machine: kept with its capabilities, so the Runners page and
	// a refused call can say "Paused by its owner". The API only hears about it; it has no way to change it.
	links.on("runner.control", async (runnerId, state) => {
		links.setControl(runnerId, state);
		const [row] = await db.select({ capabilities: runner.capabilities }).from(runner).where(eq(runner.id, runnerId));
		if (row?.capabilities) await db.update(runner).set({ capabilities: { ...row.capabilities, control: state } }).where(eq(runner.id, runnerId));
	});
	links.onStatus(async (runnerId, online) => {
		if (online) return;
		await db
			.update(runner)
			.set({ updatePending: false })
			.where(and(eq(runner.id, runnerId), eq(runner.updatePending, true)))
			.catch(() => {});
	});

	/**
	 * Saves how many agent turns the runner runs at once and tells an online runner, so turns that were waiting start
	 * right away. The setting also travels with every turn, which covers a runner that was offline or restarted.
	 */
	async function setConcurrency(row: RunnerRow, agentConcurrency: number | null) {
		if (row.version && compareVersions(row.version, MIN_CONCURRENCY_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This runner (${row.version}) is too old to take this setting. Update it to ${MIN_CONCURRENCY_VERSION} or later first.`);
		await db.update(runner).set({ agentConcurrency }).where(eq(runner.id, row.id));
		if (links.isOnline(row.id)) await links.call(row.id, "runner.setConcurrency", { agentConcurrency }, { timeoutMs: 15_000 }).catch((err) => console.error(JSON.stringify({ tag: "runner_concurrency_failed", runnerId: row.id, error: String(err) })));
	}

	/**
	 * Saves the load gate's settings and tells an online runner, so they apply at once. They also travel with every
	 * turn, which covers a runner that was offline or restarted.
	 */
	async function setLoad(row: RunnerRow, patch: Partial<RunnerLoadSettings>) {
		if (row.version && compareVersions(row.version, MIN_LOAD_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This runner (${row.version}) has no load gate. Update it to ${MIN_LOAD_VERSION} or later first.`);
		const next = { ...loadPolicyOf(row), ...patch };
		await db
			.update(runner)
			.set({ cpuThreshold: next.cpuThreshold, memoryThreshold: next.memoryThreshold, loadHysteresis: next.hysteresis, maxQueueWaitMinutes: next.maxQueueWaitMinutes, autoPauseIdleBoxes: next.autoPauseIdleBoxes, busyIdleMinutes: next.busyIdleMinutes })
			.where(eq(runner.id, row.id));
		if (links.isOnline(row.id)) await links.call(row.id, "runner.setLoadPolicy", next, { timeoutMs: 15_000 }).catch((err) => console.error(JSON.stringify({ tag: "runner_load_policy_failed", runnerId: row.id, error: String(err) })));
	}

	/** The settings a PATCH carries: the turn limit and the load gate, each only when sent. */
	async function applySettings(row: RunnerRow, body: { agentConcurrency?: number | null; load?: Partial<RunnerLoadSettings>; acceptsRemoteRuns?: boolean }) {
		if (body.agentConcurrency !== undefined) await setConcurrency(row, body.agentConcurrency);
		if (body.load && Object.keys(body.load).length) await setLoad(row, body.load);
		// Remote runs (docs/runner.md → Remote runs): only who manages the runner turns it on; an edge never runs anything.
		if (body.acceptsRemoteRuns !== undefined) await db.update(runner).set({ acceptsRemoteRuns: body.acceptsRemoteRuns && !row.hostingEdge }).where(eq(runner.id, row.id));
	}

	/**
	 * Turns on a runner: running and waiting (from the chats' live turns), held for an account's AI usage, and failed
	 * (chats whose last turn failed, projects that failed while being created). `workspaceId` narrows it to one.
	 * `onlyOwner` (a member who does not manage the runner): the counts still cover every turn, the entries only theirs.
	 */
	async function queueOf(row: RunnerRow, { workspaceId, onlyOwner }: { workspaceId?: string; onlyOwner?: string } = {}): Promise<z.infer<typeof RunnerQueue>> {
		const host = links.health(row.id)?.host ?? null;
		const memPercent = host?.memUsedBytes != null && host.memTotalBytes ? Math.round((host.memUsedBytes / host.memTotalBytes) * 100) : null;
		const hostOut = host?.load
			? { state: host.load, cpuPercent: host.cpuPercent, memPercent, queueLength: host.queueLength ?? 0, runningTurns: host.runningTurns ?? 0, diskUsedBytes: host.diskUsedBytes ?? null, diskTotalBytes: host.diskTotalBytes ?? null }
			: null;
		const [apps] = await db
			.select({ n: count() })
			.from(hostedInstance)
			.where(and(eq(hostedInstance.runnerId, row.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])));
		const hostedApps = apps?.n ?? 0;
		const spaces = await db
			.select({ id: workspace.id, name: workspace.name })
			.from(workspace)
			.where(and(eq(workspace.runnerId, row.id), workspaceId ? eq(workspace.id, workspaceId) : undefined));
		if (!spaces.length) return { host: hostOut, hostedApps, counts: { running: 0, queued: 0, held: 0, failed: 0 }, entries: [] };
		const wsName = new Map(spaces.map((w) => [w.id, w.name]));
		const ids = spaces.map((w) => w.id);
		const chats = await db.select().from(chat).where(and(inArray(chat.workspaceId, ids), isNull(chat.closedAt)));
		// Chats with a message waiting for its account's AI usage, since when.
		const heldSince = new Map<string, Date>();
		const heldRows = await db.select({ chatId: chatQueue.chatId, at: chatQueue.createdAt }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(and(inArray(chat.workspaceId, ids), isNotNull(chatQueue.heldBy))).orderBy(chatQueue.createdAt);
		for (const r of heldRows) if (!heldSince.has(r.chatId)) heldSince.set(r.chatId, r.at);
		const ctrs = await db.select({ id: container.id, slug: container.slug, title: container.title, workspaceId: container.workspaceId, status: container.status, agentState: container.agentState, error: container.error, createdBy: container.createdBy, updatedAt: container.updatedAt, deletedAt: container.deletedAt }).from(container).where(and(inArray(container.workspaceId, ids), isNull(container.deletedAt)));
		const ctrOf = new Map(ctrs.map((x) => [x.id, x]));
		const owners = new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ["", ...new Set(chats.map((c) => c.userId).filter((x): x is string => !!x))]))).map((u) => [u.id, u.name]));
		const entries: z.infer<typeof RunnerQueue>["entries"] = [];
		const base = (c: typeof chat.$inferSelect) => {
			const ctr = c.containerId ? ctrOf.get(c.containerId) : undefined;
			return { chatId: c.id, workspace: { id: c.workspaceId, name: wsName.get(c.workspaceId) ?? "" }, container: ctr ? { id: ctr.id, slug: ctr.slug, title: ctr.title } : null, owner: c.userId ? { id: c.userId, name: owners.get(c.userId) ?? "Someone" } : null };
		};
		for (const c of chats) {
			if (c.containerId && !ctrOf.has(c.containerId)) continue;
			const live = deps.chats.liveState(c.id);
			if (live) entries.push({ ...base(c), state: live.state, reason: live.reason, position: live.position, mode: live.mode, error: null, since: live.since.toISOString() });
			else if (heldSince.has(c.id)) entries.push({ ...base(c), state: "held", reason: "usage", position: null, mode: null, error: null, since: heldSince.get(c.id)?.toISOString() ?? null });
			else if (c.status === "error") {
				const [last] = await db.select({ meta: chatMessage.meta, at: chatMessage.createdAt }).from(chatMessage).where(and(eq(chatMessage.chatId, c.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
				entries.push({ ...base(c), state: "failed", reason: null, position: null, mode: last?.meta?.mode ?? null, error: last?.meta?.error?.message ?? null, since: last?.at.toISOString() ?? null });
			}
		}
		for (const x of ctrs) {
			if (x.status !== "creating" || x.agentState !== "error") continue;
			entries.push({ chatId: null, workspace: { id: x.workspaceId, name: wsName.get(x.workspaceId) ?? "" }, container: { id: x.id, slug: x.slug, title: x.title }, owner: null, state: "failed", reason: null, position: null, mode: null, error: x.error, since: x.updatedAt.toISOString() });
		}
		const rank = { running: 0, queued: 1, held: 2, failed: 3 } as const;
		entries.sort((a, b) => rank[a.state] - rank[b.state] || (a.position ?? 0) - (b.position ?? 0) || (a.since ?? "").localeCompare(b.since ?? ""));
		const counts = { running: 0, queued: 0, held: 0, failed: 0 };
		for (const e of entries) counts[e.state] += 1;
		return { host: hostOut, hostedApps, counts, entries: onlyOwner ? entries.filter((e) => e.owner?.id === onlyOwner) : entries };
	}

	/**
	 * Queues every failed chat and project on the runner again (or in one of its workspaces). They run in queue order
	 * like any turn, so this cannot overload the runner. A chat runs again as its owner, on their agent account.
	 */
	async function retryFailed(row: RunnerRow, actor: { id: string; name: string; email: string }, workspaceId?: string): Promise<z.infer<typeof RetryFailedResult>> {
		const spaces = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, row.id), workspaceId ? eq(workspace.id, workspaceId) : undefined));
		const ids = spaces.map((w) => w.id);
		let chats = 0;
		let projects = 0;
		for (const c of await deps.chats.failedChats(ids)) {
			const [owner] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, c.userId!));
			if (!owner) continue;
			await deps.chats.retry(c, owner).then(
				() => chats++,
				(err) => console.warn(JSON.stringify({ tag: "retry_failed_skipped", chatId: c.id, error: String(err instanceof Error ? err.message : err) })),
			);
		}
		if (ids.length) {
			for (const x of await db.select().from(container).where(and(inArray(container.workspaceId, ids), eq(container.status, "creating"), eq(container.agentState, "error"), isNull(container.deletedAt)))) {
				const [creator] = x.createdBy ? await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, x.createdBy)) : [];
				await deps.containers.retry(x, creator ?? actor).then(
					() => projects++,
					(err) => console.warn(JSON.stringify({ tag: "retry_failed_skipped", containerId: x.id, error: String(err instanceof Error ? err.message : err) })),
				);
			}
		}
		return { chats, projects };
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
		if (clash) throw new RequestError(409, "name_taken", "You already have a runner with this name.");
		return c.json(await register({ scope: "personal", orgId: null, ownerId: auth.user.id, name, tier: "standard", createdBy: auth.user.id }), 200);
	});

	v1.openapi(meUpdate, async (c) => {
		const { row, me } = await myRunner(c, c.req.valid("param").id);
		const { othersCanEdit, agentConcurrency, load, acceptsRemoteRuns } = c.req.valid("json");
		await applySettings(row, { agentConcurrency, load, acceptsRemoteRuns });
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

	// ---- hosting ----

	/** A proxy-mode origin: `host:port` or `https://host:port`, as an https origin; never Yard's own. */
	const publicOrigin = (raw: string): string => {
		let url: URL;
		try {
			url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
		} catch {
			throw new RequestError(400, "invalid_request", "Not an address. Use 203.0.113.7:443 or runner-1.example.com:8443.");
		}
		if (url.protocol !== "https:") throw new RequestError(400, "invalid_request", "The edge reaches a runner over https only.");
		if (url.pathname !== "/" || url.search || url.hash || url.username) throw new RequestError(400, "invalid_request", "Only the host and port, without a path.");
		const host = url.hostname.replace(/^\[|\]$/g, "");
		const internal = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) || host === "localhost" || host === "::1" || /^f[cd]/i.test(host) || /^fe80:/i.test(host);
		if (internal && env.NODE_ENV === "production") throw new RequestError(400, "invalid_request", "The edge reaches a runner on a public address, not a private or loopback one.");
		if ([env.PUBLIC_API_URL, env.PUBLIC_WEB_URL].some((o) => new URL(o).host === url.host)) throw new RequestError(400, "invalid_request", "That is the app's own address.");
		return url.origin;
	};

	/** The runner answers at its proxy-mode origin as itself: a fresh nonce signed with its device key, like a direct address. */
	const verifyOrigin = async (row: RunnerRow): Promise<void> => {
		if (!row.hostingPublicOrigin) return;
		let status: "ok" | "unreachable" = "unreachable";
		let error: string | null = null;
		try {
			if (!row.devicePublicKey) throw new Error("the runner is not pinned to a machine");
			const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
			// The origin's certificate is the proxy's own (self-signed): the edge pins it, and the device key proves who answers.
			const res = await fetch(`${row.hostingPublicOrigin}/.well-known/yard-runner?nonce=${nonce}`, { signal: AbortSignal.timeout(5_000), tls: { rejectUnauthorized: false } } as RequestInit);
			if (!res.ok) throw new Error(`answered ${res.status}`);
			const body = (await res.json()) as { runnerId?: string; signature?: string };
			if (body.runnerId !== row.id || !body.signature) throw new Error("answered as another runner");
			const key = await crypto.subtle.importKey("raw", Buffer.from(row.devicePublicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			if (!(await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(body.signature, "base64"), new TextEncoder().encode(directProofMessage(nonce))))) throw new Error("the signature is not this runner's");
			status = "ok";
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		await db.update(runner).set({ hostingPublicStatus: status, hostingPublicCheckedAt: new Date(), hostingPublicError: error }).where(eq(runner.id, row.id));
		deps.hosting.scheduleEdgeSync();
	};

	const hostingOf = async (id: string): Promise<z.infer<typeof RunnerHosting>> => {
		const [row] = await db.select().from(runner).where(eq(runner.id, id));
		const all = await deps.hosting.domainRows(row!.id);
		const d = all.find((x) => x.domain === row!.hostingDomain) ?? null;
		return {
			enabled: row!.hostingEnabled,
			supported: deps.hosting.supported(row!),
			domain: d ? domainStatus(d) : null,
			domains: [...(d ? [d] : []), ...all.filter((x) => x.id !== d?.id)].map((x) => domainStatus(x)),
			tls: row!.hostingTls,
			maxApps: row!.hostingMaxApps,
			maxAppsPerOrg: row!.hostingMaxAppsPerOrg,
			listen: row!.hostingListen,
			publicSubdomains: row!.hostingPublicSubdomains,
			publicMode: row!.hostingPublicMode,
			publicOrigin: row!.hostingPublicOrigin,
			publicOriginStatus: row!.hostingPublicOrigin ? (row!.hostingPublicStatus ?? "unverified") : null,
			publicOriginError: row!.hostingPublicError,
			acceptsWorkspaces: row!.acceptsWorkspaces,
			edge: row!.hostingEdge,
			edgeDomain: await deps.hosting.edgeDomain(),
			state: deps.hosting.state(row!.id),
		};
	};

	/** The proxy config for a runner's verified domains, from its saved settings and its reported state: no round trip to the runner. */
	const proxyConfigOf = async (id: string, flavor: (typeof PROXY_FLAVORS)[number], which: "loopback" | "bridge"): Promise<z.infer<typeof RunnerProxyConfig>> => {
		const h = await hostingOf(id);
		const [row] = await db.select({ name: runner.name }).from(runner).where(eq(runner.id, id));
		const domains = h.domains.filter((d) => d.status === "verified").map((d) => d.domain);
		const behind = h.state?.behindProxy ?? null;
		const upstream = which === "bridge" && behind?.bridgeUpstream ? behind.bridgeUpstream : (behind?.upstream ?? h.state?.listen ?? h.listen ?? null);
		const base = { flavor, path: null, upstream, domains, bridgeUpstream: behind?.bridgeUpstream ?? null, needsDns01: h.tls === "http01" };
		const fail = (error: string) => ({ ...base, text: "", error });
		if (domains.length === 0) return fail("Verify a domain first: the config is written for your verified domains.");
		if (!upstream) return fail("The runner has not said where it listens yet. Turn hosting on and wait for it to connect.");
		try {
			const made = behindConfig(flavor, domains.map((domain) => ({ domain, upstream })), row?.name ?? id);
			return { ...base, path: made.path, text: made.text, error: null };
		} catch (err) {
			if (err instanceof BehindConfigError) return fail(err.message);
			throw err;
		}
	};

	/** "Test route": one request to a sample host of the default verified domain, as a visitor would make it. */
	const testRouteOf = async (id: string): Promise<z.infer<typeof RunnerRouteCheck>> => {
		const h = await hostingOf(id);
		const domain = h.domains.find((d) => d.status === "verified")?.domain ?? null;
		if (!domain) return { ok: false, cause: "no-domain", host: null, message: "There is no verified domain to test yet.", fix: "Verify a domain first." };
		const host = sampleHost(domain);
		let addresses: string[] = [];
		try {
			const { lookup } = await import("node:dns/promises");
			addresses = (await lookup(host, { all: true })).map((a) => a.address);
		} catch {
			addresses = [];
		}
		// The API never makes a request to an internal address, whatever a domain's record says.
		if (addresses.some((a) => isPrivateHost(a))) return { ok: false, cause: "private", host, message: `${host} resolves to a private address (${addresses.join(", ")}), which Yard cannot reach from the internet.`, fix: "Run `yard runner hosting doctor` on the machine to test it from there." };
		let response: { status: number; body: string } | { error: string };
		if (addresses.length === 0) response = { error: "no address" };
		else {
			try {
				const res = await fetch(`https://${host}/.well-known/yard-runner`, { signal: AbortSignal.timeout(6_000), redirect: "manual" });
				response = { status: res.status, body: (await res.text()).slice(0, 500) };
			} catch (err) {
				const e = err as { code?: string; message?: string };
				response = { error: `${e.code ?? ""} ${e.message ?? String(err)}`.trim() };
			}
		}
		const d = diagnoseRoute(domain, { addresses, response });
		return { ok: d.ok, cause: d.cause, host, message: d.message, fix: d.fix };
	};

	/** One hosting-doctor call to a runner: offline or too old to know the method is a 409 with the usual wording. */
	const doctorCall = async <M extends "hosting.doctor" | "hosting.doctor.apply">(row: RunnerRow, method: M, params: Parameters<typeof links.call<M>>[2]) => {
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This runner is offline: the doctor runs on the runner itself. Start it, then run the check again.");
		try {
			return await links.call(row.id, method, params, { timeoutMs: 60_000 });
		} catch (err) {
			if (/unknown method|not supported|no such method/i.test(String(err))) throw new RequestError(409, "runner_update_required", `This runner (${row.version ?? "an older build"}) has no hosting doctor yet. Update it (yard update) first.`);
			throw err;
		}
	};

	/** Saves a runner's hosting settings, claims its domain, checks a proxy address, and tells the runner. */
	const applyHosting = async (row: RunnerRow, body: z.infer<typeof RunnerHostingBody>) => {
		if (body.maxAppsPerOrg !== undefined && body.maxAppsPerOrg !== null && row.scope !== "official") throw new RequestError(400, "invalid_request", "A cap per organization is for official runners only.");
		if (body.enabled && links.isOnline(row.id) && deps.hosting.supported(row) === false) throw new RequestError(409, "runner_update_required", `This runner (${row.version ?? "an older build"}) cannot host apps yet. Update it (yard update) first.`);
		if (body.publicSubdomains && row.hostingEdge) throw new RequestError(409, "invalid_request", "The edge gives out free subdomains; it does not take one.");
		let domain = row.hostingDomain;
		if (body.domain !== undefined) {
			domain = body.domain ? validateDomain(env, body.domain, row.hostingEdge ? null : await deps.hosting.edgeDomain({ online: false })) : null;
			if (domain) await deps.hosting.domains.claim(row, domain);
		}
		const proxy = body.publicSubdomains && body.publicMode === "proxy";
		const origin = body.publicOrigin === undefined ? row.hostingPublicOrigin : body.publicOrigin ? publicOrigin(body.publicOrigin) : null;
		if (proxy && !origin) throw new RequestError(400, "invalid_request", "Proxy mode needs the address the edge reaches this runner at.");
		const originChanged = origin !== row.hostingPublicOrigin;
		const [saved] = await db
			.update(runner)
			.set({
				hostingEnabled: body.enabled,
				hostingDomain: domain,
				hostingTls: body.tls,
				...(body.maxApps !== undefined ? { hostingMaxApps: body.maxApps } : {}),
				...(body.maxAppsPerOrg !== undefined ? { hostingMaxAppsPerOrg: body.maxAppsPerOrg } : {}),
				...(body.listen !== undefined ? { hostingListen: body.listen || null } : {}),
				hostingPublicSubdomains: body.publicSubdomains,
				hostingPublicMode: body.publicMode,
				hostingPublicOrigin: origin,
				...(originChanged ? { hostingPublicStatus: origin ? ("unverified" as const) : null, hostingPublicCheckedAt: null, hostingPublicError: null } : {}),
				acceptsWorkspaces: row.hostingEdge ? false : body.acceptsWorkspaces,
			})
			.where(eq(runner.id, row.id))
			.returning();
		// The hosting proxy must be up before the origin can answer: configure first, then check.
		await deps.hosting.configure(row.id).catch((err) => console.error(JSON.stringify({ tag: "hosting_configure_failed", runnerId: row.id, error: String(err) })));
		if (proxy && origin && (originChanged || saved!.hostingPublicStatus !== "ok")) await verifyOrigin(saved!);
		deps.hosting.scheduleEdgeSync();
	};

	/** Adds a domain to a runner's hosting: the first becomes its default, a later one is served beside it once verified. */
	const addHostingDomain = async (row: RunnerRow, raw: string) => {
		if (row.hostingDomain && !deps.hosting.multiDomain(row)) throw new RequestError(409, "runner_update_required", `This runner (${links.version(row.id) ?? row.version}) serves apps under one domain only. Update it to ${MULTI_DOMAIN_RUNNER_VERSION} or later (yard update) to add another.`);
		const domain = validateDomain(env, raw, row.hostingEdge ? null : await deps.hosting.edgeDomain({ online: false }));
		await deps.hosting.domains.claim(row, domain);
		if (!row.hostingDomain) await db.update(runner).set({ hostingDomain: domain }).where(eq(runner.id, row.id));
	};

	/** Gives a domain up. The default's place goes to the next one that serves, else to the next claimed, else to none. */
	const removeHostingDomain = async (row: RunnerRow, raw: string) => {
		const domain = raw.trim().toLowerCase();
		const d = await deps.hosting.domains.rowFor(row.id, domain);
		if (!d) throw new RequestError(404, "domain_not_found", "This runner has no such domain.");
		if (row.hostingDomain === domain) {
			const rest = (await deps.hosting.domainRows(row.id)).filter((x) => x.id !== d.id);
			const next = rest.find((x) => x.status === "verified") ?? rest.find((x) => x.status === "pending") ?? null;
			await db.update(runner).set({ hostingDomain: next?.domain ?? null }).where(eq(runner.id, row.id));
		}
		await deps.hosting.domains.remove(d);
		await deps.hosting.configure(row.id).catch((err) => console.error(JSON.stringify({ tag: "hosting_configure_failed", runnerId: row.id, error: String(err) })));
	};

	const checkHosting = async (row: RunnerRow) => {
		const claimed = await deps.hosting.domainRows(row.id);
		if (!row.hostingDomain && claimed.length === 0 && !row.hostingPublicOrigin) throw new RequestError(409, "no_domain", "This runner has no hosting domain to check.");
		// The default whatever its state (a verified one is checked again), and every other that is not verified yet.
		for (const d of claimed) if (d.domain === row.hostingDomain || d.status !== "verified") await deps.hosting.domains.verify(d, { manual: true });
		if (row.hostingPublicOrigin && row.hostingPublicSubdomains && row.hostingPublicMode === "proxy") await verifyOrigin(row);
	};

	v1.openapi(orgHosting.get, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await hostingOf((await orgRunner(c, orgRef, id)).id), 200);
	});
	v1.openapi(orgHosting.proxyConfig, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf((await orgRunner(c, orgRef, id)).id, q.flavor, q.upstream), 200);
	});
	v1.openapi(meHosting.proxyConfig, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf(row.id, q.flavor, q.upstream), 200);
	});
	v1.openapi(adminHosting.proxyConfig, async (c) => {
		requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf(row.id, q.flavor, q.upstream), 200);
	});
	v1.openapi(orgHosting.testRoute, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await testRouteOf((await orgRunner(c, orgRef, id)).id), 200);
	});
	v1.openapi(meHosting.testRoute, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await testRouteOf(row.id), 200);
	});
	v1.openapi(adminHosting.testRoute, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await testRouteOf((await officialRunner((c.req.valid("param") as { id: string }).id)).id), 200);
	});
	v1.openapi(orgHosting.doctor, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await doctorCall(await orgRunner(c, orgRef, id), "hosting.doctor", {}), 200);
	});
	v1.openapi(meHosting.doctor, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await doctorCall(row, "hosting.doctor", {}), 200);
	});
	v1.openapi(adminHosting.doctor, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await doctorCall(await officialRunner((c.req.valid("param") as { id: string }).id), "hosting.doctor", {}), 200);
	});
	const applyDoctor = async (c: Parameters<typeof requireAuth>[0], row: RunnerRow, proposalId: string) => {
		const result = await doctorCall(row, "hosting.doctor.apply", { proposalId });
		await audit(deps, c, { actorId: requireAuth(c).user.id, action: "hosting.doctor_apply", targetKind: "runner", targetId: row.id, payload: { proposalId, applied: result.applied } });
		return result;
	};
	v1.openapi(orgHosting.doctorApply, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await applyDoctor(c, await orgRunner(c, orgRef, id), c.req.valid("json").proposalId), 200);
	});
	v1.openapi(meHosting.doctorApply, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await applyDoctor(c, row, c.req.valid("json").proposalId), 200);
	});
	v1.openapi(adminHosting.doctorApply, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await applyDoctor(c, await officialRunner((c.req.valid("param") as { id: string }).id), c.req.valid("json").proposalId), 200);
	});
	v1.openapi(orgHosting.put, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await applyHosting(row, c.req.valid("json"));
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.verify, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.addDomain, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await addHostingDomain(row, c.req.valid("json").domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.removeDomain, async (c) => {
		const { org: orgRef, id, domain } = c.req.valid("param") as { org: string; id: string; domain: string };
		const row = await orgRunner(c, orgRef, id);
		await removeHostingDomain(row, domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.addDomain, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await addHostingDomain(row, c.req.valid("json").domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.removeDomain, async (c) => {
		const { id, domain } = c.req.valid("param") as { id: string; domain: string };
		const { row } = await myRunner(c, id);
		await removeHostingDomain(row, domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.get, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.put, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await applyHosting(row, c.req.valid("json"));
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.verify, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});

	const officialRunner = async (id: string) => {
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.scope, "official")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return row;
	};
	/** The edge runs no apps: an official runner that hosts some stops them first. */
	const assertNoApps = async (row: RunnerRow) => {
		const [live] = await db.select({ n: count() }).from(hostedInstance).where(and(eq(hostedInstance.runnerId, row.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])));
		if ((live?.n ?? 0) > 0) throw new RequestError(409, "edge_has_apps", `${row.name} runs ${live!.n} app${live!.n === 1 ? "" : "s"}. The edge runs none: stop them (or turn hosting off) first.`);
	};
	v1.openapi(adminHosting.get, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await hostingOf((await officialRunner((c.req.valid("param") as { id: string }).id)).id), 200);
	});
	v1.openapi(adminHosting.put, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const body = c.req.valid("json");
		await applyHosting(row, body);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting", targetKind: "runner", targetId: row.id, payload: { enabled: body.enabled, domain: body.domain ?? null, tls: body.tls } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.verify, async (c) => {
		requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.addDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const { domain } = c.req.valid("json");
		await addHostingDomain(row, domain);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting_domain_added", targetKind: "runner", targetId: row.id, payload: { domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.removeDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id, domain } = c.req.valid("param") as { id: string; domain: string };
		const row = await officialRunner(id);
		await removeHostingDomain(row, domain);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting_domain_removed", targetKind: "runner", targetId: row.id, payload: { domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(vouchDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner(c.req.valid("param").id);
		if (!row.hostingDomain) throw new RequestError(409, "no_domain", "This runner has no hosting domain.");
		const d = (await deps.hosting.domains.rowFor(row.id, row.hostingDomain)) ?? (await deps.hosting.domains.claim(row, row.hostingDomain));
		await deps.hosting.domains.markVerified(d);
		await audit(deps, c, { actorId: auth.user.id, action: "hosting.domain_vouched", targetKind: "runner", targetId: row.id, payload: { domain: d.domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(setEdge, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner(c.req.valid("param").id);
		const { edge } = c.req.valid("json");
		if (edge) {
			const other = await deps.hosting.edgeRow();
			if (other && other.id !== row.id) throw new RequestError(409, "edge_exists", `${other.name} is the public edge already. One edge per instance.`);
			await assertNoApps(row);
		}
		// The edge forwards only: hosting on, no workspaces, no free subdomain of its own. Off again, hosting is off until an admin turns it on (official hosting).
		await db.update(runner).set({ hostingEdge: edge, hostingEnabled: edge, acceptsWorkspaces: edge ? false : row.acceptsWorkspaces, hostingPublicSubdomains: false }).where(eq(runner.id, row.id));
		await audit(deps, c, { actorId: auth.user.id, action: edge ? "hosting.edge_on" : "hosting.edge_off", targetKind: "runner", targetId: row.id });
		await deps.hosting.configure(row.id).catch(() => null);
		// Every runner with free subdomains learns where (or that there is no edge any more).
		for (const r of await db.select({ id: runner.id }).from(runner).where(eq(runner.hostingPublicSubdomains, true))) await deps.hosting.configure(r.id).catch(() => null);
		return c.json(await hostingOf(row.id), 200);
	});

	v1.openapi(createOfficial, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { name, tier } = c.req.valid("json");
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "official"), eq(runner.name, name)));
		if (clash) throw new RequestError(409, "name_taken", "An official runner with this name already exists.");
		return c.json(await register({ scope: "official", orgId: null, name, tier, createdBy: auth.user.id }), 200);
	});
}

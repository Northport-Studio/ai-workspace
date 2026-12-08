import { createRoute, z } from "@hono/zod-openapi";
import { CreatedRunner, CreateRunnerBody, Ok, RestartRunnerBody, RetryFailedBody, RetryFailedResult, RotatedRunnerToken, Runner, RunnerBusy, RunnerQueue, RunnerRestartResult, RunnerUpdateResult, SetRunnerDirectBody, UpdatePersonalRunnerBody, UpdateRunnerBody, UpdateRunnerNowBody } from "@yard/shared/contract";
import { errorResponses, jsonBody, jsonRes } from "../../lib/openapi.ts";

/** The runner routes' OpenAPI definitions, registered in `../runners.ts` (hosting's in `hosting.ts`). */

export const tags = ["runners"];
export const OrgParam = z.object({ org: z.string() });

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
		"Have an online organization runner install the newest build and restart (org admins). While something runs on it, 409 `runner_busy` lists it (`work`, as `/busy` does); with `force` it updates anyway, and the agent turns it cut off carry on by themselves once it is back. With `whenIdle` it answers `{ pending: true }` and the runner installs once nothing runs.",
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
export const createOfficial = createRoute({
	method: "post",
	path: "/admin/runners",
	tags,
	summary: "Register an official runner (instance admins)",
	request: { body: jsonBody(CreateRunnerBody.extend({ tier: z.enum(["standard", "pro"]).default("standard") })) },
	responses: { 200: jsonRes(CreatedRunner), ...errorResponses },
});

export { busyOrg, cancelUpdateAny, cancelUpdateOrg, clearDirect, create, deviceRoute, list, meBusy, meCancelUpdate, meClearDirect, meCreate, meDevice, meList, meRemove, meRestart, meRotate, meSetDirect, meSetup, meUpdate, meUpdateNow, meVerifyDirect, patchAny, patchOrg, queueAny, queueMe, queueOrg, queueWorkspace, remove, restartOrg, retryAny, retryMe, retryOrg, retryWorkspace, rotate, rotateOfficial, setDirect, setupOfficial, setupOrg, updateAny, updateOrg, verifyDirect };

import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound } from "@yard/shared";
import { CreateCronMonitorBody, CronExecutionList, CronMonitor, CronMonitorList, CronPingBody, CronPingList, Ok, PatchCronMonitorBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "@yard/api/app.ts";
import { cronMonitor } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { registerMonitorSourceRoutes } from "./monitors-sources.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";
import { clientIp } from "@yard/api/middleware/auth.ts";

const tags = ["monitors"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const TokenParam = z.object({ token: z.string().min(16).max(128) });
const PingAnswer = z.object({ ok: z.literal(true) }).meta({ id: "CronPingAccepted" });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/cron", tags, summary: "The workspace's cron monitors with their recent executions", request: { params: WsParam }, responses: { 200: jsonRes(CronMonitorList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/monitors/cron", tags, summary: "Create a cron monitor; the answer has its ping URL", request: { params: WsParam, body: jsonBody(CreateCronMonitorBody) }, responses: { 200: jsonRes(CronMonitor), ...errorResponses } });
const get = createRoute({ method: "get", path: "/monitors/cron/{id}", tags, summary: "One cron monitor", request: { params: IdParam }, responses: { 200: jsonRes(CronMonitor), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/monitors/cron/{id}", tags, summary: "Change a cron monitor's schedule, grace, runtime limit or alerts", request: { params: IdParam, body: jsonBody(PatchCronMonitorBody) }, responses: { 200: jsonRes(CronMonitor), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/monitors/cron/{id}", tags, summary: "Delete a cron monitor and its history", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const turnOn = createRoute({ method: "post", path: "/monitors/cron/{id}/turn-on", tags, summary: "Turn a draft cron monitor on: from now it has a ping URL and expects its job on schedule", request: { params: IdParam }, responses: { 200: jsonRes(CronMonitor), ...errorResponses } });
const pings = createRoute({ method: "get", path: "/monitors/cron/{id}/pings", tags, summary: "The pings a cron monitor received, newest first", request: { params: IdParam }, responses: { 200: jsonRes(CronPingList), ...errorResponses } });
const executions = createRoute({ method: "get", path: "/monitors/cron/{id}/executions", tags, summary: "Executions (a start paired with its end), newest first", request: { params: IdParam }, responses: { 200: jsonRes(CronExecutionList), ...errorResponses } });

/** Public: a job pings its monitor. The token is the credential; an optional JSON body carries `durationMs` and `payload`. */
const pingRoutes = (["", "/start", "/fail"] as const).flatMap((suffix) =>
	(["get", "post"] as const).map((method) => ({
		suffix,
		route: createRoute({
			method,
			path: `/ping/{token}${suffix}`,
			tags,
			summary: suffix === "/start" ? "A job started (pairs with the next success or fail ping)" : suffix === "/fail" ? "A job failed" : "A job succeeded",
			request: { params: TokenParam },
			responses: { 200: jsonRes(PingAnswer), ...errorResponses },
		}),
	})),
);

/** Per token and per address: a job pings a few times a minute at most. */
const PING_LIMIT = { max: 60, windowMs: 60_000 };
const PING_IP_LIMIT = { max: 600, windowMs: 60_000 };

async function pingBody(c: Context<AppEnv>): Promise<z.infer<typeof CronPingBody>> {
	if (c.req.method !== "POST") return {};
	const text = (await c.req.text().catch(() => "")).slice(0, 20_000);
	if (!text.trim()) return {};
	try {
		const parsed = CronPingBody.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : { payload: text.slice(0, 10_000) };
	} catch {
		// Not JSON: kept as the ping's payload (a log tail, say).
		return { payload: text.slice(0, 10_000) };
	}
}

export default function registerMonitorCronRoutes(v1: App, deps: AppDeps): void {
	const cron = () => deps.monitors.cron;

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ monitors: await cron().list(scope.workspace.id, canEditWorkspace(scope.role)) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const row = await cron().create({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), scope.auth.user.id);
		return c.json(await cron().detail(row, true), 200);
	});

	v1.openapi(get, async (c) => {
		const { row, canEdit } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "view", "cron_not_found");
		return c.json(await cron().detail(row, canEdit), 200);
	});

	v1.openapi(patch, async (c) => {
		const { row } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "edit", "cron_not_found");
		return c.json(await cron().detail(await cron().update(row, c.req.valid("json")), true), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "edit", "cron_not_found");
		await cron().remove(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(turnOn, async (c) => {
		const { row } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "edit", "cron_not_found");
		return c.json(await cron().detail(await cron().turnOn(row), true), 200);
	});

	registerMonitorSourceRoutes(v1, deps, { kind: "cron", table: cronMonitor, path: "/monitors/cron/{id}", missing: "cron_not_found" });

	v1.openapi(pings, async (c) => {
		const { row } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "view", "cron_not_found");
		return c.json({ pings: await cron().pings(row.id) }, 200);
	});

	v1.openapi(executions, async (c) => {
		const { row } = await requireMonitorRow(c, cronMonitor, c.req.valid("param").id, "view", "cron_not_found");
		return c.json({ executions: await cron().executions(row.id) }, 200);
	});

	for (const { suffix, route } of pingRoutes) {
		v1.openapi(route, async (c) => {
			const { token } = c.req.valid("param") as { token: string };
			const ip = clientIp(c);
			await deps.limiter.hit(`cron-ping:${token.slice(0, 16)}`, PING_LIMIT);
			await deps.limiter.hit(`cron-ping-ip:${ip}`, PING_IP_LIMIT);
			const body = await pingBody(c);
			const kind = suffix === "/start" ? "start" : suffix === "/fail" ? "fail" : "success";
			const recorded = await cron().recordPing(token, { kind, durationMs: body.durationMs, payload: body.payload, sourceIp: ip === "unknown" ? null : ip });
			if (!recorded) throw notFound("cron_not_found");
			return c.json({ ok: true as const }, 200);
		});
	}
}

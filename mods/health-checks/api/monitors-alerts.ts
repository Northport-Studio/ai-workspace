import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AlertChannel, AlertChannelList, CreateAlertChannelBody, MonitorAlertList, MonitorSettings, Ok, PatchAlertChannelBody } from "@yard/shared/contract";
import { asc, eq } from "drizzle-orm";
import type { App } from "@yard/api/app.ts";
import { monitorAlertChannel, monitorSettings } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { alertSecretName, detectChannelKind } from "@yard/api/lib/monitors/alerts.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { deleteCustomerSecret, putCustomerSecret, secretNotSealed } from "@yard/api/lib/vault.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["monitors"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const TestResult = z.object({ ok: z.boolean(), error: z.string().nullable() }).meta({ id: "AlertChannelTestResult" });

const listChannels = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/alert-channels", tags, summary: "Where the workspace's monitor alerts go besides in-app notifications", request: { params: WsParam }, responses: { 200: jsonRes(AlertChannelList), ...errorResponses } });
const createChannel = createRoute({ method: "post", path: "/workspaces/{ws}/monitors/alert-channels", tags, summary: "Add an email address or a webhook (Slack and Discord are detected from the URL)", request: { params: WsParam, body: jsonBody(CreateAlertChannelBody) }, responses: { 200: jsonRes(AlertChannel), ...errorResponses } });
const patchChannel = createRoute({ method: "patch", path: "/monitors/alert-channels/{id}", tags, summary: "Rename an alert channel or turn it off", request: { params: IdParam, body: jsonBody(PatchAlertChannelBody) }, responses: { 200: jsonRes(AlertChannel), ...errorResponses } });
const deleteChannel = createRoute({ method: "delete", path: "/monitors/alert-channels/{id}", tags, summary: "Remove an alert channel", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const testChannel = createRoute({ method: "post", path: "/monitors/alert-channels/{id}/test", tags, summary: "Send a test alert to one channel", request: { params: IdParam }, responses: { 200: jsonRes(TestResult), ...errorResponses } });
const listAlerts = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/alerts", tags, summary: "The alerts the workspace's monitors sent, newest first", request: { params: WsParam }, responses: { 200: jsonRes(MonitorAlertList), ...errorResponses } });
const getSettings = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/settings", tags, summary: "How long the workspace keeps run history", request: { params: WsParam }, responses: { 200: jsonRes(MonitorSettings), ...errorResponses } });
const putSettings = createRoute({ method: "put", path: "/workspaces/{ws}/monitors/settings", tags, summary: "Change how long the workspace keeps run history (days)", request: { params: WsParam, body: jsonBody(MonitorSettings) }, responses: { 200: jsonRes(MonitorSettings), ...errorResponses } });

const dto = (row: typeof monitorAlertChannel.$inferSelect): AlertChannel => ({ id: row.id, workspaceId: row.workspaceId, kind: row.kind, name: row.name, target: row.target, enabled: row.enabled, createdAt: row.createdAt.toISOString() });

export default function registerMonitorAlertRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(listChannels, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await db.select().from(monitorAlertChannel).where(eq(monitorAlertChannel.workspaceId, scope.workspace.id)).orderBy(asc(monitorAlertChannel.createdAt));
		return c.json({ channels: rows.map(dto) }, 200);
	});

	v1.openapi(createChannel, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const kind = body.kind ?? (body.address ? "email" : body.url ? detectChannelKind(body.url) : null);
		if (!kind) throw new RequestError(400, "invalid_channel", "Give an email address or a webhook URL.");
		if (kind === "email" && !body.address) throw new RequestError(400, "invalid_channel", "Give the email address alerts go to.");
		if (kind !== "email") {
			// The URL is the credential (a Slack or Discord webhook): it comes sealed, with only its host in plain (decision 22).
			if (body.sealedUrl) {
				if (!body.host || !/^[a-z0-9.-]+(:\d+)?$/i.test(body.host)) throw new RequestError(400, "invalid_channel", "A sealed webhook needs its host.");
			} else {
				if (!body.url) throw new RequestError(400, "invalid_channel", "Give the webhook URL.");
				if (!/^https:\/\//i.test(body.url)) throw new RequestError(400, "invalid_channel", "Webhooks are sent over https only.");
			}
		}
		const target = kind === "email" ? body.address!.toLowerCase() : body.sealedUrl ? body.host!.toLowerCase() : new URL(body.url!).host;
		if (kind !== "email" && !body.sealedUrl && deps.env.CUSTOMER_SECRETS_SEALED) throw secretNotSealed();
		const [row] = await db.insert(monitorAlertChannel).values({ orgId: scope.org.id, workspaceId: scope.workspace.id, kind, name: body.name, target }).returning();
		if (kind !== "email") await putCustomerSecret(deps, "org", scope.org.id, alertSecretName(row!.id), scope.org.id, { sealed: body.sealedUrl, value: body.url });
		deps.broker.publish(`ws:${scope.workspace.id}`, "monitor.changed", { workspaceId: scope.workspace.id, kind: "alert-channel", id: row!.id });
		return c.json(dto(row!), 200);
	});

	v1.openapi(patchChannel, async (c) => {
		const { row } = await requireMonitorRow(c, monitorAlertChannel, c.req.valid("param").id, "edit", "channel_not_found");
		const body = c.req.valid("json");
		const [updated] = await db.update(monitorAlertChannel).set({ ...(body.name ? { name: body.name } : {}), ...(body.enabled !== undefined ? { enabled: body.enabled } : {}) }).where(eq(monitorAlertChannel.id, row.id)).returning();
		return c.json(dto(updated!), 200);
	});

	v1.openapi(deleteChannel, async (c) => {
		const { row } = await requireMonitorRow(c, monitorAlertChannel, c.req.valid("param").id, "edit", "channel_not_found");
		await db.delete(monitorAlertChannel).where(eq(monitorAlertChannel.id, row.id));
		if (row.kind !== "email") await deleteCustomerSecret(deps, "org", row.orgId, alertSecretName(row.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(testChannel, async (c) => {
		const { row } = await requireMonitorRow(c, monitorAlertChannel, c.req.valid("param").id, "edit", "channel_not_found");
		await deps.limiter.hit(`alert-test:${row.id}`, { max: 10, windowMs: 3600_000 });
		const result = await deps.monitors.alerts.deliver(row, {
			orgId: row.orgId,
			workspaceId: row.workspaceId,
			monitorKind: "flow",
			monitorId: "test",
			monitorName: "Test",
			event: "recovered",
			title: "Test alert from Yard",
			message: `This is a test of the alert channel "${row.name}". Monitor alerts of this workspace arrive here.`,
			href: "/",
		});
		return c.json({ ok: result.ok, error: result.error }, 200);
	});

	v1.openapi(listAlerts, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ alerts: await deps.monitors.alerts.recent(scope.workspace.id) }, 200);
	});

	v1.openapi(getSettings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const [row] = await db.select().from(monitorSettings).where(eq(monitorSettings.workspaceId, scope.workspace.id));
		return c.json({ runRetentionDays: row?.runRetentionDays ?? 30 }, 200);
	});

	v1.openapi(putSettings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		await db.insert(monitorSettings).values({ workspaceId: scope.workspace.id, runRetentionDays: body.runRetentionDays }).onConflictDoUpdate({ target: monitorSettings.workspaceId, set: { runRetentionDays: body.runRetentionDays } });
		return c.json({ runRetentionDays: body.runRetentionDays }, 200);
	});
}

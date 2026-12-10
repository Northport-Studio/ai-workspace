import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { CreateMonitorEnvironmentBody, EnvVarName, MonitorEnvironment, MonitorEnvironmentList, Ok, PatchMonitorEnvironmentBody, PutMonitorEnvVarBody } from "@yard/shared/contract";
import { and, eq, ne } from "drizzle-orm";
import type { App } from "@yard/api/app.ts";
import { monitorEnvironment } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { createEnvironment, deleteEnvironment, deleteVariable, getEnvironment, listEnvironments, putVariable, turnOnEnvironment } from "@yard/api/lib/monitors/environments.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { registerMonitorSourceRoutes } from "./monitors-sources.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["monitors"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const VarParam = z.object({ id: z.string(), name: EnvVarName });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/monitors/environments", tags, summary: "The workspace's monitor environments and their variables (secret values are never returned)", request: { params: WsParam }, responses: { 200: jsonRes(MonitorEnvironmentList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/monitors/environments", tags, summary: "Create an environment (`production`, `staging`); the first one is the default", request: { params: WsParam, body: jsonBody(CreateMonitorEnvironmentBody) }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });
const get = createRoute({ method: "get", path: "/monitors/environments/{id}", tags, summary: "One environment and its variables", request: { params: IdParam }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/monitors/environments/{id}", tags, summary: "Rename an environment, or make it the default", request: { params: IdParam, body: jsonBody(PatchMonitorEnvironmentBody) }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/monitors/environments/{id}", tags, summary: "Delete an environment and its secrets; its flows use the default one", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const turnOn = createRoute({ method: "post", path: "/monitors/environments/{id}/turn-on", tags, summary: "Turn a draft environment on, once each of its variables has a value (409 `missing_values` otherwise)", request: { params: IdParam }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });
const putVar = createRoute({ method: "put", path: "/monitors/environments/{id}/vars/{name}", tags, summary: "Set a variable; a secret's value is sealed and never shown again", request: { params: VarParam, body: jsonBody(PutMonitorEnvVarBody) }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });
const deleteVar = createRoute({ method: "delete", path: "/monitors/environments/{id}/vars/{name}", tags, summary: "Remove a variable", request: { params: VarParam }, responses: { 200: jsonRes(MonitorEnvironment), ...errorResponses } });

export default function registerMonitorEnvironmentRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const changed = (workspaceId: string, id: string) => deps.broker.publish(`ws:${workspaceId}`, "monitor.changed", { workspaceId, kind: "environment", id });
	const answer = async (id: string) => {
		const env = await getEnvironment(deps, id);
		if (!env) throw new RequestError(404, "environment_not_found");
		return env;
	};

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ environments: await listEnvironments(deps, scope.workspace.id) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const row = await createEnvironment(deps, { id: scope.workspace.id, orgId: scope.org.id }, body.name, { isDefault: body.isDefault });
		changed(row.workspaceId, row.id);
		return c.json(await answer(row.id), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await requireMonitorRow(c, monitorEnvironment, c.req.valid("param").id, "view", "environment_not_found");
		return c.json(await answer(row.id), 200);
	});

	v1.openapi(patch, async (c) => {
		const { row } = await requireMonitorRow(c, monitorEnvironment, c.req.valid("param").id, "edit", "environment_not_found");
		const body = c.req.valid("json");
		if (body.name && body.name !== row.name) {
			const [taken] = await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, row.workspaceId), eq(monitorEnvironment.name, body.name), ne(monitorEnvironment.id, row.id)));
			if (taken) throw new RequestError(409, "environment_exists", `There is already an environment named ${body.name}.`);
		}
		await db.transaction(async (tx) => {
			if (body.isDefault) await tx.update(monitorEnvironment).set({ isDefault: false }).where(eq(monitorEnvironment.workspaceId, row.workspaceId));
			await tx.update(monitorEnvironment).set({ ...(body.name ? { name: body.name } : {}), ...(body.isDefault ? { isDefault: true } : {}), updatedAt: new Date() }).where(eq(monitorEnvironment.id, row.id));
		});
		changed(row.workspaceId, row.id);
		return c.json(await answer(row.id), 200);
	});

	v1.openapi(remove, async (c) => {
		const { row } = await requireMonitorRow(c, monitorEnvironment, c.req.valid("param").id, "edit", "environment_not_found");
		await deleteEnvironment(deps, row);
		changed(row.workspaceId, row.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(turnOn, async (c) => {
		const { row } = await requireMonitorRow(c, monitorEnvironment, c.req.valid("param").id, "edit", "environment_not_found");
		const updated = await turnOnEnvironment(deps, row);
		changed(row.workspaceId, row.id);
		return c.json(await answer(updated.id), 200);
	});

	registerMonitorSourceRoutes(v1, deps, { kind: "environment", table: monitorEnvironment, path: "/monitors/environments/{id}", missing: "environment_not_found" });

	v1.openapi(putVar, async (c) => {
		const { id, name } = c.req.valid("param");
		const { row, scope } = await requireMonitorRow(c, monitorEnvironment, id, "edit", "environment_not_found");
		const body = c.req.valid("json");
		await putVariable(deps, row, { name, value: body.secret && body.sealed ? null : body.value, secret: body.secret, sealed: body.secret ? body.sealed : undefined, userId: scope.auth.user.id });
		changed(row.workspaceId, row.id);
		return c.json(await answer(row.id), 200);
	});

	v1.openapi(deleteVar, async (c) => {
		const { id, name } = c.req.valid("param");
		const { row } = await requireMonitorRow(c, monitorEnvironment, id, "edit", "environment_not_found");
		if (!(await deleteVariable(deps, row, name))) throw new RequestError(404, "variable_not_found");
		changed(row.workspaceId, row.id);
		return c.json(await answer(row.id), 200);
	});
}

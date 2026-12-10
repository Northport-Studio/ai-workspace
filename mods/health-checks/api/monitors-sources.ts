import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AddMonitorSourceBody, type MonitorKind, MonitorSourceList, MonitorsWaiting, TurnOnMonitorsBody, TurnOnMonitorsResult } from "@yard/shared/contract";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { App } from "@yard/api/app.ts";
import { monitorSource } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["monitors"];
const IdParam = z.object({ id: z.string() });
const WsParam = z.object({ ws: z.string() });

/**
 * "Linked files" of one kind of monitor (flows, cron monitors, environments): the repository files it was written
 * from, linking one by hand, and "Still correct". Registered once per kind under that kind's own path, so the
 * monitor's row decides who may call them, as for its other routes.
 */
export function registerMonitorSourceRoutes<T extends PgTable & { id: PgColumn; workspaceId: PgColumn }>(v1: App, deps: AppDeps, on: { kind: MonitorKind; table: T; path: string; missing: string }): void {
	const what = on.kind === "cron" ? "cron monitor" : on.kind;
	const list = createRoute({ method: "get", path: `${on.path}/sources`, tags, summary: `The repository files a ${what} was written from, and which of them changed since`, request: { params: IdParam }, responses: { 200: jsonRes(MonitorSourceList), ...errorResponses } });
	const add = createRoute({ method: "post", path: `${on.path}/sources`, tags, summary: `Link a repository file to a ${what} ("Link a file")`, request: { params: IdParam, body: jsonBody(AddMonitorSourceBody) }, responses: { 200: jsonRes(MonitorSourceList), ...errorResponses } });
	const confirm = createRoute({ method: "post", path: `${on.path}/sources/confirm`, tags, summary: `"Still correct": the ${what} stands for its linked files as they are now, which removes the changed notice until one changes again`, request: { params: IdParam }, responses: { 200: jsonRes(MonitorSourceList), ...errorResponses } });
	const sources = () => deps.monitors.sources;
	const answer = async (id: string, note: string | null = null) => {
		const found = await sources().list({ kind: on.kind, id });
		return { sources: found, changedCount: found.filter((s) => s.changed).length, note };
	};
	const rowOf = (row: unknown) => row as { id: string; workspaceId: string };

	v1.openapi(list, async (c) => {
		const { row } = await requireMonitorRow(c, on.table, (c.req.valid("param") as { id: string }).id, "view", on.missing);
		return c.json(await answer(rowOf(row).id), 200);
	});

	v1.openapi(add, async (c) => {
		const { row, scope } = await requireMonitorRow(c, on.table, (c.req.valid("param") as { id: string }).id, "edit", on.missing);
		const body = c.req.valid("json") as z.infer<typeof AddMonitorSourceBody>;
		const monitor = rowOf(row);
		if (!(await sources().mounted(monitor.workspaceId, { repoId: body.repoId }))) throw new RequestError(404, "repo_not_found", "That repository is not in this workspace.");
		const note = await sources().add(monitor.workspaceId, { kind: on.kind, id: monitor.id }, [body], scope.auth.user.id);
		return c.json(await answer(monitor.id, note), 200);
	});

	v1.openapi(confirm, async (c) => {
		const { row } = await requireMonitorRow(c, on.table, (c.req.valid("param") as { id: string }).id, "edit", on.missing);
		const monitor = rowOf(row);
		await sources().confirm(monitor.workspaceId, { kind: on.kind, id: monitor.id });
		return c.json(await answer(monitor.id), 200);
	});
}

const unlink = createRoute({ method: "delete", path: "/monitors/sources/{id}", tags, summary: "Unlink a file from its monitor", request: { params: IdParam }, responses: { 200: jsonRes(MonitorSourceList), ...errorResponses } });
const turnOnAll = createRoute({
	method: "post",
	path: "/workspaces/{ws}/monitors/turn-on",
	tags,
	summary: "Turn on the ready drafts of a document (`sheetId`: a canvas, null for the workspace's own), or the drafts named in `ids`. The ones that still need values are returned as `waiting`. A project's drafts are merged, not turned on here",
	request: { params: WsParam, body: jsonBody(TurnOnMonitorsBody) },
	responses: { 200: jsonRes(TurnOnMonitorsResult), ...errorResponses },
});
const waiting = createRoute({
	method: "get",
	path: "/workspaces/{ws}/monitors/waiting",
	tags,
	summary: "What waits for a person: the drafts in each document of the workspace and the unmerged monitors of each project, with how many are ready, and the total for the sidebar",
	request: { params: WsParam },
	responses: { 200: jsonRes(MonitorsWaiting), ...errorResponses },
});

/** Drafts across kinds: turning a tab's ready ones on, what waits, and unlinking a linked file by its own id. */
export default function registerMonitorDraftRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(turnOnAll, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		return c.json(await deps.monitors.drafts.turnOn(scope.workspace.id, scope.auth.user.id, c.req.valid("json")), 200);
	});

	v1.openapi(waiting, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await deps.monitors.drafts.waiting(scope.workspace.id, scope.auth.user.id), 200);
	});

	v1.openapi(unlink, async (c) => {
		const { row } = await requireMonitorRow(c, monitorSource, c.req.valid("param").id, "edit", "source_not_found");
		await deps.monitors.sources.remove(row);
		const found = await deps.monitors.sources.list({ kind: row.monitorKind, id: row.monitorId });
		return c.json({ sources: found, changedCount: found.filter((s) => s.changed).length, note: null }, 200);
	});
}

/**
 * The run index (plan W, W40): runs of every kind across the projects of an org the caller can open, with KPIs and a
 * CSV export. A run of a project the caller cannot open is not found, like one that does not exist.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { Run, RunDetail, RunFixBody, RunFixResult, RunKpis, RunList, RunQuery } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { project, remoteRun, run } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { resolveItem } from "../lib/items/index.ts";
import { requireProject } from "../lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { runDetail } from "../lib/runs/detail.ts";
import { listRuns, runDto, runKpis, runsCsv } from "../lib/runs/query.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { chatAccess, requireWorkspace, satisfies, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["runs"];
const orgParam = z.object({ org: z.string() });
const KpiQuery = RunQuery.omit({ before: true, limit: true });

const list = createRoute({ method: "get", path: "/orgs/{org}/runs", tags, summary: "Runs of every kind in the projects the caller can open, newest first", request: { params: orgParam, query: RunQuery }, responses: { 200: jsonRes(RunList), ...errorResponses } });
const kpis = createRoute({ method: "get", path: "/orgs/{org}/runs/kpis", tags, summary: "Run KPIs of a period against the one before it, and a daily series", request: { params: orgParam, query: KpiQuery }, responses: { 200: jsonRes(RunKpis), ...errorResponses } });
const csv = createRoute({
	method: "get",
	path: "/orgs/{org}/runs/export",
	tags,
	summary: "The runs of a query as CSV (at most 5000)",
	request: { params: orgParam, query: KpiQuery },
	responses: { 200: { description: "CSV", content: { "text/csv": { schema: z.string() } } }, ...errorResponses },
});
const idParam = z.object({ id: z.string() });
const one = createRoute({ method: "get", path: "/runs/{id}", tags, summary: "One run", request: { params: idParam }, responses: { 200: jsonRes(Run), ...errorResponses } });
const detail = createRoute({ method: "get", path: "/runs/{id}/detail", tags, summary: "One run with its steps, log, artifacts, failing tests and moves (the run page)", request: { params: idParam }, responses: { 200: jsonRes(RunDetail), ...errorResponses } });
const fix = createRoute({
	method: "post",
	path: "/runs/{id}/fix",
	tags,
	summary: "Apply a fix of a failed run's diagnosis: wake its box, retry it on another machine, or retry it. 409 `fix_unsupported` for a run its source cannot start again",
	request: { params: idParam, body: jsonBody(RunFixBody) },
	responses: { 200: jsonRes(RunFixResult), ...errorResponses },
});

export function registerRunRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The org's projects the caller can open, or the one asked for (a 404 when it cannot be opened). */
	const scopeOf = async (c: Context<AppEnv>, orgRef: string, q: { project?: string; item?: string }) => {
		const scope = await requireOrgMember(c, orgRef);
		const auth = requireAuth(c);
		const rows = await db.select({ id: project.id }).from(project).where(eq(project.orgId, scope.org.id));
		const projectIds: string[] = [];
		for (const p of rows) if (await workspaceAccess(db, auth.user.id, p.id, auth.apiKey)) projectIds.push(p.id);
		let projectFilter: string | undefined;
		if (q.project) {
			const p = rows.find((r) => r.id === q.project) ?? (await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), eq(project.key, q.project.toUpperCase()))))[0];
			if (!p || !projectIds.includes(p.id)) throw notFound("project_not_found");
			projectFilter = p.id;
		}
		let itemFilter: string | undefined;
		if (q.item) {
			const found = await resolveItem(db, scope.org.id, q.item);
			if (!found || !projectIds.includes(found.projectId)) throw notFound("item_not_found");
			itemFilter = found.id;
		}
		return { orgId: scope.org.id, projectIds, project: projectFilter, item: itemFilter };
	};

	v1.openapi(list, async (c) => {
		const { org } = c.req.valid("param");
		const q = c.req.valid("query");
		const s = await scopeOf(c, org, q);
		return c.json(await listRuns(db, s, { ...q, project: s.project, item: s.item }), 200);
	});

	v1.openapi(kpis, async (c) => {
		const { org } = c.req.valid("param");
		const q = c.req.valid("query");
		const s = await scopeOf(c, org, q);
		return c.json(await runKpis(db, s, { ...q, project: s.project, item: s.item }), 200);
	});

	v1.openapi(csv, async (c) => {
		const { org } = c.req.valid("param");
		const q = c.req.valid("query");
		const s = await scopeOf(c, org, q);
		const { runs } = await listRuns(db, s, { ...q, project: s.project, item: s.item, limit: 500 });
		// Pages of 500 up to 5000 rows.
		const all = [...runs];
		while (all.length && all.length % 500 === 0 && all.length < 5000) {
			const next = await listRuns(db, s, { ...q, project: s.project, item: s.item, limit: 500, before: all.at(-1)!.number });
			if (!next.runs.length) break;
			all.push(...next.runs);
		}
		return c.body(runsCsv(all), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="runs.csv"' });
	});

	v1.openapi(one, async (c) => {
		const auth = requireAuth(c);
		const [row] = await db.select().from(run).where(eq(run.id, c.req.valid("param").id));
		const open = row?.projectId && (await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey));
		if (!row || !open) throw notFound("run_not_found");
		return c.json(runDto(row), 200);
	});

	const openRun = async (c: Context<AppEnv>, id: string, need: "view" | "edit" = "view") => {
		const auth = requireAuth(c);
		const [row] = await db.select().from(run).where(eq(run.id, id));
		const open = row?.projectId && (await workspaceAccess(db, auth.user.id, row.projectId, auth.apiKey));
		if (!row || !open) throw notFound("run_not_found");
		if (!satisfies(open.role, need)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		return row;
	};

	v1.openapi(detail, async (c) => c.json(await runDetail(db, await openRun(c, c.req.valid("param").id)), 200));

	// The fixes of a diagnosis (W42), each through what its source already does: a chat turn is sent again
	// (`chats.retry`, on the account of whoever sent it) or moved (`runMoves`); a remote run is started again, on the
	// machine asked for; choosing a sleeping box for a project's remote runs is what wakes it.
	v1.openapi(fix, async (c) => {
		const row = await openRun(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		const auth = requireAuth(c);
		if (row.sourceTable === "chat_turn" && body.kind !== "wake") {
			const chatId = row.sourceId.split(":")[0]!;
			const chatRow = await deps.chats.byId(chatId);
			if (!chatRow) throw notFound("chat_not_found");
			await requireWorkspace(c, chatRow.workspaceId, "edit");
			const standing = await chatAccess(db, auth.user.id, chatRow, auth.apiKey);
			if (!standing || !satisfies(standing.chatRole, "edit")) throw new RequestError(403, "forbidden", "You have view-only access to this chat.");
			if (body.kind === "retry") {
				await deps.chats.retry(chatRow, auth.user);
				return c.json({ kind: body.kind, message: "Sent again", chatId, remoteRunId: null }, 200);
			}
			if (!body.machineId) throw new RequestError(400, "machine_required", "Say which machine to run it on.");
			const moved = await deps.runMoves.start(chatRow, body.machineId, { userId: auth.user.id, reason: "manual", runId: row.id });
			return c.json({ kind: body.kind, message: `Moving to ${moved.toName}`, chatId, remoteRunId: null }, 200);
		}
		if (row.sourceTable === "remote_run") {
			const [rr] = await db.select().from(remoteRun).where(eq(remoteRun.id, row.sourceId));
			if (!rr) throw notFound("run_not_found");
			const { row: ctr, scope } = await requireProject(c, rr.containerId, "edit");
			const actor = { userId: auth.user.id, role: scope.role };
			if (body.kind !== "retry" && !body.machineId) throw new RequestError(400, "machine_required", "Say which machine to run it on.");
			if (body.kind === "wake") await deps.remoteRuns.chooseRunner(scope.workspace, ctr, body.machineId!, actor, "project");
			const started = await deps.remoteRuns.start(scope.workspace, ctr, { command: rr.command, ...(rr.probe ? { probe: true } : {}), ...(body.kind === "retry_on" ? { runnerId: body.machineId! } : {}) }, actor);
			return c.json({ kind: body.kind, message: body.kind === "wake" ? "Waking the box; the run starts when it is up" : "Started again", chatId: null, remoteRunId: started.id }, 200);
		}
		throw new RequestError(409, "fix_unsupported", "This run cannot be started again from here. Start it again where it runs.");
	});
}

/**
 * The run index (plan W, W40): runs of every kind across the projects of an org the caller can open, with KPIs and a
 * CSV export. A run of a project the caller cannot open is not found, like one that does not exist.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound } from "@yard/shared";
import { Run, RunKpis, RunList, RunQuery } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { project, run } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { resolveItem } from "../lib/items/index.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { listRuns, runDto, runKpis, runsCsv } from "../lib/runs/query.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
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
const one = createRoute({ method: "get", path: "/runs/{id}", tags, summary: "One run", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(Run), ...errorResponses } });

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
}

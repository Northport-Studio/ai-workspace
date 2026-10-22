import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { Ok, PublicHostingOverview, PutEdgeLimitsBody, SuspendBody } from "@yard/shared/contract";
import { EdgeLimits } from "@yard/shared/protocol";
import { and, eq, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { container, hostedInstance, org, publicHost, publishedPort, repo, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["admin"];

const overview = createRoute({ method: "get", path: "/admin/public-hosting", tags, summary: "The public edge: every free name with its org, app and state, each org's traffic, and the limits (instance admins)", responses: { 200: jsonRes(PublicHostingOverview), ...errorResponses } });
const putLimits = createRoute({ method: "put", path: "/admin/public-hosting/limits", tags, summary: "Change the edge's rate limits and caps (instance admins; audited)", request: { body: jsonBody(PutEdgeLimitsBody) }, responses: { 200: jsonRes(EdgeLimits), ...errorResponses } });
const LabelParam = z.object({ label: z.string().max(63) });
const OrgParam = z.object({ org: z.string() });
const suspendLabel = createRoute({ method: "post", path: "/admin/public-hosting/labels/{label}/suspend", tags, summary: "Suspend a free name: the edge answers not found for it within seconds (instance admins; audited)", request: { params: LabelParam, body: jsonBody(SuspendBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const unsuspendLabel = createRoute({ method: "post", path: "/admin/public-hosting/labels/{label}/unsuspend", tags, summary: "Lift a free name's suspension (instance admins; audited)", request: { params: LabelParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const suspendOrg = createRoute({ method: "post", path: "/admin/public-hosting/orgs/{org}/suspend", tags, summary: "Suspend every free name of an organization, and new ones (instance admins; audited)", request: { params: OrgParam, body: jsonBody(SuspendBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const unsuspendOrg = createRoute({ method: "post", path: "/admin/public-hosting/orgs/{org}/unsuspend", tags, summary: "Lift an organization's suspension on the edge (instance admins; audited)", request: { params: OrgParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Admin → Public hosting (docs/hosting.md, Abuse controls): the edge's names, suspension and limits. */
export function registerPublicHostingRoutes(v1: App, deps: AppDeps): void {
	const { db, hosting, links } = deps;

	v1.openapi(overview, async (c) => {
		requireInstanceAdmin(c);
		const edge = await hosting.edgeRow();
		const edgeDomain = edge ? await hosting.usableDomain(edge) : null;
		const rows = await db
			.select({ h: publicHost, o: org, ctr: container, ws: workspace, repoSlug: repo.slug, inst: hostedInstance, pp: publishedPort, r: runner })
			.from(publicHost)
			.innerJoin(org, eq(org.id, publicHost.orgId))
			// A workspace's own app has a label with no project.
			.leftJoin(container, eq(container.id, publicHost.containerId))
			.leftJoin(workspace, eq(workspace.id, publicHost.workspaceId))
			// A published port's label has no repository or app (docs/previews.md, Publishing a port).
			.leftJoin(repo, eq(repo.id, publicHost.repoId))
			.leftJoin(publishedPort, eq(publishedPort.id, publicHost.publishedPortId))
			.leftJoin(hostedInstance, and(sql`${hostedInstance.containerId} is not distinct from ${publicHost.containerId}`, sql`${hostedInstance.workspaceId} is not distinct from ${publicHost.workspaceId}`, eq(hostedInstance.repoId, publicHost.repoId), eq(hostedInstance.appName, publicHost.appName)))
			.leftJoin(runner, sql`${runner.id} = coalesce(${hostedInstance.runnerId}, ${publishedPort.runnerId})`)
			.orderBy(publicHost.createdAt);
		const orgIds = [...new Set(rows.map((r) => r.o.id))];
		// Orgs with names, and suspended ones without.
		const orgRows = (await db.select().from(org)).filter((o) => orgIds.includes(o.id) || !!o.publicSuspendedAt);
		const https = edgeDomain ? hosting.edgeHttps(edgeDomain) : true;
		return c.json(
			{
				edge: edge ? { id: edge.id, name: edge.name, online: links.isOnline(edge.id), domain: edgeDomain, tunnels: hosting.state(edge.id)?.tunnels ?? null } : null,
				limits: await hosting.limits(),
				labels: rows.map((x) => ({
					label: x.h.label,
					url: `${https ? "https" : "http"}://${x.h.label}.${edgeDomain ?? "edge"}`,
					org: { id: x.o.id, name: x.o.name, slug: x.o.slug },
					project: x.ctr ? { id: x.ctr.id, slug: x.ctr.slug, title: x.ctr.title } : { id: x.ws?.id ?? "", slug: x.ws?.slug ?? "", title: `${x.ws?.name ?? "A workspace"} (the workspace's own app)` },
					repo: x.repoSlug ?? "box",
					app: x.h.appName ?? `port ${x.pp?.port ?? ""}`,
					port: x.h.port ?? String(x.pp?.port ?? ""),
					state: x.inst?.state ?? (x.pp ? (x.pp.publishedAt ? "running" : "stopped") : null),
					visibility: x.pp ? x.pp.visibility : (x.inst?.urls.find((u) => u.kind === "edge" && u.port === x.h.port)?.visibility ?? null),
					runner: x.r ? { id: x.r.id, name: x.r.name, mode: x.r.hostingPublicMode } : null,
					suspendedAt: x.h.suspendedAt?.toISOString() ?? null,
					suspendedReason: x.h.suspendedReason,
					createdAt: x.h.createdAt.toISOString(),
				})),
				orgs: await Promise.all(orgRows.map(async (o) => ({ id: o.id, name: o.name, slug: o.slug, suspendedAt: o.publicSuspendedAt?.toISOString() ?? null, suspendedReason: o.publicSuspendedReason, usage: await hosting.usageOf(o.id) }))),
			},
			200,
		);
	});

	v1.openapi(putLimits, async (c) => {
		const auth = requireInstanceAdmin(c);
		const patch = c.req.valid("json");
		const next = await hosting.setLimits(patch);
		await audit(deps, c, { actorId: auth.user.id, action: "public_hosting.limits", payload: patch });
		return c.json(next, 200);
	});

	const labelRow = async (label: string) => {
		const [row] = await db.select().from(publicHost).where(eq(publicHost.label, label));
		if (!row) throw new RequestError(404, "label_not_found", "No free name like that on the edge.");
		return row;
	};
	const orgRow = async (id: string) => {
		const [row] = await db.select().from(org).where(eq(org.id, id));
		if (!row) throw new RequestError(404, "org_not_found");
		return row;
	};

	// Suspending syncs the edge at once: the name stops answering within seconds.
	v1.openapi(suspendLabel, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await labelRow(c.req.valid("param").label);
		const { reason } = c.req.valid("json");
		await db.update(publicHost).set({ suspendedAt: new Date(), suspendedReason: reason }).where(eq(publicHost.id, row.id));
		await hosting.syncEdge().catch(() => {});
		await audit(deps, c, { actorId: auth.user.id, action: "public_hosting.label_suspended", targetKind: "public_host", targetId: row.label, payload: { orgId: row.orgId, reason } });
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(unsuspendLabel, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await labelRow(c.req.valid("param").label);
		await db.update(publicHost).set({ suspendedAt: null, suspendedReason: null }).where(eq(publicHost.id, row.id));
		await hosting.syncEdge().catch(() => {});
		await audit(deps, c, { actorId: auth.user.id, action: "public_hosting.label_unsuspended", targetKind: "public_host", targetId: row.label, payload: { orgId: row.orgId } });
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(suspendOrg, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await orgRow(c.req.valid("param").org);
		const { reason } = c.req.valid("json");
		await db.update(org).set({ publicSuspendedAt: new Date(), publicSuspendedReason: reason }).where(eq(org.id, row.id));
		await hosting.syncEdge().catch(() => {});
		await audit(deps, c, { actorId: auth.user.id, action: "public_hosting.org_suspended", targetKind: "org", targetId: row.id, payload: { reason } });
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(unsuspendOrg, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await orgRow(c.req.valid("param").org);
		await db.update(org).set({ publicSuspendedAt: null, publicSuspendedReason: null }).where(eq(org.id, row.id));
		await hosting.syncEdge().catch(() => {});
		await audit(deps, c, { actorId: auth.user.id, action: "public_hosting.org_unsuspended", targetKind: "org", targetId: row.id });
		return c.json({ ok: true as const }, 200);
	});
}

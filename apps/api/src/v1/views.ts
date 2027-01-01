import { createRoute, z } from "@hono/zod-openapi";
import { Ok, Pin, PinCreate, PinList, PinReorder, SavedView, SavedViewCreate, SavedViewPatch, ViewApp, ViewList } from "@yard/shared/contract";
import { builtInViews } from "@yard/shared/views";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { roleThroughKey } from "../lib/api-keys.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { publishOrg, publishUser } from "../lib/realtime.ts";
import { findMembership, requireOrgMember } from "../lib/scope.ts";
import { addPin, listPins, ownPin, removePin, reorderPins } from "../lib/views/pins.ts";
import { createView, deleteView, listViews, patchView, viewFor, type SavedViewRow } from "../lib/views/views.ts";
import { notFound } from "@yard/shared";
import { requireAuth } from "../middleware/auth.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["views"];
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/views", tags, summary: "Saved views the caller can see, and the built-in ones", request: { params: orgParam, query: z.object({ app: ViewApp.optional(), project: z.string().optional() }) }, responses: { 200: jsonRes(ViewList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/views", tags, summary: "Save a view (mine, a project's or the org's)", request: { params: orgParam, body: jsonBody(SavedViewCreate) }, responses: { 200: jsonRes(SavedView), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/views/{id}", tags, summary: "Change a saved view", request: { params: idParam, body: jsonBody(SavedViewPatch) }, responses: { 200: jsonRes(SavedView), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/views/{id}", tags, summary: "Delete a saved view", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const pins = createRoute({ method: "get", path: "/orgs/{org}/pins", tags, summary: "The caller's pins in an org", request: { params: orgParam }, responses: { 200: jsonRes(PinList), ...errorResponses } });
const pinAdd = createRoute({ method: "post", path: "/orgs/{org}/pins", tags, summary: "Pin an object", request: { params: orgParam, body: jsonBody(PinCreate) }, responses: { 200: jsonRes(Pin), ...errorResponses } });
const pinRemove = createRoute({ method: "delete", path: "/pins/{id}", tags, summary: "Unpin", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const pinOrder = createRoute({ method: "post", path: "/pins/reorder", tags, summary: "Put the caller's pins in an order", request: { body: jsonBody(PinReorder) }, responses: { 200: jsonRes(PinList), ...errorResponses } });

/** A view's change reaches who can see it: its person, or the org (members re-read and filter). */
function announce(deps: AppDeps, row: Pick<SavedViewRow, "orgId" | "ownerKind" | "userId" | "app">): void {
	if (row.ownerKind === "user" && row.userId) publishUser(deps.broker, row.userId, "views.changed", { orgId: row.orgId, app: row.app });
	else publishOrg(deps.broker, row.orgId, "views.changed", { orgId: row.orgId, app: row.app });
}

/** Saved views and pins (plan W, W5). */
export function registerViewRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const membershipOf = (c: Context<AppEnv>) => {
		const auth = requireAuth(c);
		return async (orgId: string) => {
			const m = await findMembership(db, auth.user.id, orgId);
			const orgRole = m && roleThroughKey(auth.apiKey, m.org.id, m.role);
			return orgRole ? { orgRole } : null;
		};
	};

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const { app, project } = c.req.valid("query");
		const views = await listViews(db, { userId: scope.auth.user.id, orgId: scope.org.id, orgRole: scope.role, key: scope.auth.apiKey }, { app, projectId: project });
		return c.json({ views, builtIn: builtInViews(app) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const view = await createView(db, { userId: scope.auth.user.id, orgId: scope.org.id, orgRole: scope.role, key: scope.auth.apiKey }, c.req.valid("json"));
		announce(deps, view);
		return c.json(view, 200);
	});

	v1.openapi(patch, async (c) => {
		const auth = requireAuth(c);
		const row = await viewFor(db, { userId: auth.user.id, key: auth.apiKey }, c.req.valid("param").id, membershipOf(c), true);
		const view = await patchView(db, row, c.req.valid("json"));
		announce(deps, row);
		return c.json(view, 200);
	});

	v1.openapi(remove, async (c) => {
		const auth = requireAuth(c);
		const row = await viewFor(db, { userId: auth.user.id, key: auth.apiKey }, c.req.valid("param").id, membershipOf(c), true);
		await deleteView(db, row);
		announce(deps, row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(pins, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json({ pins: await listPins(db, scope.org.id, scope.auth.user.id) }, 200);
	});

	v1.openapi(pinAdd, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const projectId = body.projectId ?? null;
		if (projectId) {
			const access = await workspaceAccess(db, scope.auth.user.id, projectId, scope.auth.apiKey);
			if (!access || access.org.id !== scope.org.id) throw notFound("workspace_not_found");
		}
		const row = await addPin(db, scope.org.id, scope.auth.user.id, body.entityKey, projectId);
		publishUser(deps.broker, scope.auth.user.id, "pins.changed", { orgId: scope.org.id });
		return c.json(row, 200);
	});

	v1.openapi(pinRemove, async (c) => {
		const auth = requireAuth(c);
		const row = await ownPin(db, auth.user.id, c.req.valid("param").id);
		if (!(await membershipOf(c)(row.orgId))) throw notFound("pin_not_found");
		await removePin(db, row);
		publishUser(deps.broker, auth.user.id, "pins.changed", { orgId: row.orgId });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(pinOrder, async (c) => {
		const body = c.req.valid("json");
		const scope = await requireOrgMember(c, body.orgId);
		const out = await reorderPins(db, scope.org.id, scope.auth.user.id, body.ids);
		publishUser(deps.broker, scope.auth.user.id, "pins.changed", { orgId: scope.org.id });
		return c.json({ pins: out }, 200);
	});
}

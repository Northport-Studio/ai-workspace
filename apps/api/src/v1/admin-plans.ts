import { createRoute, z } from "@hono/zod-openapi";
import { AdminPlan, AdminPlans, CreateAdminPlanBody, CreatePlanVersionBody, Ok, PlanVersionPreview, ReorderAdminPlansBody, StripePriceCheck, UpdateAdminPlanBody, UpdatePlanVersionStripeBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { PlanAdmin } from "../lib/plan-admin.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["admin"];
const IdParam = z.object({ id: z.string() });
const VersionParam = z.object({ id: z.string(), version: z.coerce.number().int().min(1) });

const list = createRoute({ method: "get", path: "/admin/plans", tags, summary: "Every plan with every version and the orgs on each (instance admins)", responses: { 200: jsonRes(AdminPlans), ...errorResponses } });
const create = createRoute({ method: "post", path: "/admin/plans", tags, summary: "Create a plan, with its first version (instance admins)", request: { body: jsonBody(CreateAdminPlanBody) }, responses: { 200: jsonRes(AdminPlan), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/admin/plans/{id}", tags, summary: "Rename, describe, hide, archive a plan or make it the default: no new version (instance admins)", request: { params: IdParam, body: jsonBody(UpdateAdminPlanBody) }, responses: { 200: jsonRes(AdminPlan), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/admin/plans/{id}", tags, summary: "Delete a plan nobody is on (instance admins)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const reorder = createRoute({ method: "put", path: "/admin/plans/order", tags, summary: "Set the order plans are shown in (instance admins)", request: { body: jsonBody(ReorderAdminPlansBody) }, responses: { 200: jsonRes(AdminPlans), ...errorResponses } });
const preview = createRoute({ method: "post", path: "/admin/plans/{id}/versions/preview", tags, summary: "What a new version would do to the orgs on the plan, before saving it (instance admins)", request: { params: IdParam, body: jsonBody(CreatePlanVersionBody) }, responses: { 200: jsonRes(PlanVersionPreview), ...errorResponses } });
const addVersion = createRoute({ method: "post", path: "/admin/plans/{id}/versions", tags, summary: "New prices or limits: a new version; orgs on older ones keep their price and the better limits (instance admins)", request: { params: IdParam, body: jsonBody(CreatePlanVersionBody) }, responses: { 200: jsonRes(z.object({ plan: AdminPlan, preview: PlanVersionPreview })), ...errorResponses } });
const stripePrices = createRoute({ method: "patch", path: "/admin/plans/{id}/versions/{version}/stripe", tags, summary: "Fill in or correct the Stripe price ids of a version nobody pays through yet (instance admins)", request: { params: VersionParam, body: jsonBody(UpdatePlanVersionStripeBody) }, responses: { 200: jsonRes(AdminPlan), ...errorResponses } });
const checkPrices = createRoute({ method: "get", path: "/admin/plans/{id}/versions/{version}/stripe", tags, summary: "What Stripe says about a version's price ids (instance admins)", request: { params: VersionParam }, responses: { 200: jsonRes(z.object({ checks: z.array(StripePriceCheck) })), ...errorResponses } });

/** Admin → Plans (docs/public/features/billing.md). Every change goes to the audit log. */
export function registerAdminPlanRoutes(v1: App, deps: AppDeps): void {
	const plans = new PlanAdmin(deps);

	v1.openapi(list, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await plans.list(), 200);
	});

	v1.openapi(create, async (c) => {
		const auth = requireInstanceAdmin(c);
		const body = c.req.valid("json");
		const created = await plans.create(body, auth.user.id);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.created", targetKind: "plan", targetId: created.id, payload: body });
		return c.json(created, 200);
	});

	v1.openapi(reorder, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { ids } = c.req.valid("json");
		await plans.reorder(ids);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.reordered", targetKind: "plan", payload: { ids } });
		return c.json(await plans.list(), 200);
	});

	v1.openapi(update, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		const body = c.req.valid("json");
		const updated = await plans.update(id, body);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.updated", targetKind: "plan", targetId: id, payload: body });
		return c.json(updated, 200);
	});

	v1.openapi(remove, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		await plans.remove(id);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.deleted", targetKind: "plan", targetId: id });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(preview, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await plans.preview(c.req.valid("param").id, c.req.valid("json")), 200);
	});

	v1.openapi(addVersion, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id } = c.req.valid("param");
		const body = c.req.valid("json");
		const saved = await plans.addVersion(id, body, auth.user.id);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.version_created", targetKind: "plan", targetId: id, payload: { ...body, version: saved.plan.versions[0]?.version, grandfathered: saved.preview.summary } });
		return c.json(saved, 200);
	});

	v1.openapi(stripePrices, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id, version } = c.req.valid("param");
		const body = c.req.valid("json");
		const updated = await plans.setStripePrices(id, version, body);
		await audit(deps, c, { actorId: auth.user.id, action: "plan.stripe_prices", targetKind: "plan", targetId: id, payload: { version, ...body } });
		return c.json(updated, 200);
	});

	v1.openapi(checkPrices, async (c) => {
		requireInstanceAdmin(c);
		const { id, version } = c.req.valid("param");
		return c.json({ checks: await plans.checkVersion(id, version) }, 200);
	});
}

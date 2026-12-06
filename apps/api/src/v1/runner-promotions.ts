import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ConfirmRunnerPromotionBody, Ok, RunnerPromotion, RunnerPromotionResult, SubmitRunnerPromotionBody } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { RunnerPromotions } from "../lib/runner-promotion.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["runners"];
const OrgRunnerParam = z.object({ org: z.string(), id: z.string() });
const IdParam = z.object({ id: z.string() });

const submitOrg = createRoute({
	method: "post",
	path: "/orgs/{org}/runners/{id}/promotion",
	tags,
	summary: "Submit an organization's runner to become official (instance admins who are admins of the org)",
	request: { params: OrgRunnerParam, body: jsonBody(SubmitRunnerPromotionBody) },
	responses: { 200: jsonRes(RunnerPromotion), ...errorResponses },
});
const withdrawOrg = createRoute({ method: "delete", path: "/orgs/{org}/runners/{id}/promotion", tags, summary: "Withdraw the open request to make an organization's runner official (instance admins)", request: { params: OrgRunnerParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const submitMe = createRoute({
	method: "post",
	path: "/me/runners/{id}/promotion",
	tags,
	summary: "Submit your own personal runner to become official (instance admins)",
	request: { params: IdParam, body: jsonBody(SubmitRunnerPromotionBody) },
	responses: { 200: jsonRes(RunnerPromotion), ...errorResponses },
});
const withdrawMe = createRoute({ method: "delete", path: "/me/runners/{id}/promotion", tags, summary: "Withdraw the open request to make your personal runner official (instance admins)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const list = createRoute({ method: "get", path: "/admin/runner-promotions", tags: ["admin"], summary: "Open requests to make a runner official, with what confirming would change (instance admins)", responses: { 200: jsonRes(z.object({ promotions: z.array(RunnerPromotion) })), ...errorResponses } });
const confirm = createRoute({
	method: "post",
	path: "/admin/runner-promotions/{id}/confirm",
	tags: ["admin"],
	summary: "Make the runner official, its hosting kept, off or the public edge (instance admins, the submitter included; audited)",
	request: { params: IdParam, body: jsonBody(ConfirmRunnerPromotionBody) },
	responses: { 200: jsonRes(RunnerPromotionResult), ...errorResponses },
});
const decline = createRoute({ method: "post", path: "/admin/runner-promotions/{id}/decline", tags: ["admin"], summary: "Decline a request to make a runner official; the runner is unchanged (instance admins)", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Promoting a runner to official (docs/runner.md, Promoting a runner). Every step is audited. */
export function registerRunnerPromotionRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const promotions = new RunnerPromotions(deps);

	/** An org's runner, for an instance admin who is also an admin of that org; another org's is not found. */
	const orgRunner = async (c: Context<AppEnv>, orgRef: string, id: string) => {
		const auth = requireInstanceAdmin(c);
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.orgId, scope.org.id), eq(runner.scope, "org")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return { row, auth };
	};
	/** The caller's own personal runner, for an instance admin. */
	const myRunner = async (c: Context<AppEnv>, id: string) => {
		const auth = requireInstanceAdmin(c);
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.scope, "personal"), eq(runner.ownerId, auth.user.id)));
		if (!row) throw new RequestError(404, "runner_not_found");
		return { row, auth };
	};

	const submit = async (c: Context<AppEnv>, row: typeof runner.$inferSelect, actorId: string, body: z.infer<typeof SubmitRunnerPromotionBody>) => {
		const p = await promotions.submit(row, actorId, body);
		await audit(deps, c, { actorId, action: "runner.promotion_requested", targetKind: "runner", targetId: row.id, payload: { promotionId: p.id, from: row.scope, orgId: row.orgId, tier: p.tier, hosting: p.hosting, releaseDomains: p.releaseDomains } });
		return promotions.dto(p);
	};
	const withdraw = async (c: Context<AppEnv>, row: typeof runner.$inferSelect, actorId: string) => {
		const p = await promotions.openFor(row.id);
		if (!p) throw new RequestError(404, "promotion_not_found", "This computer has no open request.");
		await promotions.close(p, actorId, "withdrawn");
		await audit(deps, c, { actorId, action: "runner.promotion_withdrawn", targetKind: "runner", targetId: row.id, payload: { promotionId: p.id } });
	};

	v1.openapi(submitOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const { row, auth } = await orgRunner(c, orgRef, id);
		return c.json(await submit(c, row, auth.user.id, c.req.valid("json")), 200);
	});
	v1.openapi(withdrawOrg, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const { row, auth } = await orgRunner(c, orgRef, id);
		await withdraw(c, row, auth.user.id);
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(submitMe, async (c) => {
		const { row, auth } = await myRunner(c, c.req.valid("param").id);
		return c.json(await submit(c, row, auth.user.id, c.req.valid("json")), 200);
	});
	v1.openapi(withdrawMe, async (c) => {
		const { row, auth } = await myRunner(c, c.req.valid("param").id);
		await withdraw(c, row, auth.user.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(list, async (c) => {
		requireInstanceAdmin(c);
		return c.json({ promotions: await promotions.listOpen() }, 200);
	});
	v1.openapi(confirm, async (c) => {
		const auth = requireInstanceAdmin(c);
		const p = await promotions.byId(c.req.valid("param").id);
		const body = c.req.valid("json");
		const result = await promotions.confirm(p, auth.user.id, body);
		await audit(deps, c, {
			actorId: auth.user.id,
			action: "runner.promotion_confirmed",
			targetKind: "runner",
			targetId: p.runnerId,
			payload: { promotionId: p.id, requestedBy: p.requestedBy, selfConfirmed: p.requestedBy === auth.user.id, from: p.fromScope, orgId: p.fromOrgId, name: result.runner.name, tier: body.tier, hosting: body.hosting, stoppedApps: result.stoppedApps, releasedDomains: result.releasedDomains, keptDomains: result.keptDomains },
		});
		return c.json(result, 200);
	});
	v1.openapi(decline, async (c) => {
		const auth = requireInstanceAdmin(c);
		const p = await promotions.byId(c.req.valid("param").id);
		await promotions.close(p, auth.user.id, "declined");
		await audit(deps, c, { actorId: auth.user.id, action: "runner.promotion_declined", targetKind: "runner", targetId: p.runnerId, payload: { promotionId: p.id, requestedBy: p.requestedBy } });
		return c.json({ ok: true as const }, 200);
	});
}

import { createRoute, z } from "@hono/zod-openapi";
import { ErrorBody } from "@yard/shared";
import { Billing, BillingCheckoutBody, BillingPlanBody, BillingRedirect } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { org } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { type OrgScope, requireOrgMember, requireOrgOwner } from "../lib/scope.ts";

const tags = ["billing"];
const OrgParam = z.object({ org: z.string().openapi({ description: "Organization id or slug" }) });
const responses = { ...errorResponses, 402: jsonRes(ErrorBody, "A plan is needed") };

const get = createRoute({ method: "get", path: "/orgs/{org}/billing", tags, summary: "The plan, seats in use and next charge (any member; owners manage it)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });
const checkout = createRoute({ method: "post", path: "/orgs/{org}/billing/checkout", tags, summary: "Start a subscription: a Stripe Checkout page (owners)", request: { params: OrgParam, body: jsonBody(BillingCheckoutBody) }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const portal = createRoute({ method: "post", path: "/orgs/{org}/billing/portal", tags, summary: "Payment method and invoices: Stripe's customer portal (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const plan = createRoute({ method: "post", path: "/orgs/{org}/billing/plan", tags, summary: "Change plan: an upgrade at once with proration, a downgrade at the end of the paid period (owners)", request: { params: OrgParam, body: jsonBody(BillingPlanBody) }, responses: { 200: jsonRes(Billing), ...responses } });
const pending = createRoute({ method: "delete", path: "/orgs/{org}/billing/pending", tags, summary: "Cancel a change scheduled for the end of the paid period (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });
const currentTerms = createRoute({ method: "post", path: "/orgs/{org}/billing/current-terms", tags, summary: "Leave earlier terms for the plan's current ones (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });

export function registerBillingRoutes(v1: App, deps: AppDeps): void {
	const { billing } = deps;

	v1.openapi(get, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await billing.summary(scope.org, { userId: scope.auth.user.id, role: scope.role }), 200);
	});

	v1.openapi(checkout, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		return c.json({ url: await billing.checkout(scope.org, body.plan, body.interval, scope.auth.user) }, 200);
	});

	v1.openapi(portal, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		return c.json({ url: await billing.portal(scope.org) }, 200);
	});

	/** The summary after a change, read again from the row. */
	const fresh = async (scope: OrgScope) => {
		const [row] = await deps.db.select().from(org).where(eq(org.id, scope.org.id));
		return billing.summary(row ?? scope.org, { userId: scope.auth.user.id, role: scope.role });
	};

	v1.openapi(plan, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		await billing.changePlan(scope.org, body.plan, body.interval);
		return c.json(await fresh(scope), 200);
	});

	v1.openapi(pending, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		await billing.cancelPending(scope.org);
		return c.json(await fresh(scope), 200);
	});

	v1.openapi(currentTerms, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		await billing.currentTerms(scope.org);
		return c.json(await fresh(scope), 200);
	});

	// Stripe's webhook: authenticated by its signature over the raw body, not by a session (like the GitHub one).
	v1.post("/webhooks/stripe", async (c) => {
		const raw = await c.req.text();
		if (!billing.verifySignature(raw, c.req.header("stripe-signature"))) return c.json({ error: "bad signature", code: "bad_signature" }, 400);
		let event: { type: string; data: { object: Record<string, unknown> } };
		try {
			event = JSON.parse(raw);
		} catch {
			return c.json({ error: "invalid payload", code: "invalid_request" }, 400);
		}
		await billing.handleEvent(event);
		return c.json({ received: true });
	});
}

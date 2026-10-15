import { createRoute, z } from "@hono/zod-openapi";
import { ErrorBody } from "@yard/shared";
import { Billing, BillingCheckoutBody, BillingLicenseBody, BillingRedirect, MyLicense } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { org } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireAuth } from "../middleware/auth.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { type OrgScope, requireOrgMember, requireOrgOwner } from "../lib/scope.ts";

const tags = ["billing"];
const OrgParam = z.object({ org: z.string().openapi({ description: "Organization id or slug" }) });
const LicenseParam = z.object({ id: z.string() });
const OrgLicenseParam = OrgParam.extend({ id: z.string() });
const responses = { ...errorResponses, 402: jsonRes(ErrorBody, "A license is needed") };

const mine = createRoute({ method: "get", path: "/me/license", tags, summary: "Your licenses: whether you can edit, and what a license costs", responses: { 200: jsonRes(MyLicense), ...responses } });
const mineCheckout = createRoute({ method: "post", path: "/me/license/checkout", tags, summary: "Buy your own license: a Stripe Checkout page", request: { body: jsonBody(BillingCheckoutBody) }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const minePortal = createRoute({ method: "post", path: "/me/license/portal", tags, summary: "Payment method and invoices of your own licenses: Stripe's customer portal", responses: { 200: jsonRes(BillingRedirect), ...responses } });
const mineCancel = createRoute({ method: "post", path: "/me/licenses/{id}/cancel", tags, summary: "End your license at the end of the paid period", request: { params: LicenseParam }, responses: { 200: jsonRes(MyLicense), ...responses } });
const mineResume = createRoute({ method: "post", path: "/me/licenses/{id}/resume", tags, summary: "Keep a license you set to end", request: { params: LicenseParam }, responses: { 200: jsonRes(MyLicense), ...responses } });

const get = createRoute({ method: "get", path: "/orgs/{org}/billing", tags, summary: "Who can edit, the licenses the org pays for, and Enterprise (any member; owners manage it)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });
const checkout = createRoute({ method: "post", path: "/orgs/{org}/billing/checkout", tags, summary: "Start Enterprise for every member: a Stripe Checkout page (owners)", request: { params: OrgParam, body: jsonBody(BillingCheckoutBody) }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const portal = createRoute({ method: "post", path: "/orgs/{org}/billing/portal", tags, summary: "Payment method and invoices: Stripe's customer portal (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const payLicense = createRoute({ method: "post", path: "/orgs/{org}/billing/licenses", tags, summary: "Pay for a member's license, theirs in every organization: a Stripe Checkout page (owners)", request: { params: OrgParam, body: jsonBody(BillingLicenseBody) }, responses: { 200: jsonRes(BillingRedirect), ...responses } });
const cancelLicense = createRoute({ method: "post", path: "/orgs/{org}/billing/licenses/{id}/cancel", tags, summary: "Stop paying for a license at the end of the paid period (owners)", request: { params: OrgLicenseParam }, responses: { 200: jsonRes(Billing), ...responses } });
const resumeLicense = createRoute({ method: "post", path: "/orgs/{org}/billing/licenses/{id}/resume", tags, summary: "Keep paying for a license set to end (owners)", request: { params: OrgLicenseParam }, responses: { 200: jsonRes(Billing), ...responses } });
const cancel = createRoute({ method: "post", path: "/orgs/{org}/billing/cancel", tags, summary: "End Enterprise at the end of the paid period (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });
const pending = createRoute({ method: "delete", path: "/orgs/{org}/billing/pending", tags, summary: "Keep Enterprise after cancelling it (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });
const currentTerms = createRoute({ method: "post", path: "/orgs/{org}/billing/current-terms", tags, summary: "Leave earlier Enterprise terms for the current ones (owners)", request: { params: OrgParam }, responses: { 200: jsonRes(Billing), ...responses } });

export function registerBillingRoutes(v1: App, deps: AppDeps): void {
	const { billing } = deps;

	v1.openapi(mine, async (c) => {
		const auth = requireAuth(c);
		return c.json(await billing.myLicense(auth.user.id), 200);
	});

	v1.openapi(mineCheckout, async (c) => {
		const auth = requireAuth(c);
		return c.json({ url: await billing.checkoutLicense({ kind: "self", user: auth.user }, c.req.valid("json").interval) }, 200);
	});

	v1.openapi(minePortal, async (c) => {
		const auth = requireAuth(c);
		return c.json({ url: await billing.licensePortal(auth.user.id) }, 200);
	});

	v1.openapi(mineCancel, async (c) => {
		const auth = requireAuth(c);
		await billing.cancelLicense(c.req.valid("param").id, { userId: auth.user.id });
		return c.json(await billing.myLicense(auth.user.id), 200);
	});

	v1.openapi(mineResume, async (c) => {
		const auth = requireAuth(c);
		await billing.cancelLicense(c.req.valid("param").id, { userId: auth.user.id }, true);
		return c.json(await billing.myLicense(auth.user.id), 200);
	});

	v1.openapi(get, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await billing.summary(scope.org, { userId: scope.auth.user.id, role: scope.role }), 200);
	});

	v1.openapi(checkout, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		return c.json({ url: await billing.checkoutEnterprise(scope.org, c.req.valid("json").interval, scope.auth.user) }, 200);
	});

	v1.openapi(portal, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		return c.json({ url: await billing.portal(scope.org) }, 200);
	});

	v1.openapi(payLicense, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		return c.json({ url: await billing.checkoutLicense({ kind: "org", org: scope.org, holderId: body.userId, by: scope.auth.user }, body.interval) }, 200);
	});

	/** The summary after a change, read again from the row. */
	const fresh = async (scope: OrgScope) => {
		const [row] = await deps.db.select().from(org).where(eq(org.id, scope.org.id));
		return billing.summary(row ?? scope.org, { userId: scope.auth.user.id, role: scope.role });
	};

	v1.openapi(cancelLicense, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgOwner(c, params.org);
		await billing.cancelLicense(params.id, { orgId: scope.org.id });
		return c.json(await fresh(scope), 200);
	});

	v1.openapi(resumeLicense, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgOwner(c, params.org);
		await billing.cancelLicense(params.id, { orgId: scope.org.id }, true);
		return c.json(await fresh(scope), 200);
	});

	v1.openapi(cancel, async (c) => {
		const scope = await requireOrgOwner(c, c.req.valid("param").org);
		await billing.cancelEnterprise(scope.org);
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

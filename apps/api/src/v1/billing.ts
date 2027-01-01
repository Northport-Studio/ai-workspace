/**
 * Billing (plan O, O26–O27; DM33). The plan, run minutes and Yard Cloud backup of an org, and the public price list.
 * With no provider (`BILLING_PROVIDER=none`, Q31) everything reads, and nothing can be bought: checkout, the portal
 * and the webhook answer 404, and turning backup on answers 402 `billing_disabled` (DM33). Only org admins see an
 * org's billing; none of the writes take an API key (`keyRefusal`).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { BackupState, BillingCheckoutBody, BillingRedirect, OrgBilling, Pricing, PutBackupBody, RunMinutes, RunMinutesHistory } from "@yard/shared/contract";
import { and, desc, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import type { Db } from "../db/client.ts";
import { backupSubscription, orgPlan, runMinuteUsage } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { periodOf } from "../lib/billing/metering.ts";
import { billingProvider, includedMinutes, PRICING } from "../lib/billing/provider.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin } from "../lib/scope.ts";

const tags = ["billing"];
const OrgParam = z.object({ org: z.string() });

const pricing = createRoute({ method: "get", path: "/pricing", tags, summary: "Plans and prices (public)", responses: { 200: jsonRes(Pricing), ...errorResponses } });
const get = createRoute({ method: "get", path: "/orgs/{org}/billing", tags, summary: "The org's plan, this month's run minutes, backup and invoices (org admins)", request: { params: OrgParam }, responses: { 200: jsonRes(OrgBilling), ...errorResponses } });
const checkout = createRoute({ method: "post", path: "/orgs/{org}/billing/checkout", tags, summary: "Start buying a plan; 404 when the server has no billing provider", request: { params: OrgParam, body: jsonBody(BillingCheckoutBody) }, responses: { 200: jsonRes(BillingRedirect), ...errorResponses } });
const portal = createRoute({ method: "post", path: "/orgs/{org}/billing/portal", tags, summary: "The provider's page for payment details and invoices; 404 without a provider", request: { params: OrgParam }, responses: { 200: jsonRes(BillingRedirect), ...errorResponses } });
const backup = createRoute({ method: "put", path: "/orgs/{org}/backup", tags, summary: "Turn Yard Cloud backup on or off; 402 billing_disabled without a provider", request: { params: OrgParam, body: jsonBody(PutBackupBody) }, responses: { 200: jsonRes(BackupState), ...errorResponses } });
const webhook = createRoute({ method: "post", path: "/billing/webhook", tags, summary: "The billing provider's events; 404 without a provider", responses: { 200: jsonRes(z.object({ ok: z.boolean() })), ...errorResponses } });
const runMinutes = createRoute({ method: "get", path: "/orgs/{org}/usage/run-minutes", tags, summary: "Remote-run minutes by month, newest first (org admins)", request: { params: OrgParam }, responses: { 200: jsonRes(RunMinutesHistory), ...errorResponses } });

const noBilling = () => new RequestError(404, "not_found", "Billing is not set up on this server.");

export async function planOf(db: Db, orgId: string): Promise<typeof orgPlan.$inferSelect> {
	const [row] = await db.select().from(orgPlan).where(eq(orgPlan.orgId, orgId));
	if (row) return row;
	// An org made after the backfill: it gets its plan on first read.
	const [made] = await db.insert(orgPlan).values({ orgId }).onConflictDoNothing().returning();
	return made ?? (await db.select().from(orgPlan).where(eq(orgPlan.orgId, orgId)))[0]!;
}

export async function backupOf(db: Db, orgId: string): Promise<BackupState> {
	const [row] = await db.select().from(backupSubscription).where(eq(backupSubscription.orgId, orgId));
	return { status: row?.status ?? "off", sizeGb: row?.sizeGb ?? 100, retentionDays: row?.retentionDays ?? 30 };
}

async function usageOf(db: Db, orgId: string, plan: Parameters<typeof includedMinutes>[0], period = periodOf(new Date())): Promise<RunMinutes> {
	const [row] = await db.select().from(runMinuteUsage).where(and(eq(runMinuteUsage.orgId, orgId), eq(runMinuteUsage.period, period)));
	return { period, minutes: row?.minutes ?? 0, boxMinutes: row?.boxMinutes ?? 0, included: includedMinutes(plan) };
}

export function registerBillingRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const provider = billingProvider(deps.env);

	v1.openapi(pricing, (c) => c.json(PRICING, 200));

	v1.openapi(get, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const plan = await planOf(db, scope.org.id);
		return c.json(
			{
				configured: provider.configured,
				provider: provider.name,
				plan: plan.plan,
				interval: plan.interval,
				status: plan.status,
				trialEndsAt: plan.trialEndsAt?.toISOString() ?? null,
				usage: await usageOf(db, scope.org.id, plan.plan),
				backup: await backupOf(db, scope.org.id),
				invoices: provider.configured ? await provider.invoices(scope.org.id) : [],
			},
			200,
		);
	});

	v1.openapi(checkout, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		if (!provider.configured) throw noBilling();
		const body = c.req.valid("json");
		const url = await provider.checkout(scope.org.id, body.plan, body.interval);
		if (!url) throw noBilling();
		return c.json({ url }, 200);
	});

	v1.openapi(portal, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		if (!provider.configured) throw noBilling();
		const url = await provider.portal(scope.org.id);
		if (!url) throw noBilling();
		return c.json({ url }, 200);
	});

	v1.openapi(backup, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		// DM33: backup is paid for, so with no provider it cannot be turned on (turning it off always works).
		if (body.on && !provider.configured) throw new RequestError(402, "billing_disabled", "Billing is not set up on this server, so Yard Cloud backup is not available.");
		const status = body.on ? "active" : "off";
		const sizeGb = body.sizeGb ?? 100;
		await db
			.insert(backupSubscription)
			.values({ orgId: scope.org.id, status, sizeGb })
			.onConflictDoUpdate({ target: backupSubscription.orgId, set: { status, ...(body.sizeGb ? { sizeGb } : {}) } });
		await audit(deps, c, { actorId: scope.auth.user.id, action: body.on ? "backup.on" : "backup.off", targetKind: "org", targetId: scope.org.id, payload: { sizeGb } });
		return c.json(await backupOf(db, scope.org.id), 200);
	});

	v1.openapi(webhook, async (c) => {
		if (!provider.configured) throw noBilling();
		return c.json({ ok: true }, 200);
	});

	v1.openapi(runMinutes, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const plan = await planOf(db, scope.org.id);
		const rows = await db.select().from(runMinuteUsage).where(eq(runMinuteUsage.orgId, scope.org.id)).orderBy(desc(runMinuteUsage.period)).limit(24);
		const included = includedMinutes(plan.plan);
		const current = periodOf(new Date());
		const periods = rows.map((r) => ({ period: r.period, minutes: r.minutes, boxMinutes: r.boxMinutes, included }));
		if (!periods.some((p) => p.period === current)) periods.unshift({ period: current, minutes: 0, boxMinutes: 0, included });
		return c.json({ periods }, 200);
	});
}

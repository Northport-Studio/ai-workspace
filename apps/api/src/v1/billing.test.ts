/**
 * Licenses (docs/public/features/billing.md): anyone joins any organization and reads; an org's owners and whoever
 * created a workspace edit it for free; everyone else edits with a license, which is theirs in every organization
 * whoever pays for it; Enterprise licenses an org's own members there only; hosted domains need a license; and
 * Stripe's signed webhook is what makes a license or sets an org's plan.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { DEFAULT_ALERT_SETTINGS, FlowStep } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { chat, flow, license, org, orgMember, planVersion, user, workspace } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { assertHostedDomains } from "../lib/licenses.ts";
import { importLegacyStripePrices, invalidatePlans, plansOf } from "../lib/plans.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const SECRET = "whsec_test_secret";
const PRICES = {
	STRIPE_PRICE_TEAM2_MONTH: "price_team2_m",
	STRIPE_PRICE_TEAM2_YEAR: "price_team2_y",
	STRIPE_PRICE_TEAM5_MONTH: "price_team5_m",
	STRIPE_PRICE_TEAM5_YEAR: "price_team5_y",
	STRIPE_PRICE_TEAM10_MONTH: "price_team10_m",
	STRIPE_PRICE_TEAM10_YEAR: "price_team10_y",
	STRIPE_PRICE_BUSINESS_MONTH: "price_business_m",
	STRIPE_PRICE_BUSINESS_YEAR: "price_business_y",
};

/** A stand-in Stripe: records what it was asked and answers like the real one, as far as billing.ts reads it. */
const calls: { method: string; path: string; form: URLSearchParams }[] = [];
type Sub = { id: string; customer: string; status: string; current_period_end: number; cancel_at_period_end?: boolean; schedule?: string | null; metadata: Record<string, string>; items: { data: { id: string; price: { id: string }; quantity?: number }[] } };
const subscriptions = new Map<string, Sub>();
let customers = 0;
const stripe = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const form = new URLSearchParams(req.method === "GET" ? url.search : await req.text());
		calls.push({ method: req.method, path: url.pathname, form });
		if (req.headers.get("authorization") !== "Bearer sk_test_key") return Response.json({ error: { message: "bad key" } }, { status: 401 });
		if (url.pathname === "/v1/customers") return Response.json({ id: `cus_${++customers}` });
		if (url.pathname === "/v1/checkout/sessions") return Response.json({ url: "https://checkout.stripe.test/c/1" });
		if (url.pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.test/p/1" });
		const sub = url.pathname.match(/^\/v1\/subscriptions\/(\w+)$/);
		if (sub) {
			const found = subscriptions.get(sub[1]!);
			if (!found) return Response.json({ error: { message: "no such subscription" } }, { status: 404 });
			if (req.method === "POST" && form.get("items[0][price]")) found.items.data[0]!.price.id = form.get("items[0][price]")!;
			if (req.method === "POST" && form.get("items[0][quantity]")) found.items.data[0]!.quantity = Number(form.get("items[0][quantity]"));
			if (req.method === "POST" && form.get("cancel_at_period_end")) found.cancel_at_period_end = form.get("cancel_at_period_end") === "true";
			if (req.method === "DELETE") found.status = "canceled";
			return Response.json(found);
		}
		return Response.json({ error: { message: "unknown" } }, { status: 404 });
	},
});

const sign = (payload: string, secret = SECRET, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;

let t: TestApp;
let off: TestApp;
beforeAll(async () => {
	const stripeEnv = { STRIPE_API_URL: `http://127.0.0.1:${stripe.port}`, STRIPE_SECRET_KEY: "sk_test_key", STRIPE_WEBHOOK_SECRET: SECRET, ...PRICES };
	t = await createTestApp({ BILLING: "1", ...stripeEnv });
	off = await createTestApp({ ...stripeEnv, BILLING: "0" });
	// The prices the instance had in its STRIPE_PRICE_* variables before plans were data: copied in once.
	expect(await importLegacyStripePrices(t.deps.db, PRICES)).toBe(4);
	// The admin pasted the license and Enterprise prices in Admin → Plans.
	await t.deps.db.update(planVersion).set({ stripePriceMonth: "price_license_m", stripePriceYear: "price_license_y" }).where(eq(planVersion.id, "plv_license_1"));
	await t.deps.db.update(planVersion).set({ stripePriceMonth: "price_ent_m", stripePriceYear: "price_ent_y" }).where(eq(planVersion.id, "plv_enterprise_1"));
	invalidatePlans(t.deps.db);
});
afterAll(async () => {
	await t.close();
	await off.close();
	stripe.stop(true);
});

let n = 0;
/** A signed-up owner and their new organization. */
async function newOrg(app: TestApp, owner?: TestUser): Promise<{ owner: TestUser; orgId: string }> {
	const who = owner ?? (await app.signUp(`owner-${++n}@northport.dev`, "Henrik"));
	const created = await body(await who.post("/v1/orgs", { name: `Northport ${++n}` }));
	return { owner: who, orgId: created.id };
}

/** Someone who joins through an invite with this role (a new account, or `person` when given). */
async function join(app: TestApp, owner: TestUser, orgId: string, role: "admin" | "member" | "viewer", person?: TestUser): Promise<TestUser> {
	const email = person ? undefined : `${role}-${++n}@northport.dev`;
	const created = await owner.post(`/v1/orgs/${orgId}/invites`, email ? { email, role } : { role });
	if (created.status !== 200) throw new Error(`invite: ${created.status} ${await created.text()}`);
	const who = person ?? (await app.signUp(email!));
	const accepted = await who.post(`/v1/invites/${(await body(created)).url.split("/invite/")[1]}/accept`, {});
	if (accepted.status !== 200) throw new Error(`accept: ${accepted.status} ${await accepted.text()}`);
	return who;
}

/** Members without the API: people who never sign in. */
async function filler(app: TestApp, orgId: string, count: number, role: "member" | "viewer" = "member"): Promise<void> {
	for (let i = 0; i < count; i++) {
		const [u] = await app.deps.db.insert(user).values({ email: `filler-${++n}@northport.dev`, name: `Filler ${n}`, passwordHash: "x" }).returning();
		await app.deps.db.insert(orgMember).values({ orgId, userId: u!.id, role });
	}
}

/** Gives someone a license without Stripe: their own, or paid by an org. */
async function grant(app: TestApp, userId: string, extra: Partial<typeof license.$inferInsert> = {}) {
	const [row] = await app.deps.db.insert(license).values({ userId, planVersionId: "plv_license_1", interval: "month", status: "active", ...extra }).returning();
	return row!;
}

/** Puts an org on a plan's current terms, as checkout would (without Stripe). */
async function setPlan(app: TestApp, orgId: string, plan: string, billingStatus: "none" | "active" | "past_due" | "ended" = "active", extra: Partial<typeof org.$inferInsert> = {}) {
	const v = (await plansOf(app.deps.db)).byId.get(plan)!.current;
	await app.deps.db.update(org).set({ plan, planVersionId: v.id, limits: v.limits, grandfathered: false, billingStatus, ...extra }).where(eq(org.id, orgId));
}

/** An org paying monthly through Stripe, with a subscription the stand-in knows (`sub_<key>`). */
async function subscribed(orgId: string, key: string, plan: string, price: string, quantity = 1) {
	const end = Math.floor(Date.now() / 1000) + 86400;
	subscriptions.set(`sub_${key}`, { id: `sub_${key}`, customer: `cus_${key}`, status: "active", current_period_end: end, metadata: { orgId }, items: { data: [{ id: `si_${key}`, price: { id: price }, quantity }] } });
	await setPlan(t, orgId, plan, "active", { planInterval: "month", stripeCustomerId: `cus_${key}`, stripeSubscriptionId: `sub_${key}`, planRenewsAt: new Date(end * 1000), licenseSeats: plan === "enterprise" ? quantity : null });
}

/** A ready workspace (no runner) with a chat and a scheduled flow that is due. */
async function workspaceOf(app: TestApp, orgId: string, createdBy: string) {
	const { db } = app.deps;
	const [ws] = await db.insert(workspace).values({ orgId, slug: `ws-${++n}`, name: "Asset library", status: "ready", createdBy }).returning();
	const [ch] = await db.insert(chat).values({ workspaceId: ws!.id }).returning();
	const [f] = await db
		.insert(flow)
		.values({ orgId, workspaceId: ws!.id, name: "API health", steps: [FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "https://api.northport.dev/health" })], schedule: "1m", active: true, nextRunAt: new Date(Date.now() - 1000), webhookToken: crypto.randomUUID(), alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE })
		.returning();
	return { ws: ws!, chatId: ch!.id, flowId: f!.id };
}

/** A write, a run and an agent turn, as one person; returns each status. */
async function tryWrites(person: TestUser, w: { ws: { id: string }; chatId: string; flowId: string }) {
	return {
		write: (await person.patch(`/v1/monitors/flows/${w.flowId}`, { name: "API health" })).status,
		run: (await person.post(`/v1/monitors/flows/${w.flowId}/run`, {})).status,
		turn: (await person.post(`/v1/chats/${w.chatId}/messages`, { text: "hello" })).status,
	};
}

const refused = (s: number) => s === 401 || s === 402 || s === 403 || s === 404;
const allowed = (w: { write: number; run: number; turn: number }) => ![w.write, w.run, w.turn].some(refused);

async function hook(type: string, object: unknown) {
	const payload = JSON.stringify({ type, data: { object } });
	const res = await t.request("/v1/webhooks/stripe", { method: "POST", body: payload, headers: { "stripe-signature": sign(payload) }, origin: null });
	expect(res.status).toBe(200);
}

describe("who can edit", () => {
	test("anyone can join; without a license a member reads but gets 402 on writes, runs, agent turns and new workspaces; the owner edits for free", async () => {
		const { owner, orgId } = await newOrg(t);
		// Invites are never limited: as many editors and viewers as you like, on the free plan.
		const sam = await join(t, owner, orgId, "member");
		await join(t, owner, orgId, "admin");
		for (let i = 0; i < 3; i++) await join(t, owner, orgId, "viewer");
		const w = await workspaceOf(t, orgId, owner.id);
		expect(allowed(await tryWrites(owner, w))).toBe(true);
		expect((await sam.get(`/v1/workspaces/${w.ws.id}`)).status).toBe(200);
		expect(await tryWrites(sam, w)).toEqual({ write: 402, run: 402, turn: 402 });
		const refusal = await body(await sam.patch(`/v1/monitors/flows/${w.flowId}`, { name: "x" }));
		expect(refusal).toMatchObject({ code: "plan_required", plan: "license" });
		expect(refusal.error).toContain("editing needs a license");
		const create = await sam.post(`/v1/orgs/${orgId}/workspaces`, { name: "Mine", runnerId: "rnr_none" });
		expect(create.status).toBe(402);
		const summary = await body(await sam.get(`/v1/orgs/${orgId}/billing`));
		expect(summary.caller).toEqual({ licensed: false, via: null, free: false, readOnly: true });
		expect(summary.people.find((p: { userId: string }) => p.userId === owner.id)).toMatchObject({ licensed: true, via: null });
		expect(summary.people).toHaveLength(3);
	}, 60_000);

	test("whoever created a workspace edits it without a license, and only that one", async () => {
		const { owner, orgId } = await newOrg(t);
		const sam = await join(t, owner, orgId, "member");
		const mine = await workspaceOf(t, orgId, sam.id);
		const theirs = await workspaceOf(t, orgId, owner.id);
		expect(allowed(await tryWrites(sam, mine))).toBe(true);
		expect(await tryWrites(sam, theirs)).toEqual({ write: 402, run: 402, turn: 402 });
		const list = await body(await sam.get(`/v1/orgs/${orgId}/workspaces`));
		const roleOf = (id: string) => list.workspaces.find((x: { id: string }) => x.id === id)?.role;
		expect(roleOf(theirs.ws.id)).toBe("viewer");
		expect(roleOf(mine.ws.id)).not.toBe("viewer");
	}, 60_000);

	test("a license counts in every organization, whoever pays for it; an expired carried license does not", async () => {
		const a = await newOrg(t);
		const b = await newOrg(t);
		const sam = await join(t, a.owner, a.orgId, "member");
		await join(t, b.owner, b.orgId, "member", sam);
		const wa = await workspaceOf(t, a.orgId, a.owner.id);
		const wb = await workspaceOf(t, b.orgId, b.owner.id);
		const carried = await grant(t, sam.id, { paidByOrgId: a.orgId, expiresAt: new Date(Date.now() - 1000) });
		expect((await tryWrites(sam, wb)).write).toBe(402);
		await t.deps.db.delete(license).where(eq(license.id, carried.id));
		// Org A pays for Sam's license: Sam edits in B too.
		await grant(t, sam.id, { paidByOrgId: a.orgId });
		expect(allowed(await tryWrites(sam, wa))).toBe(true);
		expect(allowed(await tryWrites(sam, wb))).toBe(true);
		expect((await body(await sam.get(`/v1/orgs/${b.orgId}/billing`))).caller).toMatchObject({ licensed: true, via: "org" });
		expect((await body(await sam.get("/v1/me/license"))).licensed).toBe(true);
	}, 60_000);

	test("Enterprise licenses the org's own members there, and nowhere else", async () => {
		const a = await newOrg(t);
		const b = await newOrg(t);
		const sam = await join(t, a.owner, a.orgId, "member");
		await join(t, b.owner, b.orgId, "member", sam);
		await subscribed(a.orgId, "ent_cover", "enterprise", "price_ent_m", 10);
		const wa = await workspaceOf(t, a.orgId, a.owner.id);
		const wb = await workspaceOf(t, b.orgId, b.owner.id);
		expect(allowed(await tryWrites(sam, wa))).toBe(true);
		expect((await tryWrites(sam, wb)).write).toBe(402);
		const summary = await body(await a.owner.get(`/v1/orgs/${a.orgId}/billing`));
		expect(summary.enterprise).toMatchObject({ plan: "enterprise", seats: 10, minSeats: 10, nextChargeCents: 14990, status: "active" });
		expect(summary.people.find((p: { userId: string }) => p.userId === sam.id)).toMatchObject({ licensed: true, via: "enterprise" });
	}, 60_000);

	test("an instance admin gives a license for free: it counts everywhere, the holder cannot cancel it, and taking it back ends it", async () => {
		const a = await newOrg(t);
		const b = await newOrg(t);
		const sam = await join(t, a.owner, a.orgId, "member");
		await join(t, b.owner, b.orgId, "member", sam);
		const wb = await workspaceOf(t, b.orgId, b.owner.id);
		const staff = await t.signUp(`staff-${++n}@northport.dev`);
		await t.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, staff.id));
		expect((await sam.put(`/v1/admin/users/${sam.id}/license`, { expiresAt: null })).status).toBe(403);
		expect((await staff.put(`/v1/admin/users/${sam.id}/license`, { expiresAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
		const given = await body(await staff.put(`/v1/admin/users/${sam.id}/license`, { expiresAt: null }));
		expect(given.license).toEqual({ free: true, expiresAt: null });
		expect(allowed(await tryWrites(sam, wb))).toBe(true);
		// Given again with an end date: the same license, now ending then.
		const until = new Date(Date.now() + 30 * 86_400_000).toISOString();
		expect((await body(await staff.put(`/v1/admin/users/${sam.id}/license`, { expiresAt: until }))).license).toEqual({ free: true, expiresAt: until });
		const mine = await body(await sam.get("/v1/me/license"));
		expect(mine.licensed).toBe(true);
		expect(mine.licenses).toHaveLength(1);
		expect(mine.licenses[0]).toMatchObject({ free: true, paidBy: "self", expiresAt: until });
		expect(await body(await sam.post(`/v1/me/licenses/${mine.licenses[0].id}/cancel`, {}))).toMatchObject({ code: "license_free" });
		expect((await staff.delete(`/v1/admin/users/${sam.id}/license`)).status).toBe(200);
		expect((await tryWrites(sam, wb)).write).toBe(402);
		expect(await body(await staff.delete(`/v1/admin/users/${sam.id}/license`))).toMatchObject({ code: "no_free_license" });
		// Someone with a lasting license they pay for needs no free one.
		await grant(t, sam.id);
		expect(await body(await staff.put(`/v1/admin/users/${sam.id}/license`, { expiresAt: null }))).toMatchObject({ code: "already_licensed" });
	}, 60_000);

	test("a viewer gets 403 on writes whatever their license", async () => {
		const { owner, orgId } = await newOrg(t);
		const viewer = await join(t, owner, orgId, "viewer");
		await grant(t, viewer.id);
		const w = await workspaceOf(t, orgId, owner.id);
		expect(await tryWrites(viewer, w)).toEqual({ write: 403, run: 403, turn: 403 });
	}, 60_000);

	test("with BILLING=0 nothing is limited", async () => {
		const { owner, orgId } = await newOrg(off);
		const sam = await join(off, owner, orgId, "member");
		const w = await workspaceOf(off, orgId, owner.id);
		expect(allowed(await tryWrites(sam, w))).toBe(true);
		expect((await body(await sam.get(`/v1/orgs/${orgId}/billing`))).caller).toMatchObject({ licensed: true, readOnly: false });
	}, 60_000);

	test("hosted domains are for licensed people only, owners included", async () => {
		const { owner, orgId } = await newOrg(t);
		const [row] = await t.deps.db.select().from(org).where(eq(org.id, orgId));
		await expect(assertHostedDomains(t.deps.db, row!, owner.id)).rejects.toMatchObject({ status: 402, code: "plan_required" });
		await grant(t, owner.id);
		await assertHostedDomains(t.deps.db, row!, owner.id);
		await assertHostedDomains(off.deps.db, row!, "usr_nobody");
	});
});

describe("plans", () => {
	test("GET /v1/plans lists Free, License ($19.99) and Enterprise ($14.99 a seat, from 10 seats); the team plans are archived", async () => {
		const res = await t.request("/v1/plans", { origin: null });
		expect(res.status).toBe(200);
		const list = await body(res);
		expect(list.plans.map((p: { id: string; monthlyCents: number; yearlyCents: number; currency: string; limits: unknown }) => [p.id, p.monthlyCents, p.yearlyCents, p.currency, p.limits])).toEqual([
			["free", 0, 0, "usd", { minSeats: 1, coversOrg: false }],
			["license", 1999, 19990, "usd", { minSeats: 1, coversOrg: false }],
			["enterprise", 1499, 14990, "usd", { minSeats: 10, coversOrg: true }],
		]);
		const etag = res.headers.get("etag")!;
		expect((await t.request("/v1/plans", { origin: null, headers: { "if-none-match": etag } })).status).toBe(304);
	});
});

describe("Stripe", () => {
	test("a person buys their own license: checkout, the webhook makes it, a second is refused, cancelling ends it at the period's end", async () => {
		const sam = await t.signUp(`sam-${++n}@northport.dev`, "Sam");
		calls.length = 0;
		const res = await sam.post("/v1/me/license/checkout", { interval: "year" });
		expect(res.status).toBe(200);
		const session = calls.find((c) => c.path === "/v1/checkout/sessions")!;
		expect(session.form.get("line_items[0][price]")).toBe("price_license_y");
		expect(session.form.get("line_items[0][quantity]")).toBe("1");
		expect(session.form.get("subscription_data[metadata][kind]")).toBe("license");
		expect(session.form.get("subscription_data[metadata][userId]")).toBe(sam.id);
		expect(session.form.get("success_url")).toContain("/account/license");
		const customer = session.form.get("customer")!;

		const sub: Sub = { id: `sub_self_${n}`, customer, status: "active", current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { kind: "license", userId: sam.id, paidByOrgId: "", planVersionId: "plv_license_1", createdBy: sam.id }, items: { data: [{ id: "si_self", price: { id: "price_license_y" } }] } };
		subscriptions.set(sub.id, sub);
		await hook("customer.subscription.created", sub);
		const mine = await body(await sam.get("/v1/me/license"));
		expect(mine).toMatchObject({ licensed: true, hasCustomer: true, plan: { id: "license", monthlyCents: 1999 } });
		expect(mine.licenses[0]).toMatchObject({ paidBy: "self", interval: "year", status: "active", cancelAtPeriodEnd: false });

		const again = await sam.post("/v1/me/license/checkout", { interval: "month" });
		expect(again.status).toBe(409);
		expect((await body(again)).code).toBe("already_licensed");

		const cancelled = await body(await sam.post(`/v1/me/licenses/${mine.licenses[0].id}/cancel`, {}));
		expect(cancelled.licenses[0]).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
		expect(cancelled.licensed).toBe(true);
		await hook("customer.subscription.deleted", { ...sub, status: "canceled" });
		expect((await body(await sam.get("/v1/me/license"))).licensed).toBe(false);
		expect((await body(await sam.post("/v1/me/license/portal", {}))).url).toBe("https://billing.stripe.test/p/1");
	});

	test("an owner pays for a member's license: checkout on the org's customer, then it shows in Settings → Billing; only owners, only members", async () => {
		const { owner, orgId } = await newOrg(t);
		const sam = await join(t, owner, orgId, "member");
		const admin = await join(t, owner, orgId, "admin");
		expect((await admin.post(`/v1/orgs/${orgId}/billing/licenses`, { userId: sam.id })).status).toBe(403);
		expect((await owner.post(`/v1/orgs/${orgId}/billing/licenses`, { userId: "usr_stranger" })).status).toBe(404);
		calls.length = 0;
		expect((await owner.post(`/v1/orgs/${orgId}/billing/licenses`, { userId: sam.id })).status).toBe(200);
		const session = calls.find((c) => c.path === "/v1/checkout/sessions")!;
		expect(session.form.get("subscription_data[metadata][paidByOrgId]")).toBe(orgId);
		expect(session.form.get("line_items[0][price]")).toBe("price_license_m");
		const [row] = await t.deps.db.select().from(org).where(eq(org.id, orgId));
		expect(session.form.get("customer")).toBe(row!.stripeCustomerId!);

		const sub: Sub = { id: `sub_paid_${n}`, customer: row!.stripeCustomerId!, status: "active", current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { kind: "license", userId: sam.id, paidByOrgId: orgId, planVersionId: "plv_license_1", createdBy: owner.id }, items: { data: [{ id: "si_paid", price: { id: "price_license_m" } }] } };
		subscriptions.set(sub.id, sub);
		await hook("checkout.session.completed", { customer: sub.customer, subscription: sub.id, metadata: sub.metadata });
		const summary = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
		expect(summary.licenses).toHaveLength(1);
		expect(summary.licenses[0]).toMatchObject({ userId: sam.id, paidBy: "org", status: "active" });
		expect(summary.people.find((p: { userId: string }) => p.userId === sam.id)).toMatchObject({ licensed: true, via: "org" });
		// The org's own row is untouched: it bought a license, not a plan.
		expect((await t.deps.db.select().from(org).where(eq(org.id, orgId)))[0]).toMatchObject({ plan: "free", billingStatus: "none" });

		const cancelled = await body(await owner.post(`/v1/orgs/${orgId}/billing/licenses/${summary.licenses[0].id}/cancel`, {}));
		expect(cancelled.licenses[0].cancelAtPeriodEnd).toBe(true);
		const resumed = await body(await owner.post(`/v1/orgs/${orgId}/billing/licenses/${summary.licenses[0].id}/resume`, {}));
		expect(resumed.licenses[0].cancelAtPeriodEnd).toBe(false);
		// A failed payment keeps the license while Stripe retries.
		await hook("invoice.payment_failed", { customer: sub.customer, subscription: sub.id });
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).licenses[0]).toMatchObject({ status: "past_due" });
		expect((await body(await sam.get("/v1/me/license"))).licensed).toBe(true);
	});

	test("Enterprise bills at least 10 seats, follows the members who can edit, and ends at the period's end when cancelled", async () => {
		const { owner, orgId } = await newOrg(t);
		await filler(t, orgId, 3);
		await filler(t, orgId, 4, "viewer");
		calls.length = 0;
		expect((await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { interval: "month" })).status).toBe(200);
		const session = calls.find((c) => c.path === "/v1/checkout/sessions")!;
		expect(session.form.get("line_items[0][price]")).toBe("price_ent_m");
		expect(session.form.get("line_items[0][quantity]")).toBe("10");
		expect(session.form.get("subscription_data[metadata][kind]")).toBe("enterprise");

		const [row] = await t.deps.db.select().from(org).where(eq(org.id, orgId));
		const sub: Sub = { id: `sub_ent_${n}`, customer: row!.stripeCustomerId!, status: "active", current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { kind: "enterprise", orgId, planVersionId: "plv_enterprise_1" }, items: { data: [{ id: "si_ent", price: { id: "price_ent_m" }, quantity: 10 }] } };
		subscriptions.set(sub.id, sub);
		await hook("customer.subscription.created", sub);
		expect((await t.deps.db.select().from(org).where(eq(org.id, orgId)))[0]).toMatchObject({ plan: "enterprise", billingStatus: "active", licenseSeats: 10 });

		// Twelve people who can edit: twelve seats, prorated.
		await filler(t, orgId, 8);
		calls.length = 0;
		await t.deps.billing.syncSeats(orgId);
		const update = calls.find((c) => c.method === "POST" && c.path === `/v1/subscriptions/${sub.id}`)!;
		expect(update.form.get("items[0][quantity]")).toBe("12");
		expect(update.form.get("proration_behavior")).toBe("create_prorations");
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).enterprise).toMatchObject({ seats: 12, nextChargeCents: 12 * 1499 });

		const again = await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { interval: "month" });
		expect((await body(again)).code).toBe("already_subscribed");
		const cancelled = await body(await owner.post(`/v1/orgs/${orgId}/billing/cancel`, {}));
		expect(cancelled.enterprise.endsAt).toBeTruthy();
		expect(subscriptions.get(sub.id)!.cancel_at_period_end).toBe(true);
		const kept = await body(await owner.delete(`/v1/orgs/${orgId}/billing/pending`));
		expect(kept.enterprise.endsAt).toBeNull();
	});

	test("a seat plan from before licenses ends when it renews; its carried licenses hold until then", async () => {
		const { owner, orgId } = await newOrg(t);
		const sam = await join(t, owner, orgId, "member");
		await subscribed(orgId, `legacy_${n}`, "team5", PRICES.STRIPE_PRICE_TEAM5_MONTH);
		const [row] = await t.deps.db.select().from(org).where(eq(org.id, orgId));
		await grant(t, sam.id, { paidByOrgId: orgId, expiresAt: row!.planRenewsAt });
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).legacy).toMatchObject({ plan: "Team 5" });
		expect(await t.deps.billing.endLegacy()).toBeGreaterThanOrEqual(1);
		expect(subscriptions.get(row!.stripeSubscriptionId!)!.cancel_at_period_end).toBe(true);
		const w = await workspaceOf(t, orgId, owner.id);
		expect(allowed(await tryWrites(sam, w))).toBe(true);
		// Keeping it is not on offer: it ends.
		expect((await owner.delete(`/v1/orgs/${orgId}/billing/pending`)).status).toBe(409);
		expect(await t.deps.billing.applyDuePending(new Date(Date.now() + 2 * 86400_000))).toBeGreaterThanOrEqual(1);
		expect((await t.deps.db.select().from(org).where(eq(org.id, orgId)))[0]).toMatchObject({ plan: "free", billingStatus: "ended" });
	}, 60_000);

	test("API keys cannot buy licenses or Enterprise", async () => {
		const { owner, orgId } = await newOrg(t);
		const key = await body(await owner.post("/v1/me/api-keys", { name: "ci", scopes: ["read", "write"] }));
		const auth = { authorization: `Bearer ${key.secret}` };
		for (const path of [`/v1/orgs/${orgId}/billing/checkout`, "/v1/me/license/checkout"]) {
			const res = await t.request(path, { method: "POST", json: { interval: "month" }, headers: auth, origin: null });
			expect(res.status).toBe(403);
			expect((await body(res)).code).toBe("key_not_allowed");
		}
		expect((await t.request(`/v1/orgs/${orgId}/billing`, { headers: auth, origin: null })).status).toBe(200);
	});
});

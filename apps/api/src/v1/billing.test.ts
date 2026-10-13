/**
 * Plans and seats (docs/public/features/billing.md): only people who can edit take a seat, viewers are free on a team
 * plan and refused on Solo, an org
 * over its seats is read-only for everyone but its keeper, and Stripe's signed webhook is what sets the plan.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { DEFAULT_ALERT_SETTINGS, FlowStep } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { chat, flow, flowRun, org, orgMember, user, workspace } from "../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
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
const subscriptions = new Map<string, { id: string; customer: string; status: string; current_period_end: number; metadata: Record<string, string>; items: { data: { id: string; price: { id: string } }[] } }>();
const stripe = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const form = new URLSearchParams(req.method === "GET" ? url.search : await req.text());
		calls.push({ method: req.method, path: url.pathname, form });
		if (req.headers.get("authorization") !== "Bearer sk_test_key") return Response.json({ error: { message: "bad key" } }, { status: 401 });
		if (url.pathname === "/v1/customers") return Response.json({ id: `cus_${calls.length}` });
		if (url.pathname === "/v1/checkout/sessions") return Response.json({ url: "https://checkout.stripe.test/c/1" });
		if (url.pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.test/p/1" });
		const sub = url.pathname.match(/^\/v1\/subscriptions\/(\w+)$/);
		if (sub) {
			const found = subscriptions.get(sub[1]!);
			if (!found) return Response.json({ error: { message: "no such subscription" } }, { status: 404 });
			if (req.method === "POST") found.items.data[0]!.price.id = form.get("items[0][price]")!;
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
	off = await createTestApp(stripeEnv);
});
afterAll(async () => {
	await t.close();
	await off.close();
	stripe.stop(true);
});

let n = 0;
/** A signed-up owner and their new organization. */
async function newOrg(app: TestApp): Promise<{ owner: TestUser; orgId: string }> {
	const owner = await app.signUp(`owner-${++n}@northport.dev`, "Henrik");
	const created = await body(await owner.post("/v1/orgs", { name: `Northport ${n}` }));
	return { owner, orgId: created.id };
}

/** Someone who joins through an invite with this role; the invite and the accept must both go through. */
async function join(app: TestApp, owner: TestUser, orgId: string, role: "admin" | "member" | "viewer"): Promise<TestUser> {
	const email = `${role}-${++n}@northport.dev`;
	const created = await owner.post(`/v1/orgs/${orgId}/invites`, { email, role });
	if (created.status !== 200) throw new Error(`invite: ${created.status} ${await created.text()}`);
	const person = await app.signUp(email);
	const accepted = await person.post(`/v1/invites/${(await body(created)).url.split("/invite/")[1]}/accept`, {});
	if (accepted.status !== 200) throw new Error(`accept: ${accepted.status} ${await accepted.text()}`);
	return person;
}

/** Fills seats without the API (an org from before billing): people who never sign in. */
async function filler(app: TestApp, orgId: string, count: number, role: "member" | "viewer" = "member"): Promise<void> {
	for (let i = 0; i < count; i++) {
		const [u] = await app.deps.db.insert(user).values({ email: `filler-${++n}@northport.dev`, name: `Filler ${n}`, passwordHash: "x" }).returning();
		await app.deps.db.insert(orgMember).values({ orgId, userId: u!.id, role });
	}
}

async function setPlan(app: TestApp, orgId: string, plan: string, billingStatus: "none" | "active" | "past_due" | "ended" = "active") {
	await app.deps.db.update(org).set({ plan, billingStatus }).where(eq(org.id, orgId));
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

describe("seats and viewers", () => {
	test("a second editor cannot be invited, accept an invite, or be promoted from viewer (402 naming Team 2)", async () => {
		const { owner, orgId } = await newOrg(t);
		const res = await owner.post(`/v1/orgs/${orgId}/invites`, { email: "sam@northport.dev", role: "member" });
		expect(res.status).toBe(402);
		const err = await body(res);
		expect(err).toMatchObject({ code: "plan_required", plan: "team2" });
		expect(err.error).toContain("Team 2 (€9.99/month)");
		expect((await owner.post(`/v1/orgs/${orgId}/invites`, { role: "admin" })).status).toBe(402);

		// Any number of viewers on a team plan, by email or link.
		await setPlan(t, orgId, "team2");
		const viewers = [await join(t, owner, orgId, "viewer"), await join(t, owner, orgId, "viewer"), await join(t, owner, orgId, "viewer")];
		expect((await owner.post(`/v1/orgs/${orgId}/invites`, { role: "viewer" })).status).toBe(200);

		// Promoting a viewer takes a seat: checked like an invite.
		await join(t, owner, orgId, "member"); // the second seat
		const promote = await owner.patch(`/v1/orgs/${orgId}/members/${viewers[0]!.id}`, { role: "member" });
		expect(promote.status).toBe(402);
		expect(await body(promote)).toMatchObject({ code: "plan_required", plan: "team5" });

		// An editor invite made while there was room cannot be accepted once there is none.
		await setPlan(t, orgId, "team5");
		const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { email: "late@northport.dev", role: "member" }));
		await setPlan(t, orgId, "team2");
		const late = await t.signUp("late@northport.dev");
		const accepted = await late.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		expect(accepted.status).toBe(402);
		expect(await body(accepted)).toMatchObject({ code: "plan_required", plan: "team5" });
		const billing = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
		expect(billing).toMatchObject({ plan: "team2", seats: { used: 2, included: 2 }, overSeats: false, upgradeTo: "team5" });
		expect(billing.viewers).toHaveLength(3);
	}, 60_000);

	test("Solo has no viewers: none can be invited, accept an invite or be made from an editor, and any it has put it over its plan", async () => {
		const { owner, orgId } = await newOrg(t);
		for (const invite of [{ email: "reader@northport.dev", role: "viewer" }, { role: "viewer" }]) {
			const res = await owner.post(`/v1/orgs/${orgId}/invites`, invite);
			expect(res.status).toBe(402);
			const err = await body(res);
			expect(err).toMatchObject({ code: "plan_required", plan: "team2" });
			expect(err.error).toContain("Solo is for one person and has no viewers");
			expect(err.error).toContain("Team 2 (€9.99/month)");
		}
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).pendingInvites).toBe(0);

		// A viewer invite made on a team plan cannot be accepted once the org is on Solo again.
		await setPlan(t, orgId, "team2");
		const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { email: "reader@northport.dev", role: "viewer" }));
		const sam = await join(t, owner, orgId, "member");
		await setPlan(t, orgId, "free", "ended");
		const reader = await t.signUp("reader@northport.dev");
		const accepted = await reader.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		expect(accepted.status).toBe(402);
		expect(await body(accepted)).toMatchObject({ code: "plan_required", plan: "team2" });

		// Over seats with two editors: making the second a viewer is no way out on Solo.
		const demote = await owner.patch(`/v1/orgs/${orgId}/members/${sam.id}`, { role: "viewer" });
		expect(demote.status).toBe(402);
		expect(await body(demote)).toMatchObject({ code: "plan_required", plan: "team2" });
		expect((await owner.delete(`/v1/orgs/${orgId}/members/${sam.id}`)).status).toBeLessThan(300);

		// A viewer from a team plan that ended: they keep reading, the owner keeps full access, and the org takes no invites.
		await filler(t, orgId, 1, "viewer");
		const w = await workspaceOf(t, orgId, owner.id);
		const billing = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
		expect(billing).toMatchObject({ plan: "free", seats: { used: 1, included: 1 }, overSeats: true, readOnly: false, fits: "team2" });
		const own = await tryWrites(owner, w);
		expect([own.write, own.run, own.turn].some(refused)).toBe(false);
		const none = await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" });
		expect(none.status).toBe(402);
		expect((await body(none)).plan).toBe("team2");
		expect(await t.deps.billing.notifyOverSeats()).toBeGreaterThanOrEqual(1);
		expect(t.lastEmail(owner.email)).toContain("1 viewer");

		// Solo cannot be chosen while there are viewers.
		await setPlan(t, orgId, "team2");
		const solo = await owner.post(`/v1/orgs/${orgId}/billing/plan`, { plan: "free" });
		expect(solo.status).toBe(409);
		expect((await body(solo)).error).toContain("has 1 viewer. Remove 1 person first.");
	}, 60_000);

	test("a viewer gets 403 on writes, runs and agent turns, also where the workspace gives everyone edit", async () => {
		const { owner, orgId } = await newOrg(t);
		await setPlan(t, orgId, "team2");
		const viewer = await join(t, owner, orgId, "viewer");
		const w = await workspaceOf(t, orgId, owner.id);
		expect(w.ws.orgAccess).toBe("edit");
		expect(await tryWrites(viewer, w)).toEqual({ write: 403, run: 403, turn: 403 });
		expect((await viewer.get(`/v1/workspaces/${w.ws.id}`)).status).toBe(200);
		expect((await viewer.post(`/v1/orgs/${orgId}/workspaces`, { name: "Mine", runnerId: "rnr_none" })).status).toBe(403);
		// The owner is not limited by anything here.
		const mine = await tryWrites(owner, w);
		expect(refused(mine.write) || refused(mine.run) || refused(mine.turn)).toBe(false);
	}, 60_000);
});

describe("plan sizes", () => {
	test("Team 2 allows 2 editors, Team 5 allows 5, Team 10 allows 10, Business has no limit", async () => {
		const { owner, orgId } = await newOrg(t);
		await setPlan(t, orgId, "team2");
		await join(t, owner, orgId, "member"); // the second
		const third = await owner.post(`/v1/orgs/${orgId}/invites`, { email: "third@northport.dev", role: "member" });
		expect(third.status).toBe(402);
		expect((await body(third)).plan).toBe("team5");

		await setPlan(t, orgId, "team5");
		await filler(t, orgId, 2);
		await join(t, owner, orgId, "member"); // the fifth
		const sixth = await owner.post(`/v1/orgs/${orgId}/invites`, { email: "sixth@northport.dev", role: "member" });
		expect(sixth.status).toBe(402);
		expect((await body(sixth)).plan).toBe("team10");

		await setPlan(t, orgId, "team10");
		await filler(t, orgId, 4);
		await join(t, owner, orgId, "admin"); // the tenth
		const eleventh = await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" });
		expect(eleventh.status).toBe(402);
		expect((await body(eleventh)).plan).toBe("business");

		await setPlan(t, orgId, "business");
		await filler(t, orgId, 20);
		await join(t, owner, orgId, "member");
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).seats).toEqual({ used: 31, included: null });
	}, 60_000);

	test("with BILLING unset billing is on: a new org is on Solo and a second editor is refused, also without Stripe", async () => {
		const bare = await createTestApp({ BILLING: "" });
		try {
			const { owner, orgId } = await newOrg(bare);
			const res = await owner.post(`/v1/orgs/${orgId}/invites`, { email: "second@northport.dev", role: "member" });
			expect(res.status).toBe(402);
			expect(await body(res)).toMatchObject({ code: "plan_required", plan: "team2" });
			const billing = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
			expect(billing).toMatchObject({ enabled: true, paymentsReady: false, plan: "free", seats: { used: 1, included: 1 } });
			// No Stripe key: a friendly 409, never a 5xx.
			for (const [path, payload] of [["checkout", { plan: "team5" }], ["plan", { plan: "team5" }], ["portal", {}]] as const) {
				const refused = await owner.post(`/v1/orgs/${orgId}/billing/${path}`, payload);
				expect(refused.status).toBeLessThan(500);
				expect(refused.status).toBeGreaterThanOrEqual(400);
			}
			expect(await body(await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { plan: "team5" }))).toMatchObject({ code: "payments_not_configured" });
		} finally {
			await bare.close();
		}
	}, 60_000);

	test("with BILLING=0 nothing is limited, and viewers are still read-only", async () => {
		const { owner, orgId } = await newOrg(off);
		await join(off, owner, orgId, "member");
		await join(off, owner, orgId, "admin");
		const viewer = await join(off, owner, orgId, "viewer");
		const billing = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
		expect(billing).toMatchObject({ enabled: false, overSeats: false, upgradeTo: null, seats: { used: 3, included: 1 } });
		const w = await workspaceOf(off, orgId, owner.id);
		expect(await tryWrites(viewer, w)).toEqual({ write: 403, run: 403, turn: 403 });
		expect((await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { plan: "team5" })).status).toBe(409);
	}, 60_000);
});

describe("over seats", () => {
	test("an org of three with no plan: the owner keeps full access, the others are read-only until Team 5", async () => {
		const { db } = t.deps;
		// An org from before billing: three people who can edit, added without invites.
		const { owner, orgId } = await newOrg(t);
		const sam = await t.signUp(`sam-${++n}@northport.dev`, "Sam");
		const alex = await t.signUp(`alex-${++n}@northport.dev`, "Alex");
		await db.insert(orgMember).values([
			{ orgId, userId: sam.id, role: "member" },
			{ orgId, userId: alex.id, role: "admin" },
		]);
		const w = await workspaceOf(t, orgId, owner.id);

		const own = await tryWrites(owner, w);
		expect([own.write, own.run, own.turn].some(refused)).toBe(false);
		for (const person of [sam, alex]) {
			expect(await tryWrites(person, w)).toEqual({ write: 402, run: 402, turn: 402 });
			const ws = await body(await person.get(`/v1/workspaces/${w.ws.id}`));
			expect(ws.role).toBe("viewer");
		}
		const turn = await body(await sam.post(`/v1/chats/${w.chatId}/messages`, { text: "hello" }));
		expect(turn).toMatchObject({ code: "plan_required", plan: "team5" });
		expect((await alex.post(`/v1/orgs/${orgId}/workspaces`, { name: "Another", runnerId: "rnr_none" })).status).toBe(402);

		// No invites at all, not even viewers, until a plan fits.
		expect((await owner.post(`/v1/orgs/${orgId}/invites`, { email: "v@northport.dev", role: "viewer" })).status).toBe(402);

		// What the banner reads, for everyone.
		expect(await body(await sam.get(`/v1/orgs/${orgId}/billing`))).toMatchObject({ overSeats: true, readOnly: true, fits: "team5", keeper: { userId: owner.id }, canManage: false });
		expect(await body(await owner.get(`/v1/orgs/${orgId}/billing`))).toMatchObject({ overSeats: true, readOnly: false, canManage: true });

		// Monitors keep running: the scheduler does not look at billing (no runner, so the run is inconclusive).
		await Promise.all(await t.deps.monitors.flows.tick());
		await Promise.all([...t.deps.monitors.flows.pending]);
		const runs = await db.select().from(flowRun).where(eq(flowRun.flowId, w.flowId));
		expect(runs.length).toBeGreaterThanOrEqual(1);
		expect(runs[0]!.status).toBe("inconclusive");

		// The keeper hears about it once.
		const before = t.deps.mailer.list(owner.email).length;
		expect(await t.deps.billing.notifyOverSeats()).toBeGreaterThanOrEqual(1);
		expect(t.deps.mailer.list(owner.email).length).toBe(before + 1);
		expect(t.lastEmail(owner.email)).toContain("needs a plan");
		await t.deps.billing.notifyOverSeats();
		expect(t.deps.mailer.list(owner.email).length).toBe(before + 1);

		// A webhook without a valid signature changes nothing.
		const event = (type: string, sub: Record<string, unknown>) => JSON.stringify({ id: `evt_${++n}`, type, data: { object: sub } });
		const sub = { id: `sub_${n}`, customer: `cus_over_${n}`, status: "active", current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, metadata: { orgId }, items: { data: [{ id: "si_1", price: { id: PRICES.STRIPE_PRICE_TEAM5_MONTH } }] } };
		const payload = event("customer.subscription.created", sub);
		for (const signature of [undefined, sign(payload, "whsec_wrong"), sign(payload, SECRET, Math.floor(Date.now() / 1000) - 600), "t=1,v1=00"]) {
			const res = await t.request("/v1/webhooks/stripe", { method: "POST", body: payload, headers: signature ? { "stripe-signature": signature } : {}, origin: null });
			expect(res.status).toBe(400);
		}
		expect((await db.select().from(org).where(eq(org.id, orgId)))[0]!.plan).toBe("free");

		// Buying Team 5 lifts it at once.
		const ok = await t.request("/v1/webhooks/stripe", { method: "POST", body: payload, headers: { "stripe-signature": sign(payload) }, origin: null });
		expect(ok.status).toBe(200);
		const [paid] = await db.select().from(org).where(eq(org.id, orgId));
		expect(paid).toMatchObject({ plan: "team5", planInterval: "month", billingStatus: "active", stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id });
		expect(paid!.planRenewsAt).not.toBeNull();
		const lifted = await tryWrites(sam, w);
		expect([lifted.write, lifted.run, lifted.turn].some(refused)).toBe(false);
		const billing = await body(await owner.get(`/v1/orgs/${orgId}/billing`));
		expect(billing).toMatchObject({ plan: "team5", overSeats: false, seats: { used: 3, included: 5 }, nextChargeCents: 1999 });
		expect(billing.renewsAt).not.toBeNull();

		// A failed payment keeps full access while Stripe retries.
		const failed = JSON.stringify({ type: "invoice.payment_failed", data: { object: { customer: sub.customer } } });
		await t.request("/v1/webhooks/stripe", { method: "POST", body: failed, headers: { "stripe-signature": sign(failed) }, origin: null });
		expect((await db.select().from(org).where(eq(org.id, orgId)))[0]!.billingStatus).toBe("past_due");
		expect((await tryWrites(sam, w)).turn).not.toBe(402);

		// Stripe ends the subscription: over seats again.
		const ended = event("customer.subscription.deleted", { ...sub, status: "canceled" });
		await t.request("/v1/webhooks/stripe", { method: "POST", body: ended, headers: { "stripe-signature": sign(ended) }, origin: null });
		expect((await tryWrites(sam, w)).turn).toBe(402);

		// On a team plan too small for them, making people viewers lifts it too: viewers never count there.
		await setPlan(t, orgId, "team2");
		expect((await tryWrites(sam, w)).turn).toBe(402);
		expect((await owner.patch(`/v1/orgs/${orgId}/members/${sam.id}`, { role: "viewer" })).status).toBe(200);
		expect(await body(await owner.get(`/v1/orgs/${orgId}/billing`))).toMatchObject({ plan: "team2", overSeats: false, seats: { used: 2, included: 2 } });
		expect(await tryWrites(sam, w)).toEqual({ write: 403, run: 403, turn: 403 });
		expect([(await tryWrites(alex, w)).turn].some(refused)).toBe(false);
	}, 60_000);
});

describe("Stripe", () => {
	test("checkout makes a customer and a subscription session with Stripe Tax; the portal opens for owners only", async () => {
		const { owner, orgId } = await newOrg(t);
		await setPlan(t, orgId, "team2", "none");
		const admin = await join(t, owner, orgId, "viewer");
		calls.length = 0;
		const res = await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { plan: "team10", interval: "year" });
		expect(res.status).toBe(200);
		expect((await body(res)).url).toBe("https://checkout.stripe.test/c/1");
		const session = calls.find((c) => c.path === "/v1/checkout/sessions")!;
		expect(session.form.get("mode")).toBe("subscription");
		expect(session.form.get("automatic_tax[enabled]")).toBe("true");
		expect(session.form.get("line_items[0][price]")).toBe(PRICES.STRIPE_PRICE_TEAM10_YEAR);
		expect(session.form.get("customer")).toMatch(/^cus_/);
		expect(session.form.get("client_reference_id")).toBe(orgId);
		expect((await body(await owner.post(`/v1/orgs/${orgId}/billing/portal`, {}))).url).toBe("https://billing.stripe.test/p/1");
		expect((await admin.post(`/v1/orgs/${orgId}/billing/portal`, {})).status).toBe(403);
	});

	test("checkout.session.completed reads the subscription from Stripe and sets the plan", async () => {
		const { orgId } = await newOrg(t);
		subscriptions.set("sub_done", { id: "sub_done", customer: "cus_done", status: "active", current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { orgId }, items: { data: [{ id: "si_done", price: { id: PRICES.STRIPE_PRICE_BUSINESS_MONTH } }] } });
		const payload = JSON.stringify({ type: "checkout.session.completed", data: { object: { customer: "cus_done", subscription: "sub_done", client_reference_id: orgId } } });
		expect((await t.request("/v1/webhooks/stripe", { method: "POST", body: payload, headers: { "stripe-signature": sign(payload) }, origin: null })).status).toBe(200);
		expect((await t.deps.db.select().from(org).where(eq(org.id, orgId)))[0]).toMatchObject({ plan: "business", billingStatus: "active", stripeCustomerId: "cus_done" });
	});

	test("a plan with fewer seats than editors is refused with how many to remove; viewers only count for Solo; a change is prorated at once", async () => {
		const { owner, orgId } = await newOrg(t);
		const { db } = t.deps;
		await db.update(org).set({ plan: "team10", planInterval: "month", billingStatus: "active", stripeCustomerId: "cus_change", stripeSubscriptionId: "sub_change" }).where(eq(org.id, orgId));
		subscriptions.set("sub_change", { id: "sub_change", customer: "cus_change", status: "active", current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { orgId }, items: { data: [{ id: "si_change", price: { id: PRICES.STRIPE_PRICE_TEAM10_MONTH } }] } });
		await filler(t, orgId, 5); // six editors
		await filler(t, orgId, 8, "viewer");

		const tooSmall = await owner.post(`/v1/orgs/${orgId}/billing/plan`, { plan: "team5", interval: "month" });
		expect(tooSmall.status).toBe(409);
		const why = await body(tooSmall);
		expect(why.code).toBe("plan_too_small");
		expect(why.error).toContain("Remove 1 person");
		expect((await body(await owner.post(`/v1/orgs/${orgId}/billing/plan`, { plan: "free" }))).error).toContain("has 6 who can edit and 8 viewers. Remove 13 people first.");

		const [one] = await db.select().from(orgMember).where(eq(orgMember.orgId, orgId)).then((rows) => rows.filter((r) => r.role === "member"));
		expect((await owner.patch(`/v1/orgs/${orgId}/members/${one!.userId}`, { role: "viewer" })).status).toBe(200);
		calls.length = 0;
		const moved = await owner.post(`/v1/orgs/${orgId}/billing/plan`, { plan: "team5", interval: "month" });
		expect(moved.status).toBe(200);
		expect(await body(moved)).toMatchObject({ plan: "team5", seats: { used: 5, included: 5 }, overSeats: false });
		const update = calls.find((c) => c.method === "POST" && c.path === "/v1/subscriptions/sub_change")!;
		expect(update.form.get("items[0][id]")).toBe("si_change");
		expect(update.form.get("items[0][price]")).toBe(PRICES.STRIPE_PRICE_TEAM5_MONTH);
		expect(update.form.get("proration_behavior")).toBe("always_invoice");
		expect((await body(await owner.get(`/v1/orgs/${orgId}/billing`))).viewers).toHaveLength(9);
	});

	test("API keys cannot start payments or change the plan", async () => {
		const { owner, orgId } = await newOrg(t);
		const key = await body(await owner.post("/v1/me/api-keys", { name: "ci", scopes: ["read", "write"] }));
		const res = await t.request(`/v1/orgs/${orgId}/billing/checkout`, { method: "POST", json: { plan: "team5" }, headers: { authorization: `Bearer ${key.secret}` }, origin: null });
		expect(res.status).toBe(403);
		expect((await body(res)).code).toBe("key_not_allowed");
		const read = await t.request(`/v1/orgs/${orgId}/billing`, { headers: { authorization: `Bearer ${key.secret}` }, origin: null });
		expect(read.status).toBe(200);
	});
});

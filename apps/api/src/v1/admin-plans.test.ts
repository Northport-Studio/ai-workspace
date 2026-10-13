/**
 * Admin → Plans (docs/public/features/billing.md → Plans): instance admins manage plans as data; a new version
 * grandfathers the orgs on older ones (they keep their price and the better of each limit), pasted Stripe prices are
 * checked against Stripe, and Yard never creates one.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditEvent, org, orgMember, user } from "../db/schema/index.ts";
import { plansOf } from "../lib/plans.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

/** A stand-in Stripe that knows a few prices, and refuses anything that would create one. */
const calls: { method: string; path: string }[] = [];
const PRICES: Record<string, { id: string; active: boolean; currency: string; unit_amount: number | null; recurring: { interval: string } | null }> = {
	price_t3_m: { id: "price_t3_m", active: true, currency: "eur", unit_amount: 1499, recurring: { interval: "month" } },
	price_t3_y: { id: "price_t3_y", active: true, currency: "eur", unit_amount: 14990, recurring: { interval: "year" } },
	price_old: { id: "price_old", active: false, currency: "eur", unit_amount: 1499, recurring: { interval: "month" } },
	price_usd: { id: "price_usd", active: true, currency: "usd", unit_amount: 1499, recurring: { interval: "month" } },
	price_wrong: { id: "price_wrong", active: true, currency: "eur", unit_amount: 999, recurring: { interval: "year" } },
};
const stripe = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		calls.push({ method: req.method, path: url.pathname });
		const price = url.pathname.match(/^\/v1\/prices\/(\w+)$/);
		if (price && req.method === "GET") return PRICES[price[1]!] ? Response.json(PRICES[price[1]!]) : Response.json({ error: { message: "No such price" } }, { status: 404 });
		return Response.json({ error: { message: "unexpected" } }, { status: 400 });
	},
});

let t: TestApp;
let bare: TestApp;
let admin: TestUser;
let bareAdmin: TestUser;
let someone: TestUser;
beforeAll(async () => {
	t = await createTestApp({ BILLING: "1", STRIPE_API_URL: `http://127.0.0.1:${stripe.port}`, STRIPE_SECRET_KEY: "sk_test_key" });
	bare = await createTestApp({ BILLING: "1" });
	for (const app of [t, bare]) {
		const a = await app.signUp("root@northport.dev", "Root");
		await app.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, a.id));
		if (app === t) admin = a;
		else bareAdmin = a;
	}
	someone = await t.signUp("someone@northport.dev");
}, 60_000);
afterAll(async () => {
	await t.close();
	await bare.close();
	stripe.stop(true);
});

let n = 0;
/** An org on a plan's current version, with `editors` people who can edit. */
async function orgOn(app: TestApp, plan: string, editors = 1, paying = false): Promise<string> {
	const owner = await app.signUp(`owner-${++n}@northport.dev`);
	const { id } = await body(await owner.post("/v1/orgs", { name: `Northport ${n}` }));
	const v = (await plansOf(app.deps.db)).byId.get(plan)!.current;
	await app.deps.db.update(org).set({ plan, planVersionId: v.id, limits: v.limits, billingStatus: paying ? "active" : "none", stripeSubscriptionId: paying ? `sub_${n}` : null, planInterval: "month" }).where(eq(org.id, id));
	for (let i = 1; i < editors; i++) {
		const [u] = await app.deps.db.insert(user).values({ email: `f-${++n}@northport.dev`, name: "F", passwordHash: "x" }).returning();
		await app.deps.db.insert(orgMember).values({ orgId: id, userId: u!.id, role: "member" });
	}
	return id;
}
const orgRow = async (app: TestApp, id: string) => (await app.deps.db.select().from(org).where(eq(org.id, id)))[0]!;

describe("Admin → Plans", () => {
	test("non-admins get 403 on every plan route", async () => {
		const version = { monthlyCents: 1999, yearlyCents: 19990, limits: { editorSeats: 9, viewers: true } };
		expect((await someone.get("/v1/admin/plans")).status).toBe(403);
		expect((await someone.post("/v1/admin/plans", { id: "mine", name: "Mine", ...version })).status).toBe(403);
		expect((await someone.patch("/v1/admin/plans/team5", { name: "Mine" })).status).toBe(403);
		expect((await someone.post("/v1/admin/plans/team5/versions", version)).status).toBe(403);
		expect((await someone.put("/v1/admin/plans/order", { ids: ["team5"] })).status).toBe(403);
		expect((await body(await t.request("/v1/plans"))).plans.find((p: { id: string }) => p.id === "team5").limits.editorSeats).toBe(5);
	});

	test("create a plan, give it version 2, reorder, hide, archive and set the default; each change is audited", async () => {
		const created = await admin.post("/v1/admin/plans", { id: "team3", name: "Team 3", summary: "Three people.", monthlyCents: 1499, yearlyCents: 14990, limits: { editorSeats: 3, viewers: true }, stripePriceMonth: "price_t3_m", stripePriceYear: "price_t3_y" });
		expect(created.status).toBe(200);
		expect(await body(created)).toMatchObject({ id: "team3", versions: [{ version: 1, buyable: true, stripePriceMonth: "price_t3_m" }] });
		// Yard only read the prices; it created nothing.
		expect(calls.every((c) => c.method === "GET")).toBe(true);
		expect((await body(await t.request("/v1/plans"))).plans.map((p: { id: string }) => p.id)).toContain("team3");

		const v2 = await admin.post("/v1/admin/plans/team3/versions", { monthlyCents: 1499, yearlyCents: 14990, limits: { editorSeats: 4, viewers: true }, stripePriceMonth: "price_t3_m", stripePriceYear: "price_t3_y" });
		expect(v2.status).toBe(200);
		expect((await body(v2)).plan.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);

		const order = await admin.put("/v1/admin/plans/order", { ids: ["free", "team2", "team3"] });
		expect((await body(order)).plans.slice(0, 3).map((p: { id: string }) => p.id)).toEqual(["free", "team2", "team3"]);
		expect((await admin.patch("/v1/admin/plans/team3", { public: false })).status).toBe(200);
		expect((await body(await t.request("/v1/plans"))).plans.map((p: { id: string }) => p.id)).not.toContain("team3");
		expect((await admin.patch("/v1/admin/plans/team3", { public: true, archived: true })).status).toBe(200);
		expect((await body(await t.request("/v1/plans"))).plans.map((p: { id: string }) => p.id)).not.toContain("team3");

		// The default is free, cannot be archived, and moves when another free plan takes it.
		expect((await body(await admin.patch("/v1/admin/plans/team2", { isDefault: true }))).code).toBe("default_plan_paid");
		expect((await body(await admin.patch("/v1/admin/plans/free", { archived: true }))).code).toBe("default_plan");
		expect((await admin.post("/v1/admin/plans", { id: "starter", name: "Starter", monthlyCents: 0, yearlyCents: 0, limits: { editorSeats: 2, viewers: false } })).status).toBe(200);
		expect((await admin.patch("/v1/admin/plans/starter", { isDefault: true })).status).toBe(200);
		expect((await body(await t.request("/v1/plans"))).plans.find((p: { isDefault: boolean }) => p.isDefault).id).toBe("starter");
		expect((await body(await admin.post("/v1/admin/plans/starter/versions", { monthlyCents: 500, yearlyCents: 5000, limits: { editorSeats: 2, viewers: false } }))).code).toBe("default_plan_paid");
		expect((await admin.patch("/v1/admin/plans/free", { isDefault: true })).status).toBe(200);
		expect((await admin.delete("/v1/admin/plans/starter")).status).toBe(200);

		const actions = (await t.deps.db.select().from(auditEvent).where(eq(auditEvent.targetKind, "plan"))).map((e) => e.action);
		for (const a of ["plan.created", "plan.version_created", "plan.reordered", "plan.updated", "plan.deleted"]) expect(actions).toContain(a);
	});

	test("a plan with orgs on it cannot be deleted, only archived", async () => {
		await orgOn(t, "team10", 2);
		const res = await admin.delete("/v1/admin/plans/team10");
		expect(res.status).toBe(409);
		expect((await body(res)).code).toBe("plan_in_use");
	});
});

describe("Stripe prices", () => {
	test("a pasted price that does not exist, is inactive, or has another currency, interval or amount is refused with what does not match", async () => {
		const base = { id: "pro", name: "Pro", monthlyCents: 1499, yearlyCents: 14990, limits: { editorSeats: 3, viewers: true } };
		const cases: [Record<string, string>, string][] = [
			[{ stripePriceMonth: "price_missing" }, "does not exist"],
			[{ stripePriceMonth: "price_old" }, "inactive"],
			[{ stripePriceMonth: "price_usd" }, "currency is USD"],
			[{ stripePriceMonth: "price_t3_y" }, "bills every year, not every month"],
			[{ stripePriceYear: "price_wrong" }, "amount is €9.99, not €149.90"],
		];
		for (const [prices, problem] of cases) {
			const res = await admin.post("/v1/admin/plans", { ...base, ...prices });
			expect(res.status).toBe(422);
			const err = await body(res);
			expect(err.code).toBe("stripe_price_mismatch");
			expect(err.error).toContain(problem);
		}
		expect((await admin.post("/v1/admin/plans", { ...base, stripePriceMonth: "price_t3_m", stripePriceYear: "price_t3_y" })).status).toBe(200);
		const checks = await body(await admin.get("/v1/admin/plans/pro/versions/1/stripe"));
		expect(checks.checks).toEqual([
			{ interval: "month", priceId: "price_t3_m", ok: true, problem: null },
			{ interval: "year", priceId: "price_t3_y", ok: true, problem: null },
		]);
	});

	test("a paid version without price ids saves, is not buyable yet, and checkout for it is 409 payments_not_configured", async () => {
		const res = await admin.post("/v1/admin/plans", { id: "later", name: "Later", monthlyCents: 999, yearlyCents: 9990, limits: { editorSeats: 3, viewers: true } });
		expect(res.status).toBe(200);
		expect((await body(res)).versions[0]).toMatchObject({ buyable: false, stripePriceMonth: null });
		expect((await body(await t.request("/v1/plans"))).plans.find((p: { id: string }) => p.id === "later").buyable).toEqual({ month: false, year: false });
		const owner = await t.signUp(`buyer-${++n}@northport.dev`);
		const { id } = await body(await owner.post("/v1/orgs", { name: "Buyer" }));
		const checkout = await owner.post(`/v1/orgs/${id}/billing/checkout`, { plan: "later", interval: "month" });
		expect(checkout.status).toBe(409);
		expect((await body(checkout)).code).toBe("payments_not_configured");
		// Filled in later, through the version's Stripe fields.
		const filled = await admin.patch("/v1/admin/plans/later/versions/1/stripe", { stripePriceMonth: "price_wrong" });
		expect(filled.status).toBe(422);
	});

	test("without a Stripe key, pasted prices are saved unchecked", async () => {
		const res = await bareAdmin.post("/v1/admin/plans", { id: "pro", name: "Pro", monthlyCents: 1499, yearlyCents: 14990, limits: { editorSeats: 3, viewers: true }, stripePriceMonth: "price_anything", stripePriceYear: "price_else" });
		expect(res.status).toBe(200);
		expect((await body(res)).versions[0]).toMatchObject({ buyable: true, stripePriceMonth: "price_anything" });
		expect((await body(await bareAdmin.get("/v1/admin/plans"))).paymentsReady).toBe(false);
	});
});

describe("grandfathering", () => {
	test("raising seats from 5 to 8 gives every org on the plan 8 at once at its old price; lowering to 3 keeps them at 5, grandfathered; new subscribers get 3", async () => {
		const paying = await orgOn(t, "team5", 4, true);
		const free = await orgOn(t, "team5", 2);
		const before = await orgRow(t, paying);

		const preview = await body(await admin.post("/v1/admin/plans/team5/versions/preview", { monthlyCents: 1999, yearlyCents: 19990, limits: { editorSeats: 8, viewers: true } }));
		expect(preview).toMatchObject({ gains: [{ text: "3 more people who can edit" }], grandfathered: 0 });
		expect(preview.summary).toContain("nobody loses anything");

		expect((await admin.post("/v1/admin/plans/team5/versions", { monthlyCents: 1999, yearlyCents: 19990, limits: { editorSeats: 8, viewers: true } })).status).toBe(200);
		for (const id of [paying, free]) expect((await orgRow(t, id)).limits).toEqual({ editorSeats: 8, viewers: true });
		// Same version bought, same price.
		expect((await orgRow(t, paying)).planVersionId).toBe(before.planVersionId);

		const lower = await body(await admin.post("/v1/admin/plans/team5/versions/preview", { monthlyCents: 2499, yearlyCents: 24990, limits: { editorSeats: 3, viewers: true } }));
		expect(lower.grandfathered).toBeGreaterThanOrEqual(2);
		expect(lower.summary).toContain("keep their price");
		expect((await admin.post("/v1/admin/plans/team5/versions", { monthlyCents: 2499, yearlyCents: 24990, limits: { editorSeats: 3, viewers: true } })).status).toBe(200);
		for (const id of [paying, free]) expect(await orgRow(t, id)).toMatchObject({ limits: { editorSeats: 8, viewers: true }, grandfathered: true, planVersionId: before.planVersionId });

		const summary = await body(await t.request(`/v1/orgs/${paying}/billing`, { cookie: (await ownerCookie(paying)) }));
		expect(summary).toMatchObject({ grandfathered: true, terms: { version: 1, monthlyCents: 1999 }, currentTerms: { version: 3, monthlyCents: 2499, limits: { editorSeats: 3 } }, seats: { included: 8 }, nextChargeCents: 1999 });

		// A new org on Team 5 now gets the current terms.
		const fresh = await orgOn(t, "team5");
		expect((await orgRow(t, fresh)).limits).toEqual({ editorSeats: 3, viewers: true });

		// Admin → Plans counts them.
		const team5 = (await body(await admin.get("/v1/admin/plans"))).plans.find((p: { id: string }) => p.id === "team5");
		expect(team5.grandfathered).toBeGreaterThanOrEqual(2);
		const orgs = (await body(await admin.get("/v1/admin/orgs"))).orgs.find((o: { id: string }) => o.id === paying);
		expect(orgs).toMatchObject({ plan: { id: "team5", name: "Team 5", version: 1 }, grandfathered: true });
	});

	test("a grandfathered free org switching to current terms gets exactly that version's limits and is no longer grandfathered", async () => {
		const id = await orgOn(t, "free");
		expect((await admin.post("/v1/admin/plans/free/versions", { monthlyCents: 0, yearlyCents: 0, limits: { editorSeats: 2, viewers: false } })).status).toBe(200);
		expect((await orgRow(t, id)).limits).toEqual({ editorSeats: 2, viewers: false });
		expect((await admin.post("/v1/admin/plans/free/versions", { monthlyCents: 0, yearlyCents: 0, limits: { editorSeats: 1, viewers: true } })).status).toBe(200);
		expect(await orgRow(t, id)).toMatchObject({ limits: { editorSeats: 2, viewers: true }, grandfathered: true });
		const res = await t.request(`/v1/orgs/${id}/billing/current-terms`, { method: "POST", cookie: await ownerCookie(id), json: {} });
		expect(res.status).toBe(200);
		expect(await body(res)).toMatchObject({ grandfathered: false, currentTerms: null, limits: { editorSeats: 1, viewers: true }, terms: { version: 3 } });
		expect(await orgRow(t, id)).toMatchObject({ grandfathered: false, limits: { editorSeats: 1, viewers: true } });
	});
});

const cookies = new Map<string, string>();
/** The owner's session for an org made by `orgOn`. */
async function ownerCookie(orgId: string): Promise<string> {
	if (cookies.has(orgId)) return cookies.get(orgId)!;
	const [m] = await t.deps.db.select({ email: user.email }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(and(eq(orgMember.orgId, orgId), eq(orgMember.role, "owner")));
	const res = await t.request("/v1/auth/signin", { method: "POST", json: { email: m!.email, password: "correct horse battery" } });
	const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
	cookies.set(orgId, cookie);
	return cookie;
}

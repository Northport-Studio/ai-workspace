import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sha256Hex } from "@yard/shared";
import { eq } from "drizzle-orm";
import { signInHandoff, user } from "../db/schema/index.ts";
import { body, cookieFrom, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let ana: TestUser;
beforeAll(async () => {
	t = await createTestApp();
	ana = await t.signUp("ana@example.com", "Ana");
});
afterAll(() => t.close());

type Status = { status: string };
type Start = { code: string; secret: string; verifyUrl: string; interval: number; expiresAt: string };
const start = async (ip = "10.7.0.1"): Promise<Start> => body(await t.request("/v1/auth/handoff/start", { method: "POST", json: {}, ip }));
const redeem = (secret: string) => t.request("/v1/auth/handoff", { method: "POST", json: { secret } });

describe("sign-in hand-off (Yard for desktop through the system browser)", () => {
	test("the window redeems a confirmed hand-off once, for a session of its own", async () => {
		const h = await start();
		expect(h.code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
		expect(h.verifyUrl).toEndWith(`/desktop/signin?code=${h.code}`);
		expect(h.verifyUrl).not.toContain(h.secret);

		// Before the browser confirms: pending, no cookie.
		const early = await redeem(h.secret);
		expect(await body<Status>(early)).toEqual({ status: "pending" });
		expect(early.headers.get("set-cookie")).toBeNull();

		// The browser shows and confirms it, signed in. A lowercase code typed by hand still matches.
		expect(await body(ana.get(`/v1/auth/handoff/${h.code.toLowerCase()}`))).toMatchObject({ code: h.code, status: "pending" });
		expect((await ana.post(`/v1/auth/handoff/${h.code}/approve`)).status).toBe(200);

		const res = await redeem(h.secret);
		expect(await body(res)).toMatchObject({ status: "approved", user: { email: "ana@example.com" } });
		const cookie = cookieFrom(res);
		expect(cookie).not.toBe(ana.cookie);
		expect((await body(t.request("/v1/auth/me", { cookie }))).user.email).toBe("ana@example.com");

		// Once only, and the browser's own session is unchanged.
		const again = await redeem(h.secret);
		expect(await body<Status>(again)).toEqual({ status: "expired" });
		expect(again.headers.get("set-cookie")).toBeNull();
		expect((await ana.get("/v1/auth/me")).status).toBe(200);
		// Only hashes are kept.
		const [row] = await t.deps.db.select().from(signInHandoff).where(eq(signInHandoff.userId, ana.id));
		expect(JSON.stringify(row)).not.toContain(h.secret);
		expect(JSON.stringify(row)).not.toContain(h.code);
	});

	test("the confirmation lasts 60 seconds", async () => {
		const h = await start();
		expect((await ana.post(`/v1/auth/handoff/${h.code}/approve`)).status).toBe(200);
		await t.deps.db.update(signInHandoff).set({ approvedAt: new Date(Date.now() - 61_000) }).where(eq(signInHandoff.userId, ana.id));
		const res = await redeem(h.secret);
		expect(await body<Status>(res)).toEqual({ status: "expired" });
		expect(res.headers.get("set-cookie")).toBeNull();
	});

	test("refused, answered twice, unknown, or not signed in", async () => {
		const h = await start();
		expect((await t.request(`/v1/auth/handoff/${h.code}`)).status).toBe(401);
		expect((await t.request(`/v1/auth/handoff/${h.code}/approve`, { method: "POST", json: {} })).status).toBe(401);
		expect((await ana.get("/v1/auth/handoff/ZZZZ-ZZZZ")).status).toBe(404);
		expect((await redeem("not-a-real-secret-at-all")).status).toBe(404);

		expect((await ana.post(`/v1/auth/handoff/${h.code}/deny`)).status).toBe(200);
		expect(await body<Status>(redeem(h.secret))).toEqual({ status: "denied" });
		const late = await ana.post(`/v1/auth/handoff/${h.code}/approve`);
		expect([late.status, (await body(late)).code]).toEqual([409, "handoff_closed"]);

		// The secret is not the code: knowing the code (it is in the browser's URL) gives no session.
		const h2 = await start();
		expect((await redeem(h2.code)).status).toBe(400);
	});

	test("a pending hand-off expires; an account disabled in between gets no session", async () => {
		const h = await start();
		await t.deps.db.update(signInHandoff).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(signInHandoff.secretHash, await sha256Hex(h.secret)));
		const res = await ana.post(`/v1/auth/handoff/${h.code}/approve`);
		expect(res.status).toBe(409);

		const bo = await t.signUp("bo@example.com", "Bo");
		const h2 = await start();
		expect((await bo.post(`/v1/auth/handoff/${h2.code}/approve`)).status).toBe(200);
		await t.deps.db.update(user).set({ disabledAt: new Date() }).where(eq(user.id, bo.id));
		const out = await redeem(h2.secret);
		expect(await body<Status>(out)).toEqual({ status: "expired" });
		expect(out.headers.get("set-cookie")).toBeNull();
	});
});


import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { body, cookieFrom, createTestApp, TEST_PASSWORD, type TestApp } from "../testing/harness.ts";
import { user } from "../db/schema/index.ts";

let t: TestApp;
beforeAll(async () => {
	t = await createTestApp();
});
afterAll(() => t.close());

const codeFor = (email: string) => t.lastEmail(email).match(/\b(\d{6})\b/)![1]!;

describe("auth", () => {
	test("sign up, read the session, sign out, sign in", async () => {
		const alice = await t.signUp("alice@example.com", "Alice", { verified: false });
		expect(alice.cookie).toStartWith("yard_session=");

		const me = await body(await alice.get("/v1/auth/me"));
		expect(me.user).toMatchObject({ email: "alice@example.com", name: "Alice", emailVerified: false });
		expect(me.orgs).toEqual([]);

		expect((await alice.post("/v1/auth/signout")).status).toBe(200);
		expect((await alice.get("/v1/auth/me")).status).toBe(401);

		const res = await t.request("/v1/auth/signin", { method: "POST", json: { email: "Alice@Example.com ", password: TEST_PASSWORD } });
		expect(res.status).toBe(200);
		expect((await t.request("/v1/auth/me", { cookie: cookieFrom(res) })).status).toBe(200);
	});

	test("the session cookie is HttpOnly and the token is not stored", async () => {
		const res = await t.request("/v1/auth/signup", { method: "POST", json: { email: "cookie@example.com", password: TEST_PASSWORD, name: "C" }, ip: "10.9.9.1" });
		const header = res.headers.get("set-cookie")!;
		expect(header).toContain("HttpOnly");
		expect(header).toContain("SameSite=Lax");
		const token = cookieFrom(res).split("=")[1]!;
		const rows = await t.deps.db.query.session.findMany();
		expect(rows.some((r) => r.id === token)).toBe(false);
	});

	test("duplicate emails and weak passwords are rejected", async () => {
		await t.signUp("dup@example.com");
		const again = await t.request("/v1/auth/signup", { method: "POST", json: { email: "DUP@example.com", password: TEST_PASSWORD, name: "D" }, ip: "10.9.9.2" });
		expect(again.status).toBe(409);
		const weak = await t.request("/v1/auth/signup", { method: "POST", json: { email: "weak@example.com", password: "short", name: "W" }, ip: "10.9.9.3" });
		expect(weak.status).toBe(400);
		expect((await body(weak)).code).toBe("invalid_request");
	});

	test("unknown email and wrong password give the same answer", async () => {
		await t.signUp("bob@example.com");
		const wrong = await t.request("/v1/auth/signin", { method: "POST", json: { email: "bob@example.com", password: "not the password" }, ip: "10.8.0.1" });
		const unknown = await t.request("/v1/auth/signin", { method: "POST", json: { email: "nobody@example.com", password: "not the password" }, ip: "10.8.0.2" });
		expect(wrong.status).toBe(401);
		expect(unknown.status).toBe(401);
		expect(await body(wrong)).toEqual(await body(unknown));
	});

	test("sign-in is rate limited per email", async () => {
		await t.signUp("limited@example.com");
		const attempt = (password: string, ip: string) => t.request("/v1/auth/signin", { method: "POST", json: { email: "limited@example.com", password }, ip });
		for (let i = 0; i < 5; i++) expect((await attempt("wrong password!", `10.7.0.${i}`)).status).toBe(401);
		// Even the right password is refused once the window is full.
		const blocked = await attempt(TEST_PASSWORD, "10.7.0.99");
		expect(blocked.status).toBe(429);
		expect((await body(blocked)).code).toBe("rate_limited");
	});

	test("email verification: wrong code, right code, resend replaces the code", async () => {
		const carol = await t.signUp("carol@example.com", undefined, { verified: false });
		const first = codeFor("carol@example.com");
		const wrong = first === "000000" ? "000001" : "000000";
		expect((await carol.post("/v1/auth/verify", { code: wrong })).status).toBe(400);

		expect((await carol.post("/v1/auth/verify/resend")).status).toBe(200);
		const second = codeFor("carol@example.com");
		if (second !== first) expect((await carol.post("/v1/auth/verify", { code: first })).status).toBe(400);

		const ok = await carol.post("/v1/auth/verify", { code: second });
		expect(ok.status).toBe(200);
		expect((await body(ok)).user.emailVerified).toBe(true);
	});

	test("changing the password signs out other sessions", async () => {
		const dave = await t.signUp("dave@example.com");
		const other = cookieFrom(await t.request("/v1/auth/signin", { method: "POST", json: { email: "dave@example.com", password: TEST_PASSWORD } }));
		const changed = await dave.put("/v1/auth/password", { current: TEST_PASSWORD, next: "a brand new passphrase" });
		expect(changed.status).toBe(200);
		expect((await t.request("/v1/auth/me", { cookie: other })).status).toBe(401);
		expect((await t.request("/v1/auth/me", { cookie: cookieFrom(changed) })).status).toBe(200);
		const old = await t.request("/v1/auth/signin", { method: "POST", json: { email: "dave@example.com", password: TEST_PASSWORD }, ip: "10.6.0.1" });
		expect(old.status).toBe(401);
	});
});

describe("email verification is required", () => {
	test("unverified accounts can only verify", async () => {
		const erin = await t.signUp("erin@example.com", undefined, { verified: false });
		expect((await erin.get("/v1/auth/me")).status).toBe(200);
		const blocked = await erin.post("/v1/orgs", { name: "Erin Co" });
		expect(blocked.status).toBe(403);
		expect((await body(blocked)).code).toBe("email_unverified");
		expect((await erin.post("/v1/auth/verify", { code: codeFor("erin@example.com") })).status).toBe(200);
		expect((await erin.post("/v1/orgs", { name: "Erin Co" })).status).toBe(200);
	});

	test("appearance preferences follow the account, are merged per field and are nobody else's", async () => {
		const pia = await t.signUp("pia@example.com", "Pia");
		const ole = await t.signUp("ole@example.com", "Ole");
		expect((await body(await pia.get("/v1/auth/me/preferences"))).preferences).toEqual({});

		await pia.patch("/v1/auth/me/preferences", { layout: { leftPinned: false, leftWidth: 300 }, canvas: { snap: true } });
		const merged = await body(await pia.patch("/v1/auth/me/preferences", { layout: { leftWidth: 320 } }));
		expect(merged.preferences).toEqual({ layout: { leftPinned: false, leftWidth: 320 }, canvas: { snap: true } });
		expect((await body(await pia.get("/v1/auth/me/preferences"))).preferences).toEqual(merged.preferences);

		expect((await body(await ole.get("/v1/auth/me/preferences"))).preferences).toEqual({});
		expect((await pia.patch("/v1/auth/me/preferences", { canvas: { mergeReach: 999 } })).status).toBe(400);
	});

	test("the pasted-text threshold is kept on the account, can be turned off, and is checked", async () => {
		const pia = await t.signUp("pia3@example.com", "Pia");
		await pia.patch("/v1/auth/me/preferences", { canvas: { snap: true }, composer: { pasteAsFileAt: 5_000 } });
		expect((await body(await pia.get("/v1/auth/me/preferences"))).preferences).toEqual({ canvas: { snap: true }, composer: { pasteAsFileAt: 5_000 } });
		const off = await body(await pia.patch("/v1/auth/me/preferences", { composer: { pasteAsFileAt: null } }));
		expect(off.preferences.composer).toEqual({ pasteAsFileAt: null });
		for (const pasteAsFileAt of [999, 100_001, 2_500.5]) {
			expect((await pia.patch("/v1/auth/me/preferences", { composer: { pasteAsFileAt } })).status).toBe(400);
		}
		expect((await body(await pia.get("/v1/auth/me/preferences"))).preferences.composer).toEqual({ pasteAsFileAt: null });
	});

	test("recently opened items are the account's own list, replaced whole and checked", async () => {
		const pia = await t.signUp("pia2@example.com", "Pia");
		const ole = await t.signUp("ole2@example.com", "Ole");
		const item = { kind: "doc", id: "d1", workspace: "w1", title: "Plan", at: "2026-10-14T10:00:00.000Z", count: 2, since: "2026-10-01T10:00:00.000Z" };
		await pia.patch("/v1/auth/me/preferences", { canvas: { snap: true }, recent: [item, { ...item, id: "d2", kind: "file" }] });
		const next = await body(await pia.patch("/v1/auth/me/preferences", { recent: [{ ...item, id: "d3" }] }));
		expect(next.preferences).toEqual({ canvas: { snap: true }, recent: [{ ...item, id: "d3" }] });
		expect((await body(await ole.get("/v1/auth/me/preferences"))).preferences).toEqual({});
		expect((await pia.patch("/v1/auth/me/preferences", { recent: [{ ...item, kind: "board" }] })).status).toBe(400);
	});

	test("a new account is shown the first steps once; an account made before they existed never is", async () => {
		const kai = await t.signUp("kai@example.com", "Kai");
		expect((await body(await kai.get("/v1/auth/me"))).user.onboarded).toBe(false);
		// What the second step saves, with the other sections left as they are.
		await kai.patch("/v1/auth/me/preferences", { canvas: { snap: true } });
		const saved = await body(await kai.patch("/v1/auth/me/preferences", { context: { workspace: "workspace" } }));
		expect(saved.preferences).toEqual({ canvas: { snap: true }, context: { workspace: "workspace" } });
		expect((await kai.patch("/v1/auth/me/preferences", { context: { project: "workspace" } })).status).toBe(400);

		// Finished or skipped: done for the account, in every browser, however often it is said.
		expect((await body(await kai.post("/v1/auth/me/onboarding"))).user.onboarded).toBe(true);
		expect((await body(await kai.post("/v1/auth/me/onboarding"))).user.onboarded).toBe(true);
		const again = await t.request("/v1/auth/signin", { method: "POST", json: { email: "kai@example.com", password: TEST_PASSWORD } });
		expect((await body(await t.request("/v1/auth/me", { cookie: cookieFrom(again) }))).user.onboarded).toBe(true);

		// A row that signing up did not make (as every row from before the column) has the column's default: already done.
		const [old] = await t.deps.db.insert(user).values({ email: "old@example.com", name: "Old", passwordHash: "x" }).returning();
		expect(old!.onboardedAt).toBeInstanceOf(Date);
	});
});

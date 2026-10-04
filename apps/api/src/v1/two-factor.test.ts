import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { totpCode } from "../auth/totp.ts";
import { body, createTestApp, TEST_PASSWORD, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
});
afterAll(() => t.close());

const signIn = (password = TEST_PASSWORD) => t.request("/v1/auth/signin", { method: "POST", json: { email: "alex@northport.dev", password }, ip: "10.9.9.9" } as never);
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;

describe("two-factor sign-in", () => {
	test("an authenticator app turns the password into the first of two steps; a recovery code works once", async () => {
		const setup = await body(await alex.post("/v1/auth/2fa/totp/setup"));
		expect(setup.otpauthUrl).toStartWith("otpauth://totp/Yard:alex%40northport.dev?secret=");
		expect((await alex.post("/v1/auth/2fa/totp/enable", { code: "000000" })).status).toBe(400);
		const enabled = await body(await alex.post("/v1/auth/2fa/totp/enable", { code: totpCode(setup.secret) }));
		expect(enabled.recoveryCodes).toHaveLength(10);
		// Nothing readable is stored.
		expect(JSON.stringify(await t.deps.db.query.secret.findMany())).not.toContain(setup.secret);
		expect((await body(await alex.get("/v1/auth/me"))).user.twoFactor).toEqual({ totp: true, email: false, passkeys: 0, recoveryCodesLeft: 10, preferred: "totp" });

		// The password alone no longer opens a session.
		const first = await signIn();
		expect(cookieOf(first)).not.toContain("yard_session=");
		const { twoFactor } = await body(first);
		expect(twoFactor.methods).toEqual(["totp", "recovery"]);
		const wrong = await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: twoFactor.challengeId, code: "123456" } });
		expect([wrong.status, (await body(wrong)).code]).toEqual([400, "code_invalid"]);
		// The same challenge can be tried again.
		const right = await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: twoFactor.challengeId, code: totpCode(setup.secret) } });
		expect(right.status).toBe(200);
		expect(cookieOf(right)).toContain("yard_session=");
		// … but only once it worked.
		expect((await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: twoFactor.challengeId, code: totpCode(setup.secret) } })).status).toBe(401);

		// A recovery code, once.
		const second = (await body(await signIn())).twoFactor;
		expect((await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: second.challengeId, code: enabled.recoveryCodes[0] } })).status).toBe(200);
		const third = (await body(await signIn())).twoFactor;
		expect((await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: third.challengeId, code: enabled.recoveryCodes[0] } })).status).toBe(400);
		expect((await body(await alex.get("/v1/auth/me"))).user.twoFactor.recoveryCodesLeft).toBe(9);

		// A challenge gives up after a few wrong codes.
		for (let i = 0; i < 4; i++) await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: third.challengeId, code: "000000" } });
		expect((await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: third.challengeId, code: totpCode(setup.secret) } })).status).toBe(401);

		// Turning it off needs a code too, and then a password is enough again.
		expect((await alex.post("/v1/auth/2fa/totp/disable", { code: "000000" })).status).toBe(400);
		expect((await alex.post("/v1/auth/2fa/totp/disable", { code: totpCode(setup.secret) })).status).toBe(200);
		expect((await body(await signIn())).user.email).toBe("alex@northport.dev");
	});

	test("passkey sign-in refuses what it cannot verify", async () => {
		const options = await body(await t.request("/v1/auth/passkeys/login/options", { method: "POST", json: {} }));
		expect(options.rpId).toBe("localhost");
		expect(typeof options.ticket).toBe("string");
		expect(typeof options.challenge).toBe("string");
		const unknown = await t.request("/v1/auth/passkeys/login/verify", { method: "POST", json: { ticket: options.ticket, response: { id: "not-registered", rawId: "not-registered", type: "public-key", response: {} } } });
		expect(unknown.status).toBe(401);
		// A ticket is used up by the attempt.
		const reused = await t.request("/v1/auth/passkeys/login/verify", { method: "POST", json: { ticket: options.ticket, response: { id: "x" } } });
		expect(reused.status).toBe(401);
		const register = await body(await alex.post("/v1/auth/passkeys/register/options"));
		expect(register).toMatchObject({ rp: { name: "Yard", id: "localhost" }, user: { name: "alex@northport.dev" } });
		expect((await alex.post("/v1/auth/passkeys/register/verify", { name: "Laptop", response: { id: "x", rawId: "x", type: "public-key", response: {} } })).status).toBe(400);
	});

	test("an emailed code can be the second step, and the default", async () => {
		const sam = await t.signUp("sam@northport.dev", "Sam Lee");
		const unverified = await t.signUp("kai@northport.dev", "Kai Ono", { verified: false });
		const lastCode = (to: string) => t.deps.mailer.list(to).at(-1)?.text.match(/\b(\d{6})\b/)?.[1] ?? "";
		const samSignIn = () => t.request("/v1/auth/signin", { method: "POST", json: { email: "sam@northport.dev", password: TEST_PASSWORD }, ip: "10.9.9.10" } as never);

		// Only a verified address, and only once a mailed code confirms it.
		expect((await unverified.post("/v1/auth/2fa/email/setup")).status).toBe(403);
		expect((await sam.post("/v1/auth/2fa/email/enable", { code: "000000" })).status).toBe(409);
		expect((await sam.post("/v1/auth/2fa/email/setup")).status).toBe(200);
		expect((await sam.post("/v1/auth/2fa/email/enable", { code: lastCode("sam@northport.dev") === "000000" ? "111111" : "000000" })).status).toBe(400);
		const enabled = await body(await sam.post("/v1/auth/2fa/email/enable", { code: lastCode("sam@northport.dev") }));
		expect(enabled.user.twoFactor).toEqual({ totp: false, email: true, passkeys: 0, recoveryCodesLeft: 0, preferred: "email" });
		// A method that is not set up cannot be the default.
		expect((await sam.put("/v1/auth/2fa/preferred", { method: "passkey" })).status).toBe(409);
		expect((await body(await sam.put("/v1/auth/2fa/preferred", { method: "email" }))).user.twoFactor.preferred).toBe("email");

		// The password is now the first step, and the code is mailed without asking.
		const sent = t.deps.mailer.list("sam@northport.dev").length;
		const first = await samSignIn();
		expect(cookieOf(first)).not.toContain("yard_session=");
		const { twoFactor } = await body(first);
		expect(twoFactor.methods).toEqual(["email"]);
		expect(twoFactor.preferred).toBe("email");
		expect(t.deps.mailer.list("sam@northport.dev").length).toBe(sent + 1);
		const code = lastCode("sam@northport.dev");
		const wrong = await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: twoFactor.challengeId, code: code === "000000" ? "111111" : "000000" } });
		expect([wrong.status, (await body(wrong)).code]).toEqual([400, "code_invalid"]);
		// A new code replaces the old one.
		expect((await t.request("/v1/auth/2fa/email/send", { method: "POST", json: { challengeId: twoFactor.challengeId } })).status).toBe(200);
		const fresh = lastCode("sam@northport.dev");
		const right = await t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId: twoFactor.challengeId, code: fresh } });
		expect(right.status).toBe(200);
		expect(cookieOf(right)).toContain("yard_session=");
		// Sending for a challenge without email codes, or one that is gone, is refused.
		expect((await t.request("/v1/auth/2fa/email/send", { method: "POST", json: { challengeId: twoFactor.challengeId } })).status).toBe(401);

		// Turning it off needs the password; then the password is enough again.
		expect((await sam.post("/v1/auth/2fa/email/disable", { password: "not the password" })).status).toBe(401);
		const off = await body(await sam.post("/v1/auth/2fa/email/disable", { password: TEST_PASSWORD }));
		expect(off.user.twoFactor).toMatchObject({ email: false, preferred: null });
		expect((await body(await samSignIn())).user.email).toBe("sam@northport.dev");
	});
});

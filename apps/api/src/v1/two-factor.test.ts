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

const signInAs = (email: string, ip: string) => t.request("/v1/auth/signin", { method: "POST", json: { email, password: TEST_PASSWORD }, ip } as never);
const signIn = () => signInAs("alex@northport.dev", "10.9.9.9");
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;
const verify = (challengeId: string, code: string) => t.request("/v1/auth/2fa/verify", { method: "POST", json: { challengeId, code } });
const sendCode = (challengeId: string) => t.request("/v1/auth/2fa/email/send", { method: "POST", json: { challengeId } });

describe("two-factor sign-in", () => {
	test("an authenticator app turns the password into the first of two steps; a recovery code works once", async () => {
		const setup = await body(alex.post("/v1/auth/2fa/totp/setup"));
		expect(setup.otpauthUrl).toStartWith("otpauth://totp/Yard:alex%40northport.dev?secret=");
		expect((await alex.post("/v1/auth/2fa/totp/enable", { code: "000000" })).status).toBe(400);
		const enabled = await body(alex.post("/v1/auth/2fa/totp/enable", { code: totpCode(setup.secret) }));
		expect(enabled.recoveryCodes).toHaveLength(10);
		// Nothing readable is stored.
		expect(JSON.stringify(await t.deps.db.query.secret.findMany())).not.toContain(setup.secret);
		expect((await body(alex.get("/v1/auth/me"))).user.twoFactor).toEqual({ totp: true, email: true, passkeys: 0, recoveryCodesLeft: 10, preferred: "totp" });

		// The password alone no longer opens a session.
		const first = await signIn();
		expect(cookieOf(first)).not.toContain("yard_session=");
		const { twoFactor } = await body(first);
		expect(twoFactor.methods).toEqual(["totp", "recovery", "email"]);
		expect(twoFactor.preferred).toBe("totp");
		const wrong = await verify(twoFactor.challengeId, "123456");
		expect([wrong.status, (await body(wrong)).code]).toEqual([400, "code_invalid"]);
		// The same challenge can be tried again.
		const right = await verify(twoFactor.challengeId, totpCode(setup.secret));
		expect(right.status).toBe(200);
		expect(cookieOf(right)).toContain("yard_session=");
		// … but only once it worked.
		expect((await verify(twoFactor.challengeId, totpCode(setup.secret))).status).toBe(401);

		// A recovery code, once.
		const second = (await body(signIn())).twoFactor;
		expect((await verify(second.challengeId, enabled.recoveryCodes[0])).status).toBe(200);
		const third = (await body(signIn())).twoFactor;
		expect((await verify(third.challengeId, enabled.recoveryCodes[0])).status).toBe(400);
		expect((await body(alex.get("/v1/auth/me"))).user.twoFactor.recoveryCodesLeft).toBe(9);

		// A challenge gives up after a few wrong codes.
		for (let i = 0; i < 4; i++) await verify(third.challengeId, "000000");
		expect((await verify(third.challengeId, totpCode(setup.secret))).status).toBe(401);

		// Turning it off needs a code too, and then a password is enough again.
		expect((await alex.post("/v1/auth/2fa/totp/disable", { code: "000000" })).status).toBe(400);
		expect((await alex.post("/v1/auth/2fa/totp/disable", { code: totpCode(setup.secret) })).status).toBe(200);
		expect((await body(signIn())).user.email).toBe("alex@northport.dev");
	});

	test("passkey sign-in refuses what it cannot verify", async () => {
		const options = await body(t.request("/v1/auth/passkeys/login/options", { method: "POST", json: {} }));
		expect(options.rpId).toBe("localhost");
		expect(typeof options.ticket).toBe("string");
		expect(typeof options.challenge).toBe("string");
		const login = (response: unknown) => t.request("/v1/auth/passkeys/login/verify", { method: "POST", json: { ticket: options.ticket, response } });
		expect((await login({ id: "not-registered", rawId: "not-registered", type: "public-key", response: {} })).status).toBe(401);
		// A ticket is used up by the attempt.
		expect((await login({ id: "x" })).status).toBe(401);
		const register = await body(alex.post("/v1/auth/passkeys/register/options"));
		expect(register).toMatchObject({ rp: { name: "Yard", id: "localhost" }, user: { name: "alex@northport.dev" } });
		expect((await alex.post("/v1/auth/passkeys/register/verify", { name: "Laptop", response: { id: "x", rawId: "x", type: "public-key", response: {} } })).status).toBe(400);
	});

	test("an emailed code is the backup for a second step, on unless turned off, and can be the default", async () => {
		const sam = await t.signUp("sam@northport.dev", "Sam Lee");
		const mailed = () => t.deps.mailer.list("sam@northport.dev");
		const lastCode = () => mailed().at(-1)?.text.match(/\b(\d{6})\b/)?.[1] ?? "";
		const samSignIn = () => signInAs("sam@northport.dev", "10.9.9.10");
		const other = (code: string) => (code === "000000" ? "111111" : "000000");

		// On from the start, but on its own it does not add a step.
		expect((await body(sam.get("/v1/auth/me"))).user.twoFactor).toEqual({ totp: false, email: true, passkeys: 0, recoveryCodesLeft: 0, preferred: null });
		expect((await body(samSignIn())).user.email).toBe("sam@northport.dev");
		expect((await sam.put("/v1/auth/2fa/preferred", { method: "email" })).status).toBe(409);

		// With an authenticator app, email is offered next to it.
		const setup = await body(sam.post("/v1/auth/2fa/totp/setup"));
		await sam.post("/v1/auth/2fa/totp/enable", { code: totpCode(setup.secret) });
		const sent = mailed().length;
		const first = (await body(samSignIn())).twoFactor;
		expect(first).toMatchObject({ methods: ["totp", "recovery", "email"], preferred: "totp" });
		// Not the default, so nothing is mailed until asked for.
		expect(mailed().length).toBe(sent);
		expect((await sendCode(first.challengeId)).status).toBe(200);
		const code = lastCode();
		const wrong = await verify(first.challengeId, other(code));
		expect([wrong.status, (await body(wrong)).code]).toEqual([400, "code_invalid"]);
		const right = await verify(first.challengeId, code);
		expect(right.status).toBe(200);
		expect(cookieOf(right)).toContain("yard_session=");
		// The challenge is used up.
		expect((await sendCode(first.challengeId)).status).toBe(401);

		// As the default, the code is mailed with the challenge.
		expect((await body(sam.put("/v1/auth/2fa/preferred", { method: "email" }))).user.twoFactor.preferred).toBe("email");
		const second = (await body(samSignIn())).twoFactor;
		expect(second.preferred).toBe("email");
		expect((await verify(second.challengeId, lastCode())).status).toBe(200);

		// Turning it off needs the password; the default falls back to the app and email is no longer offered.
		expect((await sam.post("/v1/auth/2fa/email/disable", { password: "not the password" })).status).toBe(401);
		const off = await body(sam.post("/v1/auth/2fa/email/disable", { password: TEST_PASSWORD }));
		expect(off.user.twoFactor).toMatchObject({ email: false, preferred: "totp" });
		const third = (await body(samSignIn())).twoFactor;
		expect(third.methods).toEqual(["totp", "recovery"]);
		expect((await sendCode(third.challengeId)).status).toBe(409);

		// Back on with a mailed code.
		expect((await sam.post("/v1/auth/2fa/email/enable", { code: "000000" })).status).toBe(409);
		expect((await sam.post("/v1/auth/2fa/email/setup")).status).toBe(200);
		expect((await sam.post("/v1/auth/2fa/email/enable", { code: other(lastCode()) })).status).toBe(400);
		const on = await body(sam.post("/v1/auth/2fa/email/enable", { code: lastCode() }));
		expect(on.user.twoFactor).toMatchObject({ email: true, preferred: "email" });
	});
});

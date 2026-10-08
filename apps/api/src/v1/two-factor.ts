import { createRoute, z } from "@hono/zod-openapi";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, AuthenticatorTransportFuture, RegistrationResponseJSON } from "@simplewebauthn/server";
import { RequestError, sha256Hex } from "@yard/shared";
import { EmailFactorDisableBody, Ok, Passkey, PasskeyLoginBody, PasskeyLoginOptionsBody, PasskeyRegisterBody, type PrimaryFactor, RecoveryCodes, type SecondFactor, TotpCodeBody, TotpSetup, TwoFactorEmailSendBody, TwoFactorPreferredBody, TwoFactorVerifyBody, UserResponse } from "@yard/shared/contract";
import { and, count, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App } from "../app.ts";
import { verifyPassword } from "../auth/password.ts";
import { startSession, type UserRow } from "../auth/session.ts";
import { newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from "../auth/totp.ts";
import { passkey, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { preferredFactor, toUser } from "../lib/dto.ts";
import { confirmEmailCodesEmail, signInCodeEmail } from "../lib/emails.ts";
import { OneTimeStates } from "../lib/one-time.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";

const tags = ["auth"];
const TOTP = "totp";
const TOTP_PENDING = "totp:pending";
const RECOVERY = "totp:recovery";
const EMAIL_PENDING = "2fa:email:pending";
const EMAIL_CODE_TTL_MS = 5 * 60_000;

const totpSetup = createRoute({ method: "post", path: "/auth/2fa/totp/setup", tags, summary: "Start adding an authenticator app", responses: { 200: jsonRes(TotpSetup), ...errorResponses } });
const totpEnable = createRoute({ method: "post", path: "/auth/2fa/totp/enable", tags, summary: "Confirm the authenticator app with a code; returns recovery codes once", request: { body: jsonBody(TotpCodeBody) }, responses: { 200: jsonRes(RecoveryCodes), ...errorResponses } });
const totpDisable = createRoute({ method: "post", path: "/auth/2fa/totp/disable", tags, summary: "Stop asking for authenticator codes", request: { body: jsonBody(TotpCodeBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const verify = createRoute({ method: "post", path: "/auth/2fa/verify", tags, summary: "Finish signing in with an authenticator, email or recovery code", request: { body: jsonBody(TwoFactorVerifyBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const emailSend = createRoute({ method: "post", path: "/auth/2fa/email/send", tags, summary: "Mail a sign-in code for a half-done sign-in", request: { body: jsonBody(TwoFactorEmailSendBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const emailSetup = createRoute({ method: "post", path: "/auth/2fa/email/setup", tags, summary: "Start using email codes: mails a code to confirm", responses: { 200: jsonRes(Ok), ...errorResponses } });
const emailEnable = createRoute({ method: "post", path: "/auth/2fa/email/enable", tags, summary: "Confirm email codes with the mailed code", request: { body: jsonBody(TotpCodeBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const emailDisable = createRoute({ method: "post", path: "/auth/2fa/email/disable", tags, summary: "Stop asking for email codes; needs the password", request: { body: jsonBody(EmailFactorDisableBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const preferred = createRoute({ method: "put", path: "/auth/2fa/preferred", tags, summary: "Choose the second step sign-in starts with", request: { body: jsonBody(TwoFactorPreferredBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const passkeys = createRoute({ method: "get", path: "/auth/passkeys", tags, summary: "The caller's passkeys", responses: { 200: jsonRes(z.object({ passkeys: z.array(Passkey) })), ...errorResponses } });
const registerOptions = createRoute({ method: "post", path: "/auth/passkeys/register/options", tags, summary: "Options for creating a passkey", responses: { 200: jsonRes(z.record(z.string(), z.unknown())), ...errorResponses } });
const register = createRoute({ method: "post", path: "/auth/passkeys/register/verify", tags, summary: "Save a new passkey", request: { body: jsonBody(PasskeyRegisterBody) }, responses: { 200: jsonRes(Passkey), ...errorResponses } });
const removePasskey = createRoute({ method: "delete", path: "/auth/passkeys/{id}", tags, summary: "Remove a passkey", request: { params: z.object({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const loginOptions = createRoute({ method: "post", path: "/auth/passkeys/login/options", tags, summary: "Options for signing in with a passkey", request: { body: jsonBody(PasskeyLoginOptionsBody) }, responses: { 200: jsonRes(z.record(z.string(), z.unknown())), ...errorResponses } });
const login = createRoute({ method: "post", path: "/auth/passkeys/login/verify", tags, summary: "Sign in with a passkey", request: { body: jsonBody(PasskeyLoginBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });

/** A password was accepted for this user; the second step decides whether a session follows. */
export interface PendingSignIn {
	userId: string;
	methods: SecondFactor[];
	attempts: number;
	/** The hash of the code last mailed for this sign-in. */
	email?: { hash: string; expiresAt: number };
}

/** In memory: a sign-in that is half done is short-lived, and a restart just asks for the password again. */
export const pendingSignIns = new OneTimeStates<PendingSignIn>(5 * 60_000);
const challenges = new OneTimeStates<{ userId: string | null; challenge: string }>(5 * 60_000);

/** What a person must still show after their password, or null when the password is enough. */
export async function secondFactors(deps: AppDeps, row: UserRow): Promise<PendingSignIn["methods"] | null> {
	const [keys] = await deps.db.select({ n: count() }).from(passkey).where(eq(passkey.userId, row.id));
	const methods: PendingSignIn["methods"] = [];
	if (row.totpEnabled) methods.push("totp", "recovery");
	if ((keys?.n ?? 0) > 0) methods.push("passkey");
	if (!methods.length) return null;
	// A backup, so a lost passkey or phone does not lock the person out.
	if (row.emailTwoFactor && row.emailVerifiedAt) methods.push("email");
	return methods;
}

const newEmailCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
/** Its own prefix, so an emailed code never matches a recovery code's hash. */
const emailCodeHash = (userId: string, code: string) => sha256Hex(`2fa-email:${userId}:${code}`);

/** Mails a fresh sign-in code; it replaces any earlier one for this challenge. */
export async function sendSignInCode(deps: AppDeps, challengeId: string, row: UserRow): Promise<void> {
	const pending = pendingSignIns.peek(challengeId);
	if (!pending) return;
	const code = newEmailCode();
	pendingSignIns.update(challengeId, { ...pending, email: { hash: await emailCodeHash(row.id, code), expiresAt: Date.now() + EMAIL_CODE_TTL_MS } });
	await deps.mailer.send({ to: row.email, kind: "verify", ...signInCodeEmail(deps, code) });
}

/** The second step after a password or GitHub, or null when none is set up. Mails the code when email is the default. */
export async function startSecondStep(deps: AppDeps, row: UserRow): Promise<{ challengeId: string; methods: SecondFactor[]; preferred: PrimaryFactor } | null> {
	const methods = await secondFactors(deps, row);
	if (!methods) return null;
	const preferred = preferredFactor(methods.filter((m): m is PrimaryFactor => m !== "recovery"), row.twoFactorPreferred)!;
	const challengeId = pendingSignIns.issue({ userId: row.id, methods, attempts: 0 });
	if (preferred === "email") await sendSignInCode(deps, challengeId, row);
	return { challengeId, methods, preferred };
}

export async function factorCounts(deps: AppDeps, userId: string): Promise<{ passkeys: number; recoveryCodesLeft: number }> {
	const [keys] = await deps.db.select({ n: count() }).from(passkey).where(eq(passkey.userId, userId));
	const codes = (await deps.secrets.getJson<string[]>("user", userId, RECOVERY)) ?? [];
	return { passkeys: keys?.n ?? 0, recoveryCodesLeft: codes.length };
}

const toPasskey = (row: typeof passkey.$inferSelect) => ({ id: row.id, name: row.name, createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null });

/**
 * Optional second factors: an authenticator app (with ten single-use
 * recovery codes) and passkeys, with a code mailed to the verified address as
 * the backup for either (on unless turned off). A passkey signs a person in on its own —
 * it is both something they have and something only their device can
 * unlock — and, after a password, counts as the second step.
 */
export function registerTwoFactorRoutes(v1: App, deps: AppDeps): void {
	const { db, env, secrets, limiter } = deps;
	const rp = () => {
		const web = new URL(env.PUBLIC_WEB_URL);
		return { id: web.hostname, origins: env.WEB_ORIGINS.length ? env.WEB_ORIGINS : [web.origin] };
	};
	const finish = async (c: Context, row: UserRow) => {
		await startSession(c, db, env, row.id);
		return { user: toUser(row, await factorCounts(deps, row.id)) };
	};

	// ---- authenticator app ----------------------------------------------------------------

	v1.openapi(totpSetup, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const secret = newTotpSecret();
		await secrets.put("user", auth.user.id, TOTP_PENDING, secret);
		return c.json({ secret, otpauthUrl: otpauthUrl(secret, auth.user.email) }, 200);
	});

	v1.openapi(totpEnable, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await limiter.hit(`totp:${auth.user.id}`, LIMITS.signin);
		const secret = await secrets.get("user", auth.user.id, TOTP_PENDING);
		if (!secret) throw new RequestError(409, "totp_not_started", "Start adding the authenticator app again.");
		if (!verifyTotp(secret, c.req.valid("json").code)) throw new RequestError(400, "code_invalid", "That code is not correct. Check the time on your phone and try the next one.");
		const codes = newRecoveryCodes();
		await secrets.put("user", auth.user.id, TOTP, secret);
		await secrets.putJson("user", auth.user.id, RECOVERY, await Promise.all(codes.map((code) => sha256Hex(`${auth.user.id}:${code}`))));
		await secrets.delete("user", auth.user.id, TOTP_PENDING);
		await db.update(user).set({ totpEnabled: true }).where(eq(user.id, auth.user.id));
		return c.json({ recoveryCodes: codes }, 200);
	});

	v1.openapi(totpDisable, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await limiter.hit(`totp:${auth.user.id}`, LIMITS.signin);
		const secret = await secrets.get("user", auth.user.id, TOTP);
		if (!auth.user.totpEnabled || !secret) return c.json({ ok: true as const }, 200);
		if (!verifyTotp(secret, c.req.valid("json").code)) throw new RequestError(400, "code_invalid", "That code is not correct.");
		await secrets.delete("user", auth.user.id, TOTP);
		await secrets.delete("user", auth.user.id, RECOVERY);
		await db.update(user).set({ totpEnabled: false }).where(eq(user.id, auth.user.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(verify, async (c) => {
		const body = c.req.valid("json");
		await limiter.check(`2fa:ip:${clientIp(c)}`, LIMITS.signinIp);
		const pending = pendingSignIns.peek(body.challengeId);
		if (!pending) throw new RequestError(401, "challenge_expired", "That sign-in took too long. Enter your password again.");
		const [row] = await db.select().from(user).where(eq(user.id, pending.userId));
		if (!row) throw new RequestError(401, "challenge_expired", "That sign-in took too long. Enter your password again.");
		const code = body.code.trim().toLowerCase();
		const done = async () => {
			pendingSignIns.consume(body.challengeId);
			return c.json(await finish(c, row), 200);
		};
		const digits = code.replace(/\s/g, "");
		if (pending.email && pending.email.expiresAt > Date.now() && /^\d{6}$/.test(digits) && (await emailCodeHash(row.id, digits)) === pending.email.hash) return done();
		const secret = row.totpEnabled ? await secrets.get("user", row.id, TOTP) : null;
		if (secret && /^\d{6}$/.test(code.replace(/\s/g, "")) && verifyTotp(secret, code)) return done();
		// A recovery code works once.
		const hashes = (await secrets.getJson<string[]>("user", row.id, RECOVERY)) ?? [];
		const hash = await sha256Hex(`${row.id}:${code}`);
		if (hashes.includes(hash)) {
			await secrets.putJson("user", row.id, RECOVERY, hashes.filter((h) => h !== hash));
			return done();
		}
		await limiter.record(`2fa:ip:${clientIp(c)}`);
		// The same half-done sign-in may try a few times, then the password is asked for again.
		if (pending.attempts >= 4) {
			pendingSignIns.consume(body.challengeId);
			throw new RequestError(401, "challenge_expired", "Too many wrong codes. Enter your password again.");
		}
		pendingSignIns.update(body.challengeId, { ...pending, attempts: pending.attempts + 1 });
		throw new RequestError(400, "code_invalid", "That code is not correct.");
	});

	// ---- email codes ----------------------------------------------------------------------

	v1.openapi(emailSend, async (c) => {
		const { challengeId } = c.req.valid("json");
		await limiter.check(`2fa:ip:${clientIp(c)}`, LIMITS.signinIp);
		const pending = pendingSignIns.peek(challengeId);
		const [row] = pending ? await db.select().from(user).where(eq(user.id, pending.userId)) : [];
		if (!pending || !row) throw new RequestError(401, "challenge_expired", "That sign-in took too long. Enter your password again.");
		if (!pending.methods.includes("email")) throw new RequestError(409, "factor_not_enabled", "Email codes are not set up for this account.");
		await limiter.hit(`2fa-email:${row.id}`, LIMITS.resend);
		await sendSignInCode(deps, challengeId, row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(emailSetup, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		if (!auth.user.emailVerifiedAt) throw new RequestError(409, "email_unverified", "Verify your email first.");
		await limiter.hit(`resend:${auth.user.id}`, LIMITS.resend);
		const code = newEmailCode();
		await secrets.putJson("user", auth.user.id, EMAIL_PENDING, { hash: await emailCodeHash(auth.user.id, code), expiresAt: Date.now() + EMAIL_CODE_TTL_MS });
		await deps.mailer.send({ to: auth.user.email, kind: "verify", ...confirmEmailCodesEmail(deps, code) });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(emailEnable, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await limiter.hit(`totp:${auth.user.id}`, LIMITS.signin);
		const setup = await secrets.getJson<{ hash: string; expiresAt: number }>("user", auth.user.id, EMAIL_PENDING);
		if (!setup || setup.expiresAt < Date.now()) throw new RequestError(409, "email_factor_not_started", "That code has expired. Send a new one.");
		if ((await emailCodeHash(auth.user.id, c.req.valid("json").code.replace(/\s/g, ""))) !== setup.hash) throw new RequestError(400, "code_invalid", "That code is not correct.");
		await secrets.delete("user", auth.user.id, EMAIL_PENDING);
		const [row] = await db.update(user).set({ emailTwoFactor: true }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!, await factorCounts(deps, row!.id)) }, 200);
	});

	v1.openapi(emailDisable, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const key = `signin:email:${auth.user.email}`;
		await limiter.check(key, LIMITS.signin);
		if (!(await verifyPassword(c.req.valid("json").password, auth.user.passwordHash))) {
			await limiter.record(key);
			throw new RequestError(401, "invalid_credentials", "That password is not correct.");
		}
		const [row] = await db.update(user).set({ emailTwoFactor: false }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!, await factorCounts(deps, row!.id)) }, 200);
	});

	v1.openapi(preferred, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const { method } = c.req.valid("json");
		if (!((await secondFactors(deps, auth.user)) ?? []).includes(method)) throw new RequestError(409, "factor_not_enabled", "Set that method up first.");
		const [row] = await db.update(user).set({ twoFactorPreferred: method }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!, await factorCounts(deps, row!.id)) }, 200);
	});

	// ---- passkeys -------------------------------------------------------------------------

	v1.openapi(passkeys, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const rows = await db.select().from(passkey).where(eq(passkey.userId, auth.user.id)).orderBy(passkey.createdAt);
		return c.json({ passkeys: rows.map(toPasskey) }, 200);
	});

	v1.openapi(registerOptions, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const existing = await db.select({ credentialId: passkey.credentialId, transports: passkey.transports }).from(passkey).where(eq(passkey.userId, auth.user.id));
		const options = await generateRegistrationOptions({
			rpName: "Yard",
			rpID: rp().id,
			userName: auth.user.email,
			userDisplayName: auth.user.name,
			userID: new TextEncoder().encode(auth.user.id),
			attestationType: "none",
			excludeCredentials: existing.map((k) => ({ id: k.credentialId, transports: (k.transports?.split(",") ?? []) as AuthenticatorTransportFuture[] })),
			authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
		});
		await secrets.put("user", auth.user.id, "passkey:challenge", options.challenge);
		return c.json(options as unknown as Record<string, unknown>, 200);
	});

	v1.openapi(register, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		const body = c.req.valid("json");
		const expectedChallenge = await secrets.get("user", auth.user.id, "passkey:challenge");
		if (!expectedChallenge) throw new RequestError(409, "passkey_not_started", "Start adding the passkey again.");
		await secrets.delete("user", auth.user.id, "passkey:challenge");
		let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
		try {
			result = await verifyRegistrationResponse({ response: body.response as unknown as RegistrationResponseJSON, expectedChallenge, expectedOrigin: rp().origins, expectedRPID: rp().id });
		} catch (err) {
			throw new RequestError(400, "passkey_invalid", err instanceof Error ? err.message : "The passkey could not be verified.");
		}
		if (!result.verified || !result.registrationInfo) throw new RequestError(400, "passkey_invalid", "The passkey could not be verified.");
		const { credential } = result.registrationInfo;
		const [row] = await db
			.insert(passkey)
			.values({ userId: auth.user.id, credentialId: credential.id, publicKey: Buffer.from(credential.publicKey).toString("base64url"), counter: credential.counter, transports: credential.transports?.join(",") ?? null, name: body.name })
			.returning();
		return c.json(toPasskey(row!), 200);
	});

	v1.openapi(removePasskey, async (c) => {
		const auth = requireAuth(c, { allowPending: true });
		await db.delete(passkey).where(and(eq(passkey.id, c.req.valid("param").id), eq(passkey.userId, auth.user.id)));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(loginOptions, async (c) => {
		await limiter.check(`passkey:ip:${clientIp(c)}`, LIMITS.signinIp);
		const { challengeId } = c.req.valid("json");
		// After a password: the challenge stays tied to that person, and only their keys are offered.
		let userId: string | null = null;
		if (challengeId) {
			const pending = pendingSignIns.peek(challengeId);
			if (!pending) throw new RequestError(401, "challenge_expired", "That sign-in took too long. Enter your password again.");
			userId = pending.userId;
		}
		const keys = userId ? await db.select({ credentialId: passkey.credentialId, transports: passkey.transports }).from(passkey).where(eq(passkey.userId, userId)) : [];
		const options = await generateAuthenticationOptions({ rpID: rp().id, userVerification: "preferred", allowCredentials: keys.map((k) => ({ id: k.credentialId, transports: (k.transports?.split(",") ?? []) as AuthenticatorTransportFuture[] })) });
		const ticket = challenges.issue({ userId, challenge: options.challenge });
		return c.json({ ...(options as unknown as Record<string, unknown>), ticket }, 200);
	});

	v1.openapi(login, async (c) => {
		const body = c.req.valid("json");
		const response = body.response as unknown as AuthenticationResponseJSON;
		await limiter.check(`passkey:ip:${clientIp(c)}`, LIMITS.signinIp);
		const ticket = challenges.consume(body.ticket);
		if (!ticket) throw new RequestError(401, "challenge_expired", "That sign-in took too long. Try again.");
		const [key] = await db.select().from(passkey).where(eq(passkey.credentialId, response.id));
		if (!key || (ticket.userId && key.userId !== ticket.userId)) {
			await limiter.record(`passkey:ip:${clientIp(c)}`);
			throw new RequestError(401, "passkey_unknown", "That passkey is not registered with this account.");
		}
		let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
		try {
			result = await verifyAuthenticationResponse({
				response,
				expectedChallenge: ticket.challenge,
				expectedOrigin: rp().origins,
				expectedRPID: rp().id,
				credential: { id: key.credentialId, publicKey: Buffer.from(key.publicKey, "base64url"), counter: key.counter, transports: (key.transports?.split(",") ?? []) as AuthenticatorTransportFuture[] },
			});
		} catch (err) {
			throw new RequestError(401, "passkey_invalid", err instanceof Error ? err.message : "The passkey could not be verified.");
		}
		if (!result.verified) throw new RequestError(401, "passkey_invalid", "The passkey could not be verified.");
		await db.update(passkey).set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(passkey.id, key.id));
		// The password step, when there was one, is now complete.
		if (body.challengeId) pendingSignIns.consume(body.challengeId);
		const [row] = await db.select().from(user).where(eq(user.id, key.userId));
		return c.json(await finish(c, row!), 200);
	});
}

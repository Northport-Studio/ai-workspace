import { createRoute, z } from "@hono/zod-openapi";
import { RequestError, sha256Hex } from "@yard/shared";
import { ChangePasswordBody, type EmailCategory, EmailPreferences, EmailUnsubscribed, EmailUnsubscribeQuery, Me, Ok, type Preferences, PreferencesResponse, SignInBody, SignUpBody, TwoFactorChallenge, UpdateEmailPreferencesBody, UpdatePreferencesBody, UpdateProfileBody, UserResponse, VerifyBody } from "@yard/shared/contract";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { accessChanged } from "../lib/access-changed.ts";
import { dummyVerify, hashPassword, verifyPassword } from "../auth/password.ts";
import { endAllSessions, endSession, startSession } from "../auth/session.ts";
import type { Db } from "../db/client.ts";
import { emailVerification, org, orgMember, user, notificationPref, userPreference } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { toUser } from "../lib/dto.ts";
import { verificationCodeEmail } from "../lib/emails.ts";
import { CATEGORY_IDS, EMAIL_CATEGORIES, eventsOfCategory, preferenceColumns, toEmailPreferences, verifyUnsubscribeToken } from "../lib/email-preferences.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";
import { factorCounts, startSecondStep } from "./two-factor.ts";
import { approvalForNewAccount } from "../lib/early-access.ts";

const CODE_TTL_MS = 15 * 60_000;
const MAX_CODE_ATTEMPTS = 5;

const tags = ["auth"];

const signUp = createRoute({ method: "post", path: "/auth/signup", tags, summary: "Create an account", request: { body: jsonBody(SignUpBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const signIn = createRoute({ method: "post", path: "/auth/signin", tags, summary: "Sign in with email and password (may ask for a second step)", request: { body: jsonBody(SignInBody) }, responses: { 200: jsonRes(z.union([UserResponse, TwoFactorChallenge])), ...errorResponses } });
const signOut = createRoute({ method: "post", path: "/auth/signout", tags, summary: "End the current session", responses: { 200: jsonRes(Ok) } });
const me = createRoute({ method: "get", path: "/auth/me", tags, summary: "The signed-in user and their organizations", responses: { 200: jsonRes(Me), ...errorResponses } });
const updateMe = createRoute({ method: "patch", path: "/auth/me", tags, summary: "Update the profile", request: { body: jsonBody(UpdateProfileBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const finishOnboarding = createRoute({ method: "post", path: "/auth/me/onboarding", tags, summary: "Mark the steps a new account is shown once as finished or skipped", responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const getPreferences = createRoute({ method: "get", path: "/auth/me/preferences", tags, summary: "Settings kept on the signed-in account (layout, files, canvas, default context)", responses: { 200: jsonRes(PreferencesResponse), ...errorResponses } });
const updatePreferences = createRoute({ method: "patch", path: "/auth/me/preferences", tags, summary: "Change settings kept on the account (each section given is merged field by field)", request: { body: jsonBody(UpdatePreferencesBody) }, responses: { 200: jsonRes(PreferencesResponse), ...errorResponses } });
const verify = createRoute({ method: "post", path: "/auth/verify", tags, summary: "Verify the email with the 6-digit code", request: { body: jsonBody(VerifyBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });
const resend = createRoute({ method: "post", path: "/auth/verify/resend", tags, summary: "Send a new verification code", responses: { 200: jsonRes(Ok), ...errorResponses } });
const getEmailPreferences = createRoute({ method: "get", path: "/auth/email-preferences", tags, summary: "Which optional emails the signed-in person gets", responses: { 200: jsonRes(EmailPreferences), ...errorResponses } });
const putEmailPreferences = createRoute({ method: "put", path: "/auth/email-preferences", tags, summary: "Turn optional emails on or off", request: { body: jsonBody(UpdateEmailPreferencesBody) }, responses: { 200: jsonRes(EmailPreferences), ...errorResponses } });
const unsubscribe = createRoute({
	method: "post",
	path: "/email/unsubscribe",
	tags,
	summary: "Turn one category of optional email off from the link in the email (no sign-in; RFC 8058 one-click)",
	request: { query: EmailUnsubscribeQuery },
	responses: { 200: jsonRes(EmailUnsubscribed), ...errorResponses },
});
const changePassword = createRoute({ method: "put", path: "/auth/password", tags, summary: "Change the password", request: { body: jsonBody(ChangePasswordBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Issues a fresh 6-digit code and "sends" it. Earlier unused codes stop working. */
export async function issueVerificationCode(deps: AppDeps, target: { id: string; email: string }): Promise<void> {
	const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
	await deps.db.delete(emailVerification).where(and(eq(emailVerification.userId, target.id), isNull(emailVerification.consumedAt)));
	await deps.db.insert(emailVerification).values({ userId: target.id, codeHash: await sha256Hex(`${target.id}:${code}`), expiresAt: new Date(Date.now() + CODE_TTL_MS) });
	await deps.mailer.send({ to: target.email, kind: "verify", ...verificationCodeEmail(deps, code) });
}

export async function listUserOrgs(db: Db, userId: string) {
	return db
		.select({ id: org.id, slug: org.slug, name: org.name, role: orgMember.role })
		.from(orgMember)
		.innerJoin(org, eq(org.id, orgMember.orgId))
		.where(eq(orgMember.userId, userId))
		.orderBy(org.createdAt);
}

export function registerAuthRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter } = deps;

	v1.openapi(signUp, async (c) => {
		const body = c.req.valid("json");
		await limiter.hit(`signup:ip:${clientIp(c)}`, LIMITS.signupIp);
		const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, body.email));
		if (existing) throw new RequestError(409, "email_taken", "An account with this email already exists.");
		const [created] = await db
			.insert(user)
			.values({ email: body.email, name: body.name, passwordHash: await hashPassword(body.password), approvedAt: await approvalForNewAccount(deps), onboardedAt: null, emailVerifiedAt: env.EMAIL_VERIFICATION ? null : new Date() })
			.returning();
		if (env.EMAIL_VERIFICATION) await issueVerificationCode(deps, created!);
		await startSession(c, db, env, created!.id);
		return c.json({ user: toUser(created!) }, 200);
	});

	v1.openapi(signIn, async (c) => {
		const body = c.req.valid("json");
		const emailKey = `signin:email:${body.email}`;
		const ipKey = `signin:ip:${clientIp(c)}`;
		await limiter.check(emailKey, LIMITS.signin);
		await limiter.check(ipKey, LIMITS.signinIp);
		const [row] = await db.select().from(user).where(eq(user.email, body.email));
		// Same work and same answer whether the email is unknown or the password is wrong.
		const ok = row ? await verifyPassword(body.password, row.passwordHash) : (await dummyVerify(body.password), false);
		if (!row || !ok) {
			await limiter.record(emailKey);
			await limiter.record(ipKey);
			throw new RequestError(401, "invalid_credentials", "Email or password is incorrect.");
		}
		await limiter.clear(emailKey);
		if (row.disabledAt) throw new RequestError(403, "account_disabled", "This account was disabled by an administrator of this instance.");
		// With an authenticator app, a passkey or email codes on the account, the password is only the first step.
		const twoFactor = await startSecondStep(deps, row);
		if (twoFactor) return c.json({ twoFactor }, 200);
		await startSession(c, db, env, row.id);
		return c.json({ user: toUser(row) }, 200);
	});

	v1.openapi(signOut, async (c) => {
		const ended = await endSession(c, db, env);
		// Sockets opened with that session close too.
		if (ended) accessChanged(deps.broker, { userId: ended, sessions: true });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(me, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		return c.json({ user: toUser(auth.user, await factorCounts(deps, auth.user.id)), orgs: await listUserOrgs(db, auth.user.id) }, 200);
	});

	v1.openapi(updateMe, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const [row] = await db.update(user).set({ name: c.req.valid("json").name }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!) }, 200);
	});

	// Finished and skipped are the same to the account: the steps are not shown again, in any browser.
	v1.openapi(finishOnboarding, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		if (auth.user.onboardedAt) return c.json({ user: toUser(auth.user, await factorCounts(deps, auth.user.id)) }, 200);
		const [row] = await db.update(user).set({ onboardedAt: new Date() }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!, await factorCounts(deps, auth.user.id)) }, 200);
	});

	v1.openapi(getPreferences, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		return c.json({ preferences: await readPreferences(db, auth.user.id) }, 200);
	});

	v1.openapi(updatePreferences, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const change = c.req.valid("json");
		const preferences = mergePreferences(await readPreferences(db, auth.user.id), change);
		await db
			.insert(userPreference)
			.values({ userId: auth.user.id, prefs: preferences })
			.onConflictDoUpdate({ target: userPreference.userId, set: { prefs: preferences } });
		return c.json({ preferences }, 200);
	});

	/** A category switched the old way: its events' own email rows go, so the switch is what they read again. */
	async function clearEventEmail(userId: string, categories: EmailCategory[]): Promise<void> {
		const events = categories.flatMap(eventsOfCategory);
		if (events.length) await db.delete(notificationPref).where(and(eq(notificationPref.userId, userId), eq(notificationPref.channel, "email"), inArray(notificationPref.event, events)));
	}

	v1.openapi(getEmailPreferences, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		return c.json(toEmailPreferences(auth.user), 200);
	});

	v1.openapi(putEmailPreferences, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const body = c.req.valid("json");
		const set = preferenceColumns(body);
		const [row] = Object.keys(set).length ? await db.update(user).set(set).where(eq(user.id, auth.user.id)).returning() : [auth.user];
		await clearEventEmail(auth.user.id, CATEGORY_IDS.filter((k) => body[k] !== undefined));
		return c.json(toEmailPreferences(row!), 200);
	});

	// The link is the credential: an HMAC over the person and the category, so it turns off that one category and nothing else.
	v1.openapi(unsubscribe, async (c) => {
		const { u, c: category, t } = c.req.valid("query");
		if (!verifyUnsubscribeToken(deps, u, category, t)) throw new RequestError(400, "invalid_link", "This unsubscribe link is not valid.");
		const [row] = await db.update(user).set({ [EMAIL_CATEGORIES[category].column]: false }).where(eq(user.id, u)).returning({ id: user.id });
		if (!row) throw new RequestError(400, "invalid_link", "This unsubscribe link is not valid.");
		await clearEventEmail(u, [category]);
		return c.json({ category }, 200);
	});

	v1.openapi(verify, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		if (auth.user.emailVerifiedAt) return c.json({ user: toUser(auth.user) }, 200);
		await limiter.hit(`verify:${auth.user.id}`, LIMITS.verify);
		const [pending] = await db
			.select()
			.from(emailVerification)
			.where(and(eq(emailVerification.userId, auth.user.id), isNull(emailVerification.consumedAt), gt(emailVerification.expiresAt, new Date())))
			.orderBy(desc(emailVerification.createdAt))
			.limit(1);
		if (!pending || pending.attempts >= MAX_CODE_ATTEMPTS) throw new RequestError(400, "code_expired", "That code has expired. Request a new one.");
		if (pending.codeHash !== (await sha256Hex(`${auth.user.id}:${c.req.valid("json").code}`))) {
			await db.update(emailVerification).set({ attempts: pending.attempts + 1 }).where(eq(emailVerification.id, pending.id));
			throw new RequestError(400, "code_invalid", "That code is not correct.");
		}
		await db.update(emailVerification).set({ consumedAt: new Date() }).where(eq(emailVerification.id, pending.id));
		const [row] = await db.update(user).set({ emailVerifiedAt: new Date() }).where(eq(user.id, auth.user.id)).returning();
		return c.json({ user: toUser(row!) }, 200);
	});

	v1.openapi(resend, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		if (auth.user.emailVerifiedAt) return c.json({ ok: true as const }, 200);
		await limiter.hit(`resend:${auth.user.id}`, LIMITS.resend);
		await issueVerificationCode(deps, auth.user);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(changePassword, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const body = c.req.valid("json");
		await limiter.check(`signin:email:${auth.user.email}`, LIMITS.signin);
		if (!(await verifyPassword(body.current, auth.user.passwordHash))) {
			await limiter.record(`signin:email:${auth.user.email}`);
			throw new RequestError(401, "invalid_credentials", "Current password is incorrect.");
		}
		await db.update(user).set({ passwordHash: await hashPassword(body.next) }).where(eq(user.id, auth.user.id));
		// Every other device is signed out; this one gets a fresh session.
		await endAllSessions(db, auth.user.id);
		accessChanged(deps.broker, { userId: auth.user.id, sessions: true });
		await startSession(c, db, env, auth.user.id);
		return c.json({ ok: true as const }, 200);
	});
}

export async function readPreferences(db: Db, userId: string): Promise<Preferences> {
	const [row] = await db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, userId));
	return row?.prefs ?? {};
}

/** Each section of `change` merged into the stored one; a section left out stays as it is. */
export function mergePreferences(stored: Preferences, change: Preferences): Preferences {
	const next: Preferences = { ...stored };
	for (const key of ["layout", "files", "canvas", "context", "composer", "previews", "sidebar", "modSuggest", "appearance"] as const) {
		if (change[key]) next[key] = { ...stored[key], ...change[key] } as never;
	}
	// Pins are kept per workspace: a workspace's list given replaces the stored one.
	if (change.pins) next.pins = { ...stored.pins, ...change.pins };
	// A list, not a section: what is sent is the whole list.
	if (change.recent) next.recent = change.recent;
	// The shell's frame: its records (per app, per org, per project) are merged key by key.
	if (change.shell) {
		const was = stored.shell ?? {};
		const now = change.shell;
		next.shell = { ...was, ...now };
		for (const key of ["rightPanel", "lastScope", "runLocation"] as const) {
			if (now[key]) next.shell[key] = { ...was[key], ...now[key] } as never;
		}
		if (now.rail) next.shell.rail = { ...was.rail, ...now.rail };
	}
	return next;
}

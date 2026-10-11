import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AuthProviders, GithubSigninBody, GithubSignupBody, GithubSignupPending, InstallUrl, UserResponse } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { hashPassword } from "../auth/password.ts";
import { startSession } from "../auth/session.ts";
import { user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { toUser } from "../lib/dto.ts";
import { oauthStates, safeNext } from "../lib/github/oauth-state.ts";
import type { GithubProfile, StoredTokens } from "../lib/github/user-auth.ts";
import { OneTimeStates } from "../lib/one-time.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { clientIp } from "../middleware/auth.ts";
import { issueVerificationCode } from "./auth.ts";
import { startSecondStep } from "./two-factor.ts";
import { approvalForNewAccount, signupRequiresApproval } from "../lib/early-access.ts";

const tags = ["auth"];

const providers = createRoute({ method: "get", path: "/auth/providers", tags, summary: "Ways to sign in besides a password, and whether sign-up asks for early access", responses: { 200: jsonRes(AuthProviders) } });
const signinUrl = createRoute({ method: "post", path: "/auth/github/url", tags, summary: "Where to send the browser to sign in with GitHub", request: { body: jsonBody(GithubSigninBody) }, responses: { 200: jsonRes(InstallUrl), ...errorResponses } });
const pendingSignup = createRoute({ method: "get", path: "/auth/github/signup", tags, summary: "What GitHub said about someone signing up through it", request: { query: z.object({ ticket: z.string() }) }, responses: { 200: jsonRes(GithubSignupPending), ...errorResponses } });
const completeSignup = createRoute({ method: "post", path: "/auth/github/signup", tags, summary: "Create an account from a GitHub sign-in", request: { body: jsonBody(GithubSignupBody) }, responses: { 200: jsonRes(UserResponse), ...errorResponses } });

/**
 * A GitHub account that signed in but has no Yard account yet. The person still chooses a password and confirms
 * their email, so the account keeps working after GitHub is disconnected. In memory, like the OAuth state.
 */
export const pendingGithubSignups = new OneTimeStates<{ tokens: StoredTokens; profile: GithubProfile; next: string }>(15 * 60_000);

const expired = () => new RequestError(404, "signup_expired", "This GitHub sign-up expired. Start again from the sign-in page.");

/**
 * The sign-in half of the OAuth callback. Returns where to send the browser: into the app with a session, to the
 * second step when the account has one, or to the sign-up form when this GitHub account is new here.
 */
export async function finishGithubSignin(c: Context<AppEnv>, deps: AppDeps, code: string, next: string): Promise<string> {
	const { db, env, githubUsers } = deps;
	const web = env.PUBLIC_WEB_URL.replace(/\/$/, "");
	try {
		const tokens = await githubUsers.tokensFromCode(code);
		const profile = await githubUsers.profile(tokens.accessToken);
		const userId = await githubUsers.userIdForGithub(profile.githubId);
		if (!userId) return `${web}/signup/github?ticket=${encodeURIComponent(pendingGithubSignups.issue({ tokens, profile, next }))}&next=${encodeURIComponent(next)}`;
		const [row] = await db.select().from(user).where(eq(user.id, userId));
		if (!row) return `${web}/signin?github=failed`;
		// The fresh tokens replace the stored ones; GitHub stands in for the password, not for the second step.
		await githubUsers.link(userId, tokens, profile);
		const twoFactor = await startSecondStep(deps, row);
		if (twoFactor) return `${web}/signin?challenge=${encodeURIComponent(twoFactor.challengeId)}&methods=${twoFactor.methods.join(",")}&preferred=${twoFactor.preferred}&next=${encodeURIComponent(next)}`;
		await startSession(c, db, env, userId);
		return `${web}${next}`;
	} catch {
		return `${web}/signin?github=failed`;
	}
}

export function registerGithubSigninRoutes(v1: App, deps: AppDeps): void {
	const { db, env, github, githubUsers, limiter } = deps;
	const api = env.PUBLIC_API_URL.replace(/\/$/, "");
	const ghWeb = env.GITHUB_WEB_URL.replace(/\/$/, "");
	const enabled = () => github.configured && !!env.GITHUB_APP_CLIENT_ID;

	v1.openapi(providers, async (c) => c.json({ github: enabled(), earlyAccess: await signupRequiresApproval(deps) }, 200));

	v1.openapi(signinUrl, async (c) => {
		await limiter.hit(`signin:ip:${clientIp(c)}`, LIMITS.signinIp);
		if (!enabled()) throw new RequestError(409, "github_not_configured", "This Yard instance has no GitHub App configured.");
		const state = oauthStates.issue({ mode: "signin", next: safeNext(c.req.valid("json").next, "/app") });
		const url = new URL(`${ghWeb}/login/oauth/authorize`);
		url.searchParams.set("client_id", env.GITHUB_APP_CLIENT_ID!);
		url.searchParams.set("redirect_uri", `${api}/v1/github/oauth/callback`);
		url.searchParams.set("state", state);
		return c.json({ url: url.toString() }, 200);
	});

	v1.openapi(pendingSignup, async (c) => {
		const pending = pendingGithubSignups.peek(c.req.valid("query").ticket);
		if (!pending) throw expired();
		return c.json({ login: pending.profile.login, name: pending.profile.name, email: pending.profile.email }, 200);
	});

	v1.openapi(completeSignup, async (c) => {
		const body = c.req.valid("json");
		await limiter.hit(`signup:ip:${clientIp(c)}`, LIMITS.signupIp);
		const pending = pendingGithubSignups.peek(body.ticket);
		if (!pending) throw expired();
		const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, body.email));
		// Never joined to an existing account by email: that person signs in with their password and connects GitHub.
		if (existing) throw new RequestError(409, "email_taken", "An account with this email already exists. Sign in with your password, then connect GitHub under Account → GitHub.");
		if (await githubUsers.userIdForGithub(pending.profile.githubId)) throw new RequestError(409, "github_account_taken", "That GitHub account is already linked to another Yard account.");
		const [created] = await db
			.insert(user)
			.values({ email: body.email, name: body.name, passwordHash: await hashPassword(body.password), approvedAt: await approvalForNewAccount(deps), onboardedAt: null })
			.returning();
		try {
			await githubUsers.link(created!.id, pending.tokens, pending.profile);
		} catch (err) {
			// Someone finished the same sign-up first; leave nothing half made behind.
			await db.delete(user).where(eq(user.id, created!.id));
			throw err instanceof RequestError ? err : new RequestError(409, "github_account_taken", "That GitHub account is already linked to another Yard account.");
		}
		pendingGithubSignups.consume(body.ticket);
		// The email came from GitHub or was typed here; either way it is confirmed with a code, as for any sign-up.
		await issueVerificationCode(deps, created!);
		await startSession(c, db, env, created!.id);
		return c.json({ user: toUser(created!) }, 200);
	});
}

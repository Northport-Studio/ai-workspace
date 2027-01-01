import { createRoute, z } from "@hono/zod-openapi";
import { RequestError, APP_HOME_HREF, orgSettingsHref } from "@yard/shared";
import { GithubConnection, GithubConnectionRepos, GithubConnections, GithubDisconnectPreview, GithubDisconnectResult, GithubIdentity, InstallUrl, Ok, OrgGithub, SetPatBody, UpdateGithubConnectionBody } from "@yard/shared/contract";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { App } from "../app.ts";
import { cookieOptions } from "../auth/session.ts";
import { githubInstallation, org, orgMember, projectRepo, repo, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { oauthStates, safeNext } from "../lib/github/oauth-state.ts";
import { githubRest } from "../lib/github/rest.ts";
import { OneTimeStates } from "../lib/one-time.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireAuth } from "../middleware/auth.ts";
import { finishGithubSignin } from "./github-signin.ts";

const tags = ["github"];

/**
 * Ties the OAuth connect flow to the browser that started it: `connect-url` sets this cookie to a hash of the state,
 * and the callback refuses a state that arrives without it (someone else's link, opened in a victim's browser).
 */
const CONNECT_COOKIE = "yard_gh_connect";
const CONNECT_PATH = "/v1/github/oauth/callback";
const stateHash = (state: string) => createHash("sha256").update(state).digest("base64url");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const OrgParam = z.object({ org: z.string() });

const status = createRoute({ method: "get", path: "/orgs/{org}/github", tags, summary: "GitHub App installations and the caller's GitHub connection", request: { params: OrgParam }, responses: { 200: jsonRes(OrgGithub), ...errorResponses } });
const installUrl = createRoute({ method: "post", path: "/orgs/{org}/github/install-url", tags, summary: "Where to send the browser to install the GitHub App", request: { params: OrgParam, query: z.object({ next: z.string().max(300).optional() }) }, responses: { 200: jsonRes(InstallUrl), ...errorResponses } });
const removeInstallation = createRoute({ method: "delete", path: "/orgs/{org}/github/installations/{id}", tags, summary: "Forget an installation", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const me = createRoute({ method: "get", path: "/github/me", tags, summary: "The caller's GitHub connection", responses: { 200: jsonRes(GithubIdentity), ...errorResponses } });
const disconnectPreview = createRoute({ method: "get", path: "/github/me/disconnect-preview", tags, summary: "Repositories that disconnecting GitHub removes", responses: { 200: jsonRes(GithubDisconnectPreview), ...errorResponses } });
const disconnect = createRoute({ method: "delete", path: "/github/me", tags, summary: "Disconnect GitHub, and remove the repositories only its token could read", responses: { 200: jsonRes(GithubDisconnectResult), ...errorResponses } });
const setPat = createRoute({ method: "put", path: "/github/pat", tags, summary: "Connect with a personal access token", request: { body: jsonBody(SetPatBody) }, responses: { 200: jsonRes(GithubIdentity), ...errorResponses } });
const connectUrl = createRoute({ method: "post", path: "/github/connect-url", tags, summary: "Where to send the browser to connect a GitHub account (another one adds a connection)", request: { body: jsonBody(z.object({ next: z.string().max(300).optional(), makeDefault: z.boolean().optional() })) }, responses: { 200: jsonRes(InstallUrl), ...errorResponses } });
const ConnParam = z.object({ id: z.string() });
const connections = createRoute({ method: "get", path: "/github/connections", tags, summary: "The caller's GitHub connections, the default first", responses: { 200: jsonRes(GithubConnections), ...errorResponses } });
const setDefaultConnection = createRoute({ method: "put", path: "/github/connections/{id}/default", tags, summary: "Make a GitHub connection the default for new repositories and pushes", request: { params: ConnParam }, responses: { 200: jsonRes(GithubConnection), ...errorResponses } });
const updateConnection = createRoute({ method: "patch", path: "/github/connections/{id}", tags, summary: "Name one of the caller's GitHub connections", request: { params: ConnParam, body: jsonBody(UpdateGithubConnectionBody) }, responses: { 200: jsonRes(GithubConnection), ...errorResponses } });
const connectionRepos = createRoute({ method: "get", path: "/github/connections/{id}/repos", tags, summary: "Repositories added with a connection or pushed as it: what unlinking it stops", request: { params: ConnParam }, responses: { 200: jsonRes(GithubConnectionRepos), ...errorResponses } });
const unlinkConnection = createRoute({ method: "delete", path: "/github/connections/{id}", tags, summary: "Unlink one GitHub connection; agents stop pushing as it. The last one also removes the repositories only it could read", request: { params: ConnParam }, responses: { 200: jsonRes(GithubDisconnectResult), ...errorResponses } });


export function registerGithubRoutes(v1: App, deps: AppDeps): void {
	const { db, env, github, githubUsers, repos } = deps;
	const installStates = new OneTimeStates<{ orgId: string; orgSlug: string; userId: string; next: string | null }>();
	const web = env.PUBLIC_WEB_URL.replace(/\/$/, "");
	const api = env.PUBLIC_API_URL.replace(/\/$/, "");
	const ghWeb = env.GITHUB_WEB_URL.replace(/\/$/, "");

	v1.openapi(status, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db.select().from(githubInstallation).where(eq(githubInstallation.orgId, scope.org.id)).orderBy(githubInstallation.createdAt);
		return c.json(
			{
				configured: github.configured,
				appSlug: github.slug,
				installations: rows.map((r) => ({ id: r.id, installationId: r.installationId, accountLogin: r.accountLogin, accountType: r.accountType, suspended: !!r.suspendedAt })),
				me: await githubUsers.identity(scope.auth.user.id),
			},
			200,
		);
	});

	v1.openapi(installUrl, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		if (!github.configured) throw new RequestError(409, "github_not_configured", "This Yard instance has no GitHub App configured. See docs/github-app.md.");
		// `next` lets the setup wizard get the browser back; anything that is not a path in the app is ignored.
		const next = c.req.valid("query").next;
		const state = installStates.issue({ orgId: scope.org.id, orgSlug: scope.org.slug, userId: scope.auth.user.id, next: next ? safeNext(next, "") || null : null });
		return c.json({ url: `${ghWeb}/apps/${github.slug}/installations/new?state=${encodeURIComponent(state)}` }, 200);
	});

	/** Installation ids this GitHub user can see, as GitHub lists them for a user-to-server token. */
	const visibleInstallations = async (userToken: string): Promise<Set<number>> => {
		const ids = new Set<number>();
		for (let page = 1; page <= 10; page++) {
			const res = await githubRest<{ total_count: number; installations: { id: number }[] }>(env, "/user/installations", { token: userToken, query: { per_page: 100, page } });
			for (const i of res.installations) ids.add(i.id);
			if (res.installations.length < 100) break;
		}
		return ids;
	};

	// GitHub sends the browser back after the App is installed. The `state` issued above is what proves which
	// org and admin started it; the installation id itself is then confirmed with GitHub rather than trusted.
	const completeInstall = async (c: Context) => {
		const state = installStates.consume(c.req.query("state"));
		if (!state) return c.redirect(`${web}${APP_HOME_HREF}?github=failed`);
		const [stillAdmin] = await db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, state.orgId), eq(orgMember.userId, state.userId)));
		if (!stillAdmin || stillAdmin.role === "member") return c.redirect(`${web}${APP_HOME_HREF}?github=failed`);
		const back = state.next ?? orgSettingsHref(state.orgSlug, "repositories");
		const done = (outcome: string) => c.redirect(`${web}${back}${back.includes("?") ? "&" : "?"}github=${outcome}`);
		// Someone who is not an owner of the GitHub org can only ask for the App; there is no installation until an owner approves.
		if (c.req.query("setup_action") === "request") return done("requested");
		const installationId = Number(c.req.query("installation_id"));
		if (!c.req.query("installation_id") || !Number.isInteger(installationId)) return done("failed");
		try {
			// "Request user authorization during installation" also hands back an OAuth code for the installing person.
			const code = c.req.query("code");
			if (code) await githubUsers.connectWithCode(state.userId, code).catch(() => {});
			// The id in the URL is the browser's word only: it is linked when this person's GitHub account can see that
			// installation (GET /user/installations), so an admin cannot link an installation of someone else's account.
			const userToken = await githubUsers.token(state.userId).catch(() => null);
			if (!userToken || !(await visibleInstallations(userToken)).has(installationId)) return done("not_yours");
			const installation = await github.installation(installationId);
			const values = { orgId: state.orgId, installationId, accountLogin: installation.account.login, accountType: installation.account.type, suspendedAt: installation.suspended_at ? new Date(installation.suspended_at) : null };
			const [existing] = await db.select().from(githubInstallation).where(eq(githubInstallation.installationId, installationId));
			// An installation belongs to the org that linked it first; another org cannot take it over.
			if (existing && existing.orgId !== state.orgId) return done("taken");
			if (existing) await db.update(githubInstallation).set(values).where(eq(githubInstallation.id, existing.id));
			else await db.insert(githubInstallation).values(values);
		} catch {
			return done("failed");
		}
		return done("installed");
	};

	v1.get("/github/app/installed", completeInstall);

	v1.openapi(removeInstallation, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db.delete(githubInstallation).where(and(eq(githubInstallation.id, id), eq(githubInstallation.orgId, scope.org.id))).returning();
		if (!row) throw new RequestError(404, "installation_not_found");
		github.forgetInstallation(row.installationId);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(connectUrl, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		if (!github.configured) throw new RequestError(409, "github_not_configured", "This Yard instance has no GitHub App configured. Use a personal access token instead.");
		const body = c.req.valid("json");
		const state = oauthStates.issue({ mode: "connect", userId: auth.user.id, next: safeNext(body.next, "/account"), makeDefault: body.makeDefault });
		setCookie(c, CONNECT_COOKIE, stateHash(state), { ...cookieOptions(env), path: CONNECT_PATH, maxAge: 10 * 60 });
		const url = new URL(`${ghWeb}/login/oauth/authorize`);
		url.searchParams.set("client_id", env.GITHUB_APP_CLIENT_ID!);
		url.searchParams.set("redirect_uri", `${api}/v1/github/oauth/callback`);
		url.searchParams.set("state", state);
		return c.json({ url: url.toString() }, 200);
	});

	v1.get("/github/oauth/callback", async (c) => {
		// With "Request user authorization during installation" on, GitHub ignores the Setup URL and finishes
		// installs here instead, carrying the install `state`.
		if (installStates.peek(c.req.query("state"))) return completeInstall(c);
		const state = oauthStates.consume(c.req.query("state"));
		const code = c.req.query("code");
		if (state?.mode === "signin") return c.redirect(code ? await finishGithubSignin(c, deps, code, state.next) : `${web}/signin?github=failed`);
		// Connecting needs the cookie set where the flow started: a link someone else started fails here.
		const bound = getCookie(c, CONNECT_COOKIE);
		deleteCookie(c, CONNECT_COOKIE, { ...cookieOptions(env), path: CONNECT_PATH });
		if (!state || !code || !bound || !sameHash(bound, stateHash(c.req.query("state")!))) return c.redirect(`${web}/account?github=failed`);
		const join = state.next.includes("?") ? "&" : "?";
		try {
			await githubUsers.connectWithCode(state.userId, code, { makeDefault: state.makeDefault });
		} catch (err) {
			const outcome = err instanceof RequestError && err.code === "github_account_taken" ? "account_taken" : "failed";
			return c.redirect(`${web}${state.next}${join}github=${outcome}`);
		}
		return c.redirect(`${web}${state.next}${join}github=connected`);
	});

	v1.openapi(me, async (c) => c.json(await githubUsers.identity(requireAuth(c, { allowUnverified: true }).user.id), 200));

	v1.openapi(disconnectPreview, async (c) => {
		const items = await repos.orphanedBy(requireAuth(c, { allowUnverified: true }).user.id);
		return c.json({ repos: items.map((i) => ({ id: i.row.id, fullName: i.row.fullName, orgSlug: i.org.slug, orgName: i.org.name, workspaces: i.workspaces.map((w) => ({ slug: w.slug, name: w.name })), blockedBy: i.blockedBy })) }, 200);
	});

	v1.openapi(disconnect, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		// The token goes first: cleaning up must never be what keeps it stored.
		await githubUsers.disconnect(userId);
		const { removed, kept } = await repos.removeOrphaned(userId);
		return c.json({ ok: true as const, removed, kept }, 200);
	});

	v1.openapi(setPat, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		await deps.limiter.hit(`github-pat:${auth.user.id}`, { max: 10, windowMs: 10 * 60_000 });
		try {
			const body = c.req.valid("json");
			await githubUsers.connectWithPat(auth.user.id, body.token, { makeDefault: body.makeDefault });
		} catch (err) {
			if (err instanceof RequestError && err.code === "github_account_taken") throw err;
			throw new RequestError(400, "github_token_invalid", "GitHub did not accept that token.");
		}
		return c.json(await githubUsers.identity(auth.user.id), 200);
	});

	/** Repositories a connection added, or that a project pushes as it, in orgs the person still belongs to. */
	const reposOf = async (userId: string, connectionIds: string[]) => {
		if (!connectionIds.length) return [];
		const rows = await db
			.selectDistinct({ id: repo.id, fullName: repo.fullName, orgSlug: org.slug, orgId: repo.orgId })
			.from(repo)
			.innerJoin(org, eq(org.id, repo.orgId))
			.innerJoin(orgMember, and(eq(orgMember.orgId, repo.orgId), eq(orgMember.userId, userId)))
			.leftJoin(projectRepo, eq(projectRepo.repoId, repo.id))
			.where(or(inArray(repo.addedViaConnectionId, connectionIds), inArray(projectRepo.connectionId, connectionIds)))
			.orderBy(repo.fullName);
		if (!rows.length) return [];
		const mounts = await db
			.select({ repoId: projectRepo.repoId, slug: workspace.slug, name: workspace.name })
			.from(projectRepo)
			.innerJoin(workspace, eq(workspace.id, projectRepo.workspaceId))
			.where(and(inArray(projectRepo.repoId, rows.map((r) => r.id)), inArray(projectRepo.connectionId, connectionIds)));
		return rows.map((r) => ({ id: r.id, fullName: r.fullName, orgSlug: r.orgSlug, projects: mounts.filter((m) => m.repoId === r.id).map(({ slug, name }) => ({ slug, name })) }));
	};

	v1.openapi(connections, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		const rows = await githubUsers.connections(userId);
		const out = [];
		for (const row of rows) out.push({ ...(await githubUsers.describe(row)), repoCount: (await reposOf(userId, [row.id])).length });
		// Which accounts and repositories the Yard App may reach is changed on GitHub; a token is managed there too.
		const manageUrl = github.configured && github.slug ? `${ghWeb}/apps/${github.slug}/installations/new` : null;
		return c.json({ connections: out, manageUrl }, 200);
	});

	v1.openapi(setDefaultConnection, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		return c.json(await githubUsers.describe(await githubUsers.setDefault(userId, c.req.valid("param").id)), 200);
	});

	v1.openapi(updateConnection, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		return c.json(await githubUsers.describe(await githubUsers.setLabel(userId, c.req.valid("param").id, c.req.valid("json").label)), 200);
	});

	v1.openapi(connectionRepos, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		const row = await githubUsers.connection(userId, c.req.valid("param").id);
		return c.json({ repos: (await reposOf(userId, [row.id])).map(({ id, fullName, orgSlug, projects }) => ({ id, fullName, orgSlug, projects })) }, 200);
	});

	v1.openapi(unlinkConnection, async (c) => {
		const userId = requireAuth(c, { allowUnverified: true }).user.id;
		// The token goes first: cleaning up must never be what keeps it stored.
		await githubUsers.disconnect(userId, c.req.valid("param").id);
		if ((await githubUsers.connections(userId)).length) return c.json({ ok: true as const, removed: 0, kept: [] }, 200);
		const { removed, kept } = await repos.removeOrphaned(userId);
		return c.json({ ok: true as const, removed, kept }, 200);
	});

	// Webhooks are authenticated by their signature over the raw body, not by a session.
	v1.post("/github/webhook", async (c) => {
		const raw = await c.req.text();
		if (!github.verifyWebhook(raw, c.req.header("x-hub-signature-256"))) return c.json({ error: "bad signature", code: "bad_signature" }, 401);
		const event = c.req.header("x-github-event");
		let payload: { action?: string; installation?: { id: number } };
		try {
			payload = JSON.parse(raw);
		} catch {
			return c.json({ error: "invalid payload", code: "invalid_request" }, 400);
		}
		const installationId = payload.installation?.id;
		if (event === "installation" && installationId) {
			if (payload.action === "deleted") {
				await db.delete(githubInstallation).where(eq(githubInstallation.installationId, installationId));
				github.forgetInstallation(installationId);
			} else if (payload.action === "suspend" || payload.action === "unsuspend") {
				await db.update(githubInstallation).set({ suspendedAt: payload.action === "suspend" ? new Date() : null }).where(eq(githubInstallation.installationId, installationId));
			}
		}
		for (const hook of deps.githubWebhook) await hook(event ?? "", payload);
		return c.json({ ok: true });
	});

}

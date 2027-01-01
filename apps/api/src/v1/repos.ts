import { createRoute, z } from "@hono/zod-openapi";
import { type GithubRef, githubUrlOf, parseGithubUrl, RequestError } from "@yard/shared";
import { ConnectRepoBody, ContributeRepoBody, CreateRepoBody, GithubPeek, GithubRepo, MountRepoBody, Ok, PublicRepoBody, ReleaseRepoResult, Repo, RepoAccessRequest, RepoAccessRequests, ResolveRepoAccessBody, SetProjectRepoBody, WorkspaceRepo, RepoBranches, RepoIssues, RepoPulls, SetRepoBranchBody, SetRepoPullsToBody, SetRepoReadOnlyBody } from "@yard/shared/contract";

import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { App } from "../app.ts";
import { githubInstallation, repo, repoAccessRequest, user, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { listOpenIssues } from "../lib/github/issues.ts";
import { listOpenPulls } from "../lib/github/pulls.ts";
import { peekGithub } from "../lib/github/peek.ts";
import { GithubError, githubRest } from "../lib/github/rest.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { type GithubRepoInfo, repoState, toRepo } from "../lib/repos.ts";
import { githubOwnerLogo } from "../lib/workspace-logo.ts";
import { requireOrgAdmin, requireOrgEditor, requireOrgMember } from "../lib/scope.ts";

import { requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["repositories"];
const OrgParam = z.object({ org: z.string() });
const WsParam = z.object({ ws: z.string() });
/** A copy fetched this recently (another tab, a push) is not fetched again. */
const FRESH_MS = 30_000;

const available = createRoute({ method: "get", path: "/orgs/{org}/github/repos", tags, summary: "GitHub repositories the caller can connect", request: { params: OrgParam, query: z.object({ q: z.string().max(100).optional() }) }, responses: { 200: jsonRes(z.object({ repos: z.array(GithubRepo) })), ...errorResponses } });
const list = createRoute({ method: "get", path: "/orgs/{org}/repos", tags, summary: "Repositories connected to the organization", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ repos: z.array(Repo) })), ...errorResponses } });
const connect = createRoute({ method: "post", path: "/orgs/{org}/repos", tags, summary: "Connect a GitHub repository", request: { params: OrgParam, body: jsonBody(ConnectRepoBody) }, responses: { 200: jsonRes(Repo), ...errorResponses } });
const createNew = createRoute({ method: "post", path: "/orgs/{org}/repos/new", tags, summary: "Create a repository on GitHub and connect it", request: { params: OrgParam, body: jsonBody(CreateRepoBody) }, responses: { 200: jsonRes(Repo), ...errorResponses } });
const setPullsTo = createRoute({ method: "put", path: "/orgs/{org}/repos/{id}/pulls-to", tags, summary: "Open a fork's pull requests on the repository it was forked from (a contribution), or on the fork itself", request: { params: OrgParam.extend({ id: z.string() }), body: jsonBody(SetRepoPullsToBody) }, responses: { 200: jsonRes(Repo), ...errorResponses } });
const disconnect = createRoute({ method: "delete", path: "/orgs/{org}/repos/{id}", tags, summary: "Disconnect a repository", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const mounted = createRoute({ method: "get", path: "/workspaces/{ws}/repos", tags, summary: "Repositories mounted in a workspace", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ repos: z.array(WorkspaceRepo) })), ...errorResponses } });
const mount = createRoute({ method: "post", path: "/workspaces/{ws}/repos", tags, summary: "Mount a repository in a workspace", request: { params: WsParam, body: jsonBody(MountRepoBody) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const fetchRepo = createRoute({ method: "post", path: "/workspaces/{ws}/repos/{id}/fetch", tags, summary: "Fetch the latest commits", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const retryRepo = createRoute({ method: "post", path: "/workspaces/{ws}/repos/{id}/retry", tags, summary: "Clone or fetch again now: for a clone that failed or looks stuck. 409 `repo_sync_running` while this API is still running one", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const branches = createRoute({ method: "get", path: "/workspaces/{ws}/repos/{id}/branches", tags, summary: "Branches of a mounted repository, fetched from its remote first, each with its last commit (`details`, newest first)", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(RepoBranches), ...errorResponses } });
const pulls = createRoute({ method: "get", path: "/workspaces/{ws}/repos/{id}/pulls", tags, summary: "Open pull requests of a mounted repository", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(RepoPulls), ...errorResponses } });
const issues = createRoute({ method: "get", path: "/workspaces/{ws}/repos/{id}/issues", tags, summary: "Open issues of a mounted repository (pull requests left out), newest first; `unavailable` without a GitHub connection", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(RepoIssues), ...errorResponses } });
const setBranch = createRoute({ method: "put", path: "/workspaces/{ws}/repos/{id}/branch", tags, summary: "Read the repository at another branch, and start projects from it", request: { params: WsParam.extend({ id: z.string() }), body: jsonBody(SetRepoBranchBody) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const peek = createRoute({ method: "get", path: "/workspaces/{ws}/github/peek", tags, summary: "What a GitHub address of a mounted repository is about (for link cards)", request: { params: WsParam, query: z.object({ url: z.string().max(2000) }) }, responses: { 200: jsonRes(GithubPeek), ...errorResponses } });
const setReadOnly = createRoute({ method: "put", path: "/workspaces/{ws}/repos/{id}/read-only", tags, summary: "Mark a repository read-only in this workspace (a reference), or allow edits again", request: { params: WsParam.extend({ id: z.string() }), body: jsonBody(SetRepoReadOnlyBody) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const release = createRoute({ method: "post", path: "/workspaces/{ws}/repos/{id}/release", tags, summary: "A repository left the workspace's documents: remove the workspace's copy, unless a doc or canvas still shows it or a project works in it", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(ReleaseRepoResult), ...errorResponses } });
const RepoParam = WsParam.extend({ id: z.string() });
const setProjectRepo = createRoute({ method: "put", path: "/workspaces/{ws}/repos/{id}/settings", tags, summary: "How the project works on a repository: edit or read-only, the connection agents push as, whether pushing needs one's own GitHub access, the main repository", request: { params: RepoParam, body: jsonBody(SetProjectRepoBody) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const contribute = createRoute({ method: "post", path: "/workspaces/{ws}/repos/contribute", tags, summary: "Fork a repository to the caller's GitHub account and add the fork; its pull requests open on the original", request: { params: WsParam, body: jsonBody(ContributeRepoBody) }, responses: { 200: jsonRes(WorkspaceRepo), ...errorResponses } });
const connectPublic = createRoute({ method: "post", path: "/orgs/{org}/repos/public", tags, summary: "Connect a public GitHub repository without a GitHub connection (read-only references, pulled daily)", request: { params: OrgParam, body: jsonBody(PublicRepoBody) }, responses: { 200: jsonRes(Repo), ...errorResponses } });
const askAccess = createRoute({ method: "post", path: "/workspaces/{ws}/repos/{id}/access-request", tags, summary: "Ask the project's owners for write access to a repository on GitHub (after `github_no_access`)", request: { params: RepoParam }, responses: { 200: jsonRes(RepoAccessRequest), ...errorResponses } });
const listAccess = createRoute({ method: "get", path: "/workspaces/{ws}/repo-access-requests", tags, summary: "Open requests for GitHub access: all of them for an owner, one's own for anyone else", request: { params: WsParam }, responses: { 200: jsonRes(RepoAccessRequests), ...errorResponses } });
const AccessParam = WsParam.extend({ rid: z.string() });
const resolveAccess = createRoute({ method: "put", path: "/workspaces/{ws}/repo-access-requests/{rid}", tags, summary: "An owner marks a request for GitHub access granted (given on GitHub) or dismissed", request: { params: AccessParam, body: jsonBody(ResolveRepoAccessBody) }, responses: { 200: jsonRes(RepoAccessRequest), ...errorResponses } });
const remindAccess = createRoute({ method: "post", path: "/workspaces/{ws}/repo-access-requests/{rid}/remind", tags, summary: "Remind the owners of one's open request for GitHub access (once a day)", request: { params: AccessParam }, responses: { 200: jsonRes(RepoAccessRequest), ...errorResponses } });
const unmount = createRoute({ method: "delete", path: "/workspaces/{ws}/repos/{id}", tags, summary: "Remove a repository from a workspace", request: { params: WsParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

/** Link cards are looked up again at most this often per person and address. */
const PEEK_FRESH_MS = 60_000;
const peeked = new Map<string, { at: number; value: unknown }>();

interface GithubListedRepo extends GithubRepoInfo {
	permissions?: { push?: boolean };
}

export function registerRepoRoutes(v1: App, deps: AppDeps): void {
	const { db, env, githubUsers, links, repos } = deps;

	const columns = { repo, status: workspaceRepo.status, error: workspaceRepo.error, head: workspaceRepo.head, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly, syncingAt: workspaceRepo.syncingAt, checkedAt: workspaceRepo.checkedAt, errorAt: workspaceRepo.errorAt, mode: workspaceRepo.mode, connectionId: workspaceRepo.connectionId, editRequiresOwnAccess: workspaceRepo.editRequiresOwnAccess, isMain: workspaceRepo.isMain, forkFullName: workspaceRepo.forkFullName };
	type Row = { repo: typeof repo.$inferSelect; status: "cloning" | "ready" | "error"; error: string | null; head: string | null; branch: string | null; readOnly: boolean; syncingAt: Date | null; checkedAt: Date | null; errorAt: Date | null; mode: "edit" | "read_only" | "contribute"; connectionId: string | null; editRequiresOwnAccess: boolean | null; isMain: boolean | null; forkFullName: string | null };
	const describe = (row: Row, runnerId: string | null, workspaceId: string) => {
		const state = repoState(row, !!runnerId && links.isOnline(runnerId));
		const running = state === "cloning" || state === "fetching";
		const progress = running ? repos.progressOf(workspaceId, row.repo.slug) : null;
		return {
			repo: toRepo(row.repo),
			status: row.status,
			state,
			error: row.error,
			progress: progress ? { phase: progress.phase, percent: progress.percent } : null,
			syncingAt: running ? (row.syncingAt?.toISOString() ?? null) : null,
			progressAt: progress?.at.toISOString() ?? null,
			errorAt: row.errorAt?.toISOString() ?? null,
			checkedAt: row.checkedAt?.toISOString() ?? null,
			head: row.head,
			branch: row.branch ?? row.repo.defaultBranch,
			readOnly: row.readOnly || row.mode === "read_only",
			mode: row.readOnly ? ("read_only" as const) : row.mode,
			connectionId: row.connectionId,
			editRequiresOwnAccess: row.editRequiresOwnAccess,
			isMain: !!row.isMain,
			forkFullName: row.forkFullName,
		};
	};

	async function mountedRow(workspaceId: string, repoId: string) {
		const [row] = await db
			.select(columns)
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, repoId)));
		return row ?? null;
	}

	v1.openapi(available, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const actor = await githubUsers.actor(scope.auth.user);
		const identity = await githubUsers.identity(scope.auth.user.id);
		const found = new Map<string, GithubListedRepo>();
		const installations = (await db.select().from(githubInstallation).where(eq(githubInstallation.orgId, scope.org.id))).filter((i) => !i.suspendedAt);
		if (identity.kind === "pat") {
			for (const r of await githubRest<GithubListedRepo[]>(env, "/user/repos", { token: actor.token, query: { per_page: 100, sort: "pushed" } })) found.set(r.full_name, r);
		} else {
			// Only repos inside the org's installations *and* visible to this person.
			for (const installation of installations) {
				for (let page = 1; page <= 3; page++) {
					const res = await githubRest<{ repositories: GithubListedRepo[]; total_count: number }>(env, `/user/installations/${installation.installationId}/repositories`, { token: actor.token, query: { per_page: 100, page } }).catch(() => null);
					if (!res) break;
					for (const r of res.repositories) found.set(r.full_name, r);
					if (res.repositories.length < 100) break;
				}
			}
		}
		const connected = new Set((await db.select({ fullName: repo.fullName }).from(repo).where(eq(repo.orgId, scope.org.id))).map((r) => r.fullName));
		// The same rule the history mirror pushes by (`WorkspaceService.mirror`): the App's installation for the repository's owner.
		const owners = new Set(deps.github.configured ? installations.map((i) => i.accountLogin.toLowerCase()) : []);
		// Always https, which is what a history remote has to be; the mirror matches it to GitHub by host.
		const web = `https://${new URL(env.GITHUB_WEB_URL).host}`;
		const q = c.req.valid("query").q?.toLowerCase();
		const out = [...found.values()]
			.filter((r) => !q || r.full_name.toLowerCase().includes(q))
			.sort((a, b) => a.full_name.localeCompare(b.full_name))
			.map((r) => ({ fullName: r.full_name, description: r.description, private: r.private, defaultBranch: r.default_branch, connected: connected.has(r.full_name), url: `${web}/${r.full_name}.git`, installation: owners.has(r.full_name.split("/")[0]!.toLowerCase()) }));
		return c.json({ repos: out }, 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await db.select().from(repo).where(eq(repo.orgId, scope.org.id)).orderBy(repo.fullName);
		return c.json({ repos: rows.map(toRepo) }, 200);
	});

	v1.openapi(connect, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const { fullName } = c.req.valid("json");
		// Looked up with the caller's own token: they can only connect what they can already see.
		const actor = await githubUsers.actor(scope.auth.user);
		const info = await githubRest<GithubRepoInfo>(env, `/repos/${fullName}`, { token: actor.token }).catch(() => {
			throw new RequestError(404, "repo_not_found", "GitHub has no such repository, or your account cannot see it.");
		});
		return c.json(toRepo(await repos.connect(scope.org.id, scope.auth.user.id, info, { connectionId: actor.connectionId })), 200);
	});

	v1.openapi(connectPublic, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const { fullName } = c.req.valid("json");
		// No token: only what anyone can see. A private repository answers 404 to that, and so does a missing one.
		const info = await githubRest<GithubRepoInfo>(env, `/repos/${fullName}`).catch(() => null);
		if (!info || info.private) throw new RequestError(404, "repo_not_found", "GitHub has no public repository by that name.");
		return c.json(toRepo(await repos.connect(scope.org.id, scope.auth.user.id, info)), 200);
	});

	v1.openapi(createNew, async (c) => {
		const scope = await requireOrgEditor(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const actor = await githubUsers.actor(scope.auth.user);
		const installations = await db.select().from(githubInstallation).where(eq(githubInstallation.orgId, scope.org.id));
		const owner = body.owner ?? installations[0]?.accountLogin ?? actor.login;
		const target = installations.find((i) => i.accountLogin.toLowerCase() === owner.toLowerCase());
		const path = target?.accountType === "Organization" ? `/orgs/${target.accountLogin}/repos` : "/user/repos";
		const info = await githubRest<GithubRepoInfo>(env, path, { method: "POST", token: actor.token, body: { name: body.name, private: body.private, auto_init: true } });
		return c.json(toRepo(await repos.connect(scope.org.id, scope.auth.user.id, info, { connectionId: actor.connectionId })), 200);
	});

	v1.openapi(setPullsTo, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgEditor(c, orgRef);
		const [found] = await db.select().from(repo).where(and(eq(repo.id, id), eq(repo.orgId, scope.org.id)));
		if (!found) throw new RequestError(404, "repo_not_found");
		const { parent } = c.req.valid("json");
		if (parent && !found.parent) throw new RequestError(409, "repo_not_a_fork", `${found.fullName} is not a fork: its pull requests can only open on it.`);
		const [row] = await db.update(repo).set({ pullsToParent: parent }).where(eq(repo.id, found.id)).returning();
		return c.json(toRepo(row!), 200);
	});

	v1.openapi(disconnect, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [found] = await db.select().from(repo).where(and(eq(repo.id, id), eq(repo.orgId, scope.org.id)));
		if (!found) throw new RequestError(404, "repo_not_found");
		// Nobody manages a workspace's copy by hand: one that nothing in the workspace shows and no project works in goes with the repository.
		const users = await db.select({ id: workspace.id, name: workspace.name, runnerId: workspace.runnerId }).from(workspaceRepo).innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId)).where(eq(workspaceRepo.repoId, found.id));
		for (const ws of users) {
			const outcome = await repos.release(ws, found).catch((err) => {
				if (err instanceof RequestError && err.code === "runner_offline") throw new RequestError(409, "repo_in_use", `“${ws.name}” may still show this repository in a doc or canvas, and its computer is offline. Try again when it is back.`);
				throw err;
			});
			if (outcome.kept === "on_canvas") throw new RequestError(409, "repo_in_use", `This repository is shown in a doc or canvas of “${ws.name}”. Remove it there first.`);
			if (outcome.kept === "in_use") throw new RequestError(409, "repo_in_use", `A project in “${ws.name}” still works in this repository. Close or delete that project first.`);
		}
		const [row] = await db.delete(repo).where(and(eq(repo.id, id), eq(repo.orgId, scope.org.id))).returning({ id: repo.id });
		if (!row) throw new RequestError(404, "repo_not_found");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(mounted, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const rows = await db
			.select(columns)
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(eq(workspaceRepo.workspaceId, scope.workspace.id))
			.orderBy(workspaceRepo.createdAt);
		return c.json({ repos: rows.map((row) => describe(row, scope.workspace.runnerId, scope.workspace.id)) }, 200);
	});

	v1.openapi(mount, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		// The repo must belong to the workspace's own org.
		const body = c.req.valid("json");
		const [row] = await db.select().from(repo).where(and(eq(repo.id, body.repoId), eq(repo.orgId, scope.org.id)));
		if (!row) throw new RequestError(404, "repo_not_found");
		const asMode = body.mode ? { mode: body.mode, readOnly: body.mode === "read_only" } : {};
		await db.insert(workspaceRepo).values({ workspaceId: scope.workspace.id, repoId: row.id, ...asMode }).onConflictDoUpdate({ target: [workspaceRepo.workspaceId, workspaceRepo.repoId], set: { status: "cloning", error: null, errorAt: null, ...asMode } });
		void repos.sync(scope.workspace, row, scope.auth.user.id);
		// A workspace without a logo takes the picture of its first repository's owner on GitHub.
		if (!scope.workspace.logo && env.NODE_ENV !== "test") {
			void githubOwnerLogo(row.fullName)
				.then(async (logo) => {
					const [updated] = await db.update(workspace).set({ logo, logoSource: "github", logoRef: row.fullName }).where(and(eq(workspace.id, scope.workspace.id), isNull(workspace.logo))).returning({ id: workspace.id });
					if (updated) for (const topic of [`org:${scope.workspace.orgId}`, `ws:${scope.workspace.id}`]) deps.broker.publish(topic, "workspace.status", { workspaceId: scope.workspace.id, logo: true });
				})
				.catch(() => {});
		}
		return c.json(describe((await mountedRow(scope.workspace.id, row.id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(fetchRepo, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		// A copy still cloning, or fetched a moment ago, is answered as it is.
		if (current.status === "cloning" || repos.syncedWithin(scope.workspace.id, id, FRESH_MS)) return c.json(describe(current, scope.workspace.runnerId, scope.workspace.id), 200);
		await repos.sync(scope.workspace, current.repo, scope.auth.user.id);
		return c.json(describe((await mountedRow(scope.workspace.id, id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(retryRepo, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		if (!(await repos.restart(scope.workspace, current.repo, scope.auth.user.id))) {
			const progress = repos.progressOf(scope.workspace.id, current.repo.slug);
			const minutes = progress ? Math.floor((Date.now() - progress.at.getTime()) / 60_000) : null;
			const said = progress ? ` It was at ${progress.percent}% ${minutes ? `${minutes} min ago` : "just now"}.` : "";
			throw new RequestError(409, "repo_sync_running", `${current.repo.fullName} is still being cloned or fetched.${said} A clone that makes no progress for 10 minutes is stopped by itself, with the reason, and can then be tried again.`);
		}
		return c.json(describe((await mountedRow(scope.workspace.id, id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(branches, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		const token = await repos.readToken(scope.org.id, scope.auth.user.id, current.repo.fullName);
		const found = await links.call(runnerId, "repo.branches", { workspaceId: scope.workspace.id, slug: current.repo.slug, auth: token ? { token, url: current.repo.cloneUrl } : undefined }, { timeoutMs: 6 * 60_000 });
		return c.json({ branches: found.branches, current: current.branch ?? current.repo.defaultBranch, details: found.details ?? [] }, 200);
	});

	v1.openapi(pulls, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		// The caller's own GitHub, else the organization's installation: whatever the workspace reads the repository with.
		const token = await repos.readToken(scope.org.id, scope.auth.user.id, current.repo.fullName);
		if (!token) throw new RequestError(412, "github_not_connected", `Yard cannot read ${current.repo.fullName} on GitHub. Connect GitHub under Account, or install the GitHub App for it.`);
		return c.json({ pulls: await listOpenPulls(env, token, current.repo.fullName) }, 200);
	});

	v1.openapi(issues, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		const token = await repos.readToken(scope.org.id, scope.auth.user.id, current.repo.fullName);
		// Without GitHub there are no issues to read: the page says so instead of failing.
		if (!token) return c.json({ issues: [], unavailable: true }, 200);
		// A repository with its issues turned off (or one GitHub no longer shows): nothing to list, said the same way.
		const found = await listOpenIssues(env, token, current.repo.fullName).catch((err) => {
			if (err instanceof GithubError && (err.githubStatus === 404 || err.githubStatus === 410)) return null;
			throw err;
		});
		return c.json(found ? { issues: found } : { issues: [], unavailable: true }, 200);
	});

	v1.openapi(setBranch, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const runnerId = requireLive(scope, (rid) => links.isOnline(rid));
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		const { branch } = c.req.valid("json");
		const token = await repos.readToken(scope.org.id, scope.auth.user.id, current.repo.fullName);
		// The runner refuses a name that is not a branch of the remote, so nothing is stored for one that does not exist.
		const result = await links.call(runnerId, "repo.checkout", { workspaceId: scope.workspace.id, slug: current.repo.slug, branch, auth: token ? { token, url: current.repo.cloneUrl } : undefined }, { timeoutMs: 15 * 60_000 });
		await db.update(workspaceRepo).set({ branch: branch === current.repo.defaultBranch ? null : branch, head: result.head, status: "ready", error: null, errorAt: null, checkedAt: new Date() }).where(and(eq(workspaceRepo.workspaceId, scope.workspace.id), eq(workspaceRepo.repoId, id)));
		deps.broker.publish(`ws:${scope.workspace.id}`, "git.changed", { workspaceId: scope.workspace.id, container: null, repo: current.repo.slug });
		return c.json(describe((await mountedRow(scope.workspace.id, id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(peek, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const ref = parseGithubUrl(c.req.valid("query").url);
		if (!ref) throw new RequestError(400, "invalid_url", "That is not a GitHub address.");
		// Only repositories this workspace has: a link card never looks up anything else on GitHub.
		const rows = await db.select({ repo, branch: workspaceRepo.branch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, scope.workspace.id));
		const found = rows.find((r) => r.repo.fullName.toLowerCase() === ref.fullName.toLowerCase());
		if (!found) throw new RequestError(404, "not_attached", "That repository is not in this workspace.");
		const fullName = found.repo.fullName;
		const url = githubUrlOf({ ...ref, fullName });
		if (ref.kind === "repo") return c.json({ kind: "repo" as const, url, fullName, repoSlug: found.repo.slug, description: found.repo.description, defaultBranch: found.branch ?? found.repo.defaultBranch, private: found.repo.private }, 200);
		if (ref.kind === "file" || ref.kind === "tree") return c.json({ kind: ref.kind, url, fullName, repoSlug: found.repo.slug, ref: ref.ref, path: ref.path, ...(ref.kind === "file" && ref.from ? { from: ref.from } : {}), ...(ref.kind === "file" && ref.to ? { to: ref.to } : {}) }, 200);
		const key = `${scope.auth.user.id}:${url}`;
		const cached = peeked.get(key);
		if (cached && Date.now() - cached.at < PEEK_FRESH_MS) return c.json(cached.value as GithubPeek, 200);
		const token = await repos.readToken(scope.org.id, scope.auth.user.id, fullName);
		const value = await peekGithub(env, token, { ...(ref as Extract<GithubRef, { kind: "pull" | "issue" | "commit" }>), fullName });
		if (peeked.size > 2000) peeked.clear();
		peeked.set(key, { at: Date.now(), value });
		return c.json(value, 200);
	});

	v1.openapi(setReadOnly, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		const { readOnly } = c.req.valid("json");
		// `mode` says the same (DM37); allowing edits on a contribution fork keeps it one.
		const mode = readOnly ? ("read_only" as const) : current.mode === "contribute" ? ("contribute" as const) : ("edit" as const);
		await db.update(workspaceRepo).set({ readOnly, mode }).where(and(eq(workspaceRepo.workspaceId, scope.workspace.id), eq(workspaceRepo.repoId, id)));
		// Everything that shows the repository (its block, the Create spec dialog, the agent's prompt) reads it again.
		deps.broker.publish(`ws:${scope.workspace.id}`, "git.changed", { workspaceId: scope.workspace.id, container: null, repo: current.repo.slug });
		return c.json(describe((await mountedRow(scope.workspace.id, id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(release, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const current = await mountedRow(scope.workspace.id, id);
		// Gone already (someone else removed the last block at the same moment).
		if (!current) return c.json({ released: true, kept: null, message: null }, 200);
		requireLive(scope, (rid) => links.isOnline(rid));
		return c.json(await repos.release(scope.workspace, current.repo), 200);
	});

	v1.openapi(setProjectRepo, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		const body = c.req.valid("json");
		const set: Partial<typeof workspaceRepo.$inferInsert> = {};
		if (body.mode) {
			if (current.mode === "contribute" && body.mode === "edit") set.mode = "contribute";
			else set.mode = body.mode;
			set.readOnly = body.mode === "read_only";
		}
		// Only one's own connection: nobody makes a project push as someone else's GitHub account.
		if (body.connectionId !== undefined) set.connectionId = body.connectionId === null ? null : (await githubUsers.connection(scope.auth.user.id, body.connectionId)).id;
		if (body.editRequiresOwnAccess !== undefined) set.editRequiresOwnAccess = body.editRequiresOwnAccess;
		if (body.isMain !== undefined) set.isMain = body.isMain;
		await db.transaction(async (tx) => {
			if (body.isMain) await tx.update(workspaceRepo).set({ isMain: false }).where(and(eq(workspaceRepo.workspaceId, scope.workspace.id), ne(workspaceRepo.repoId, id)));
			if (Object.keys(set).length) await tx.update(workspaceRepo).set(set).where(and(eq(workspaceRepo.workspaceId, scope.workspace.id), eq(workspaceRepo.repoId, id)));
		});
		deps.broker.publish(`ws:${scope.workspace.id}`, "git.changed", { workspaceId: scope.workspace.id, container: null, repo: current.repo.slug });
		return c.json(describe((await mountedRow(scope.workspace.id, id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	v1.openapi(contribute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		const body = c.req.valid("json");
		const actor = await githubUsers.actor(scope.auth.user, body.connectionId);
		const upstream = await githubRest<GithubRepoInfo>(env, `/repos/${body.fullName}`, { token: actor.token }).catch(() => {
			throw new RequestError(404, "repo_not_found", "GitHub has no such repository, or your account cannot see it.");
		});
		// GitHub answers with the fork at once (making it may take a moment more); asking again returns the same fork.
		const fork = await githubRest<GithubRepoInfo>(env, `/repos/${upstream.full_name}/forks`, { method: "POST", token: actor.token, body: { default_branch_only: false } });
		const row = await repos.connect(scope.org.id, scope.auth.user.id, { ...fork, fork: true, parent: { full_name: upstream.full_name } } as GithubRepoInfo, { connectionId: actor.connectionId });
		if (!row.parent || !row.pullsToParent) await db.update(repo).set({ parent: row.parent ?? upstream.full_name, pullsToParent: true }).where(eq(repo.id, row.id));
		const values = { mode: "contribute" as const, readOnly: false, forkFullName: fork.full_name, connectionId: actor.connectionId ?? null };
		await db.insert(workspaceRepo).values({ workspaceId: scope.workspace.id, repoId: row.id, ...values }).onConflictDoUpdate({ target: [workspaceRepo.workspaceId, workspaceRepo.repoId], set: values });
		const [fresh] = await db.select().from(repo).where(eq(repo.id, row.id));
		void repos.sync(scope.workspace, fresh!, scope.auth.user.id);
		return c.json(describe((await mountedRow(scope.workspace.id, row.id))!, scope.workspace.runnerId, scope.workspace.id), 200);
	});

	const accessColumns = { row: repoAccessRequest, fullName: repo.fullName, userName: user.name };
	const accessOut = (r: { row: typeof repoAccessRequest.$inferSelect; fullName: string; userName: string }) => ({
		id: r.row.id,
		repoId: r.row.repoId,
		fullName: r.fullName,
		user: { id: r.row.userId, name: r.userName },
		state: r.row.state,
		createdAt: r.row.createdAt.toISOString(),
		remindedAt: r.row.remindedAt?.toISOString() ?? null,
		resolvedAt: r.row.resolvedAt?.toISOString() ?? null,
	});
	const accessRow = async (workspaceId: string, rid: string) => {
		const [found] = await db.select(accessColumns).from(repoAccessRequest).innerJoin(repo, eq(repo.id, repoAccessRequest.repoId)).innerJoin(user, eq(user.id, repoAccessRequest.userId)).where(and(eq(repoAccessRequest.id, rid), eq(repoAccessRequest.projectId, workspaceId)));
		if (!found) throw new RequestError(404, "access_request_not_found");
		return found;
	};

	v1.openapi(askAccess, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		if (!(await mountedRow(scope.workspace.id, id))) throw new RequestError(404, "repo_not_found");
		// Asking again reopens a dismissed or granted one (access taken away since).
		const [row] = await db
			.insert(repoAccessRequest)
			.values({ projectId: scope.workspace.id, repoId: id, userId: scope.auth.user.id })
			.onConflictDoUpdate({ target: [repoAccessRequest.projectId, repoAccessRequest.repoId, repoAccessRequest.userId], set: { state: "open", resolvedAt: null, resolvedBy: null } })
			.returning({ id: repoAccessRequest.id });
		return c.json(accessOut(await accessRow(scope.workspace.id, row!.id)), 200);
	});

	v1.openapi(listAccess, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const mine = scope.role !== "owner";
		const rows = await db
			.select(accessColumns)
			.from(repoAccessRequest)
			.innerJoin(repo, eq(repo.id, repoAccessRequest.repoId))
			.innerJoin(user, eq(user.id, repoAccessRequest.userId))
			.where(and(eq(repoAccessRequest.projectId, scope.workspace.id), eq(repoAccessRequest.state, "open"), mine ? eq(repoAccessRequest.userId, scope.auth.user.id) : undefined))
			.orderBy(desc(repoAccessRequest.createdAt));
		return c.json({ requests: rows.map(accessOut) }, 200);
	});

	v1.openapi(resolveAccess, async (c) => {
		const { ws, rid } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "own");
		await accessRow(scope.workspace.id, rid);
		await db.update(repoAccessRequest).set({ state: c.req.valid("json").state, resolvedBy: scope.auth.user.id, resolvedAt: new Date() }).where(and(eq(repoAccessRequest.id, rid), eq(repoAccessRequest.projectId, scope.workspace.id)));
		return c.json(accessOut(await accessRow(scope.workspace.id, rid)), 200);
	});

	v1.openapi(remindAccess, async (c) => {
		const { ws, rid } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const found = await accessRow(scope.workspace.id, rid);
		// Someone else's request is not one to see: not found.
		if (found.row.userId !== scope.auth.user.id) throw new RequestError(404, "access_request_not_found");
		if (found.row.state !== "open") throw new RequestError(409, "access_request_closed", "This request was already answered.");
		const last = found.row.remindedAt ?? found.row.createdAt;
		if (Date.now() - last.getTime() < 24 * 60 * 60_000) throw new RequestError(429, "remind_too_soon", "The owners were told less than a day ago.");
		await db.update(repoAccessRequest).set({ remindedAt: new Date() }).where(eq(repoAccessRequest.id, rid));
		return c.json(accessOut(await accessRow(scope.workspace.id, rid)), 200);
	});

	v1.openapi(unmount, async (c) => {
		const { ws, id } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws, "edit");
		const current = await mountedRow(scope.workspace.id, id);
		if (!current) throw new RequestError(404, "repo_not_found");
		await repos.unmount(scope.workspace, current.repo);
		return c.json({ ok: true as const }, 200);
	});
}

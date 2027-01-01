/**
 * DM36/DM37: several GitHub connections per person, and how a project's pushes authenticate.
 *
 * - A second account is added, made the default, listed default first; someone else's connection is not found.
 * - A connection copied from `github_identity` (sealed as `github`, never renamed) still opens.
 * - Unlinking the last connection stops the person's pushes.
 * - The push matrix: owner/member × own GitHub write access yes/no × mode, with and without "edits need own access",
 *   and the project's push connection.
 * - Contribute: the repository is forked to the caller's account and added as a fork whose pull requests open upstream.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { githubConnection, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import { pullsRepo } from "../lib/repos.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

// A small GitHub: who each token is, and who may write where.
const accounts: Record<string, { id: number; login: string }> = {
	ghp_alexmain_000000000000000: { id: 101, login: "alexk" },
	ghp_alexwork_000000000000000: { id: 102, login: "alex-at-work" },
	ghp_sammain_0000000000000000: { id: 201, login: "sam" },
	ghp_legacy_00000000000000000: { id: 301, login: "riley" },
};
const writers = new Set<string>();
const forks: string[] = [];
const gh = Bun.serve({
	port: 0,
	async fetch(req) {
		const path = new URL(req.url).pathname;
		const who = accounts[(req.headers.get("authorization") ?? "").replace(/^Bearer /, "")];
		if (path === "/user") return who ? Response.json({ id: who.id, login: who.login, name: null, email: `${who.login}@example.dev` }) : Response.json({ message: "Bad credentials" }, { status: 401 });
		if (path === "/user/emails") return Response.json([]);
		const fork = path.match(/^\/repos\/([^/]+)\/([^/]+)\/forks$/);
		if (fork && req.method === "POST" && who) {
			forks.push(`${fork[1]}/${fork[2]}`);
			return Response.json({ full_name: `${who.login}/${fork[2]}`, clone_url: `https://github.com/${who.login}/${fork[2]}.git`, description: null, private: false, default_branch: "main", fork: true, parent: { full_name: `${fork[1]}/${fork[2]}` } }, { status: 202 });
		}
		const one = path.match(/^\/repos\/([^/]+\/[^/]+)$/);
		if (one) return Response.json({ full_name: one[1], clone_url: `https://github.com/${one[1]}.git`, description: null, private: false, default_branch: "main", permissions: { push: !!who && writers.has(`${who.login}:${one[1]}`) } });
		return Response.json({ message: "Not Found" }, { status: 404 });
	},
});

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let orgId: string;
let wsId: string;
let siteId: string;
let runnerId: string;

beforeAll(async () => {
	t = await createTestApp({ GITHUB_API_URL: `http://localhost:${gh.port}` });
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam Lee");
	runnerId = await t.addRunner(orgId);
	fakeRunner(t, runnerId, () => ({ repos: [], worktrees: [], head: "1111111" }));
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	const [site] = await t.deps.db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git", defaultBranch: "main" }).returning();
	siteId = site!.id;
	await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: siteId, status: "ready", head: "1111111" });
}, 60_000);
afterAll(async () => {
	await t.close();
	gh.stop(true);
});

const person = (u: TestUser) => ({ id: u.id, email: u.email, name: u.email });
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
type Listed = { connections: { id: string; login: string; isDefault: boolean; usable: boolean }[]; manageUrl: string | null };

describe("GitHub connections", () => {
	let workId = "";

	test("a second account is added and can become the default", async () => {
		expect((await alex.put("/v1/github/pat", { token: "ghp_alexmain_000000000000000" })).status).toBe(200);
		expect((await alex.put("/v1/github/pat", { token: "ghp_alexwork_000000000000000", makeDefault: true })).status).toBe(200);
		const listed = await json<Listed>(await alex.get("/v1/github/connections"));
		expect(listed.connections.map((c) => [c.login, c.isDefault])).toEqual([
			["alex-at-work", true],
			["alexk", false],
		]);
		workId = listed.connections[0]!.id;
		// New connections are sealed under their own name.
		const rows = await t.deps.db.select().from(githubConnection).where(eq(githubConnection.userId, alex.id));
		for (const row of rows) expect(row.secretName).toBe(`github:${row.id}`);
		const back = await alex.put(`/v1/github/connections/${listed.connections[1]!.id}/default`);
		expect(((await json<{ login: string; isDefault: boolean }>(back)).login)).toBe("alexk");
		expect((await t.deps.githubUsers.actor(person(alex))).token).toBe("ghp_alexmain_000000000000000");
		expect((await t.deps.githubUsers.actor(person(alex), workId)).token).toBe("ghp_alexwork_000000000000000");
	});

	test("someone else's connection is not found", async () => {
		for (const res of [await sam.put(`/v1/github/connections/${workId}/default`), await sam.get(`/v1/github/connections/${workId}/repos`), await sam.delete(`/v1/github/connections/${workId}`)]) {
			expect(res.status).toBe(404);
			expect((await json<{ code: string }>(res)).code).toBe("github_connection_not_found");
		}
		expect((await alex.get(`/v1/github/connections/${workId}/repos`)).status).toBe(200);
	});

	test("a connection copied from the old identity still opens its sealed `github` row", async () => {
		const riley = await t.signUp("riley@northport.dev", "Riley");
		await t.deps.secrets.putJson("user", riley.id, "github", { kind: "pat", accessToken: "ghp_legacy_00000000000000000" });
		await t.deps.db.insert(githubConnection).values({ id: "ghc_legacy0000000000000000", userId: riley.id, kind: "pat", githubId: 301, login: "riley", email: "riley@example.dev", isDefault: true, secretName: "github" });
		expect(await t.deps.githubUsers.token(riley.id)).toBe("ghp_legacy_00000000000000000");
		const listed = await json<Listed>(await riley.get("/v1/github/connections"));
		expect(listed.connections).toHaveLength(1);
		expect(listed.connections[0]!.usable).toBe(true);
	});
});

describe("how a push authenticates (DM37)", () => {
	const auth = (who: TestUser) => t.deps.repos.pushAuth({ id: wsId, orgId }, { id: siteId, fullName: "northport/site" }, person(who));
	const code = (p: Promise<unknown>) => p.then(
		() => "ok",
		(err: { code?: string }) => err.code ?? "error",
	);
	const setLink = (values: Partial<typeof workspaceRepo.$inferInsert>) => t.deps.db.update(workspaceRepo).set(values).where(and(eq(workspaceRepo.workspaceId, wsId), eq(workspaceRepo.repoId, siteId)));
	const needOwn = (on: boolean) => t.deps.db.update(workspace).set({ editRequiresOwnAccess: on }).where(eq(workspace.id, wsId));

	beforeAll(async () => {
		expect((await sam.put("/v1/github/pat", { token: "ghp_sammain_0000000000000000" })).status).toBe(200);
	});

	test("the matrix: owner/member × own access × mode, with edits needing own access", async () => {
		await needOwn(true);
		const seen: string[] = [];
		for (const mode of ["edit", "read_only", "contribute"] as const) {
			await setLink({ mode, readOnly: mode === "read_only" });
			for (const [name, who, login] of [["owner", alex, "alexk"], ["member", sam, "sam"]] as const) {
				for (const access of [true, false]) {
					if (access) writers.add(`${login}:northport/site`);
					else writers.delete(`${login}:northport/site`);
					seen.push(`${mode} ${name} ${access ? "can" : "cannot"}: ${await code(auth(who))}`);
				}
			}
		}
		expect(seen).toEqual([
			"edit owner can: ok",
			"edit owner cannot: github_no_access",
			"edit member can: ok",
			"edit member cannot: github_no_access",
			"read_only owner can: repo_read_only",
			"read_only owner cannot: repo_read_only",
			"read_only member can: repo_read_only",
			"read_only member cannot: repo_read_only",
			"contribute owner can: ok",
			"contribute owner cannot: github_no_access",
			"contribute member can: ok",
			"contribute member cannot: github_no_access",
		]);
		// The repository's own setting wins over the project's.
		await setLink({ mode: "edit", readOnly: false, editRequiresOwnAccess: false });
		expect(await code(auth(sam))).toBe("ok");
		await setLink({ editRequiresOwnAccess: null });
		await needOwn(false);
	});

	test("without that rule: the project's push connection, else the person's own", async () => {
		writers.clear();
		expect(await auth(sam)).toEqual({ token: "ghp_sammain_0000000000000000", via: "own" });
		// Only one's own connection can be set; then everyone's agents push as it.
		const [mine] = await t.deps.githubUsers.connections(alex.id);
		expect((await sam.put(`/v1/workspaces/${wsId}/repos/${siteId}/settings`, { connectionId: mine!.id })).status).toBe(404);
		const set = await alex.put(`/v1/workspaces/${wsId}/repos/${siteId}/settings`, { connectionId: mine!.id, isMain: true });
		expect(set.status).toBe(200);
		expect(await json<{ connectionId: string; isMain: boolean }>(set)).toMatchObject({ connectionId: mine!.id, isMain: true });
		expect(await auth(sam)).toEqual({ token: "ghp_alexmain_000000000000000", via: "connection" });
		await alex.put(`/v1/workspaces/${wsId}/repos/${siteId}/settings`, { connectionId: null });
	});

	test("asking for access: one open request, owners answer it", async () => {
		const asked = await json<{ id: string; state: string }>(await sam.post(`/v1/workspaces/${wsId}/repos/${siteId}/access-request`));
		expect(asked.state).toBe("open");
		expect((await json<{ requests: unknown[] }>(await alex.get(`/v1/workspaces/${wsId}/repo-access-requests`))).requests).toHaveLength(1);
		expect((await sam.post(`/v1/workspaces/${wsId}/repo-access-requests/${asked.id}/remind`)).status).toBe(429);
		expect((await sam.put(`/v1/workspaces/${wsId}/repo-access-requests/${asked.id}`, { state: "granted" })).status).toBe(403);
		expect((await json<{ state: string }>(await alex.put(`/v1/workspaces/${wsId}/repo-access-requests/${asked.id}`, { state: "granted" }))).state).toBe("granted");
		expect((await json<{ requests: unknown[] }>(await sam.get(`/v1/workspaces/${wsId}/repo-access-requests`))).requests).toHaveLength(0);
	});

	test("unlinking the last connection stops the person's pushes", async () => {
		const [only] = await t.deps.githubUsers.connections(sam.id);
		expect((await sam.delete(`/v1/github/connections/${only!.id}`)).status).toBe(200);
		expect(await code(auth(sam))).toBe("github_not_connected");
	});
});

describe("contribute", () => {
	test("forks to the caller's account; the fork's pull requests open upstream", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/repos/contribute`, { fullName: "upstream/lib" });
		expect(res.status).toBe(200);
		const body = await json<{ mode: string; forkFullName: string; repo: { fullName: string } }>(res);
		expect(body).toMatchObject({ mode: "contribute", forkFullName: "alexk/lib", repo: { fullName: "alexk/lib" } });
		expect(forks).toEqual(["upstream/lib"]);
		const [row] = await t.deps.db.select().from(repo).where(and(eq(repo.orgId, orgId), eq(repo.fullName, "alexk/lib")));
		expect(row).toMatchObject({ parent: "upstream/lib", pullsToParent: true });
		expect(row!.addedViaConnectionId).not.toBeNull();
		expect(pullsRepo(row!)).toBe("upstream/lib");
	});
});

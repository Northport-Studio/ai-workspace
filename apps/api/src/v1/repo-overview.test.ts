/**
 * What a repository's overview page reads. Its open issues, against a stand-in GitHub: pull requests (which GitHub
 * lists among the issues) are left out, labels come along, and without a GitHub connection the list says it is
 * unavailable. Its pushes to the default branch: read from the remote's branch whatever the workspace checked out.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RepoIssue } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let off = false;
const github = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		if (url.pathname !== "/repos/northport/hearth/issues") return Response.json({ message: "Not Found" }, { status: 404 });
		if (off) return Response.json({ message: "Issues are disabled for this repo" }, { status: 410 });
		expect(url.searchParams.get("state")).toBe("open");
		return Response.json([
			{ number: 447, html_url: "https://github.test/issues/447", title: "Sidebar loses fold state", user: { login: "maja" }, labels: [{ name: "bug", color: "d73a4a" }], updated_at: "2026-11-02T10:00:00Z" },
			{ number: 446, html_url: "https://github.test/pull/446", title: "Combine Projects and Resources", user: { login: "alex" }, labels: [], updated_at: "2026-11-02T09:00:00Z", pull_request: { url: "x" } },
			{ number: 431, html_url: "https://github.test/issues/431", title: "Terminal drops input", user: null, labels: ["enhancement"], updated_at: "2026-11-01T09:00:00Z" },
		]);
	},
});

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;
let token: string | null = "ghp_alex";
const logged: unknown[] = [];
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

beforeAll(async () => {
	t = await createTestApp({ GITHUB_API_URL: `http://127.0.0.1:${github.port}` });
	const { db, githubUsers, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git", defaultBranch: "main" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });
	githubUsers.token = (async () => token) as never;
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: unknown) => {
		if (method === "git.log") logged.push(params);
		return { commits: [] };
	}) as never;
});

afterAll(async () => {
	await github.stop(true);
	await t?.close();
});

describe("GET /v1/workspaces/{ws}/repos/{id}/issues", () => {
	test("lists the open issues without the pull requests", async () => {
		const res = await alex.get(`/v1/workspaces/${wsId}/repos/${repoId}/issues`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { issues: RepoIssue[]; unavailable?: boolean };
		expect(body.unavailable).toBeUndefined();
		expect(body.issues.map((issue) => issue.number)).toEqual([447, 431]);
		expect(body.issues[0]).toMatchObject({ title: "Sidebar loses fold state", author: "maja", labels: [{ name: "bug", color: "d73a4a" }] });
		expect(body.issues[1]).toMatchObject({ author: null, labels: [{ name: "enhancement", color: "" }] });
	});

	test("says it is unavailable without a GitHub connection", async () => {
		token = null;
		const res = await alex.get(`/v1/workspaces/${wsId}/repos/${repoId}/issues`);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ issues: [], unavailable: true });
		token = "ghp_alex";
	});

	test("a repository with its issues turned off says they are unavailable", async () => {
		off = true;
		expect(await (await alex.get(`/v1/workspaces/${wsId}/repos/${repoId}/issues`)).json()).toEqual({ issues: [], unavailable: true });
		off = false;
	});

	test("a repository that is not in the workspace is not found", async () => {
		expect((await alex.get(`/v1/workspaces/${wsId}/repos/repo_nope/issues`)).status).toBe(404);
	});
});

describe("GET /v1/workspaces/{ws}/git/commits with ref", () => {
	test("reads the remote's branch, not what is checked out", async () => {
		logged.length = 0;
		expect((await alex.get(`/v1/workspaces/${wsId}/git/commits?scope=repo&repo=hearth&ref=main`)).status).toBe(200);
		expect((await alex.get(`/v1/workspaces/${wsId}/git/commits?scope=repo&repo=hearth`)).status).toBe(200);
		expect(logged.map((params) => (params as { range?: string }).range)).toEqual(["origin/main", undefined]);
	});

	test("refuses a ref that is not a branch name", async () => {
		expect((await alex.get(`/v1/workspaces/${wsId}/git/commits?scope=repo&repo=hearth&ref=main..evil`)).status).toBe(400);
		expect((await alex.get(`/v1/workspaces/${wsId}/git/commits?scope=repo&repo=hearth&ref=-x`)).status).toBe(400);
	});
});

/**
 * A goal's base branch against a stand-in GitHub: `yard goal project add` makes it on the remote when missing, from the
 * branch the workspace reads; the project's worktree bases on it, and its pull request targets it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { container, containerRepo, githubInstallation, goal, repo, runner, workspace, workspaceRepo } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { ensureBranch } from "../github/pulls.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

const branches = new Map([["main", "abc1234"]]);
const made: { ref: string; sha: string }[] = [];
const pulls: { head: string; base: string }[] = [];
const github = Bun.serve({
	port: 0,
	async fetch(req) {
		const path = new URL(req.url).pathname;
		const ref = path.match(/^\/repos\/northport\/hearth\/git\/ref\/heads\/(.+)$/)?.[1];
		if (ref) return branches.has(ref) ? Response.json({ object: { sha: branches.get(ref) } }) : Response.json({ message: "Not Found" }, { status: 404 });
		if (req.method === "POST" && path === "/repos/northport/hearth/git/refs") {
			const body = (await req.json()) as { ref: string; sha: string };
			made.push(body);
			branches.set(body.ref.replace("refs/heads/", ""), body.sha);
			return Response.json({ ref: body.ref }, { status: 201 });
		}
		if (req.method === "POST" && path === "/repos/northport/hearth/pulls") {
			const body = (await req.json()) as { head: string; base: string };
			pulls.push({ head: body.head, base: body.base });
			return Response.json({ number: 7, html_url: "https://github.test/pull/7", title: "t", state: "open", draft: false, node_id: "n" }, { status: 201 });
		}
		return Response.json([], { status: path.includes("/pulls") ? 200 : 404 });
	},
});

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;

beforeAll(async () => {
	t = await createTestApp({ GITHUB_API_URL: `http://127.0.0.1:${github.port}` });
	const { db, links, rooms, agents, githubUsers } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.46.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git", defaultBranch: "main" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });
	links.isOnline = () => true;
	links.version = () => "0.46.0";
	links.capabilities = () => caps;
	links.call = (async (_r: string, method: string) => (method === "git.log" ? { commits: [] } : { ok: true })) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	const doc = new Y.Doc();
	rooms.read = (async (_d: string, _r: string, read: (d: Y.Doc) => unknown) => read(doc)) as never;
	rooms.edit = (async (_d: string, _r: string, change: (d: Y.Doc) => unknown) => change(doc)) as never;
	t.deps.repos.sync = (async () => {}) as never;
	t.deps.containers.refresh = (async (row: unknown) => row) as never;
	githubUsers.token = (async () => "ghp_alex") as never;
	// `yard goal project add` makes the branch with the org's installation, never as the person (`ensureBaseBranches`).
	await db.insert(githubInstallation).values({ orgId, installationId: 7, accountLogin: "northport" });
	Object.defineProperty(t.deps.github, "configured", { get: () => true });
	t.deps.github.installationToken = (async () => "ghs_installation") as never;
	githubUsers.actor = (async () => ({ token: "ghp_alex", author: { name: "Alex Kim", email: "alex@northport.dev" } })) as never;
}, 60_000);
afterAll(async () => {
	await t.close();
	github.stop(true);
});

describe("a goal's base branch", () => {
	test("ensureBranch makes a missing branch once, from the given one, and leaves one that is there", async () => {
		expect(await ensureBranch(t.deps.env, "t", "northport/hearth", "release/one", "main")).toBe(true);
		expect(made.at(-1)).toEqual({ ref: "refs/heads/release/one", sha: "abc1234" });
		const count = made.length;
		expect(await ensureBranch(t.deps.env, "t", "northport/hearth", "release/one", "main")).toBe(false);
		expect(made).toHaveLength(count);
	}, 30_000);

	test("a project of the goal makes the base branch on the remote, works from it, and its pull request targets it", async () => {
		const [g] = await t.deps.db.insert(goal).values({ workspaceId: wsId, slug: "discord", title: "Discord", statement: "Build it", createdBy: alex.id, repos: [{ repoId, branch: "goal/discord" }] }).returning();
		const project = await t.deps.chats.goals.addProject(g!, alex.id, { title: "Foundation", plan: "# Foundation\n\n## Acceptance criteria\n\n- [ ] It works\n" });
		expect(made.at(-1)).toEqual({ ref: "refs/heads/goal/discord", sha: "abc1234" });
		expect(project).toMatchObject({ goalId: g!.id, goalPosition: 0, flow: "spec", unstarted: true });
		const [link] = await t.deps.db.select().from(containerRepo).where(eq(containerRepo.containerId, project.id));
		expect(link).toMatchObject({ base: "origin/goal/discord", mode: "worktree" });

		await t.deps.db.update(containerRepo).set({ stats: { additions: 1, deletions: 0, commits: 1, dirty: 0, pushed: true, unpushed: 0 } }).where(eq(containerRepo.containerId, project.id));
		await t.deps.db.update(container).set({ status: "done", agentState: "idle" }).where(eq(container.id, project.id));
		await t.deps.containers.openPrs((await t.deps.containers.byId(project.id))!, { id: alex.id, name: "Alex Kim", email: "alex@northport.dev" }, { allowOpenCriteria: true });
		expect(pulls).toEqual([{ head: link!.branch, base: "goal/discord" }]);
	}, 30_000);
});

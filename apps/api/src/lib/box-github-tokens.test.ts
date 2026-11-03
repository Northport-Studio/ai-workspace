/**
 * What a box asks Yard to do on GitHub runs with the organization's installation token, never with the person's own:
 * the git command runs in the box, where every process shares one uid, and an agent steered by what it read may be the
 * one asking. A person who has connected GitHub calls `yard worktree fetch`, `yard worktree add`, `yard project create`
 * and `yard goal project add`; every token that reaches the runner or GitHub is recorded.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, containerRepo, githubInstallation, goal, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";

const OWN = "ghp_the_person_own_token";
const READ = "ghs_installation_read";
const WRITE = "ghs_installation_write";
const CLONE_URL = "https://github.com/northport/hearth.git";
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

/** Every token sent: in `auth` of a runner call, or as a header to the stand-in GitHub. */
const sent: { where: string; token: string; url?: string }[] = [];
const branches = new Map([["main", "abc1234"]]);
const github = Bun.serve({
	port: 0,
	async fetch(req) {
		const token = req.headers.get("authorization")?.replace(/^(token|Bearer) /i, "") ?? "";
		const path = new URL(req.url).pathname;
		sent.push({ where: `github ${req.method} ${path}`, token });
		const ref = path.match(/^\/repos\/northport\/hearth\/git\/ref\/heads\/(.+)$/)?.[1];
		if (ref) return branches.has(ref) ? Response.json({ object: { sha: branches.get(ref) } }) : Response.json({ message: "Not Found" }, { status: 404 });
		if (req.method === "POST" && path === "/repos/northport/hearth/git/refs") {
			const body = (await req.json()) as { ref: string; sha: string };
			branches.set(body.ref.replace("refs/heads/", ""), body.sha);
			return Response.json({ ref: body.ref }, { status: 201 });
		}
		return Response.json({ message: "Not Found" }, { status: 404 });
	},
});

let t: TestApp;
let alex: TestUser;
let wsId: string;
let runnerId: string;
let repoId: string;
let cli: BoxCli;

function call(container: string | null, request: Record<string, unknown>): Promise<unknown> {
	t.deps.terminals.add({ id: "term-1", workspaceId: wsId, container, runnerId, title: "test", userId: alex.id, shared: false });
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container, kind: "terminal", ref: "term-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	return (cli as any).run(runnerId, { workspaceId: wsId, container, session, request: BoxCliOp.parse(request) });
}

/** Waits for the background work a box op leaves running (a project's set-up, a clone). */
const settle = async () => {
	for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 25));
};

beforeAll(async () => {
	t = await createTestApp({ GITHUB_API_URL: `http://127.0.0.1:${github.port}` });
	const { db, links, githubUsers, github: app, agents } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.46.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: CLONE_URL, defaultBranch: "main" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });
	await db.insert(githubInstallation).values({ orgId, installationId: 7, accountLogin: "northport" });
	const [menu] = await db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id }).returning();
	await db.insert(containerRepo).values({ containerId: menu!.id, repoId, mode: "worktree", branch: "ctr/menu", base: "origin/main" });

	// Alex has connected GitHub: the token a person-run action would use.
	githubUsers.token = (async () => OWN) as never;
	githubUsers.actor = (async () => ({ token: OWN, author: { name: "Alex Kim", email: "alex@northport.dev" } })) as never;
	Object.defineProperty(app, "configured", { get: () => true });
	app.installationToken = (async (_id: number, scope: { permissions: { contents?: string } }) => (scope.permissions.contents === "write" ? WRITE : READ)) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	links.isOnline = () => true;
	links.version = () => "0.46.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { auth?: { token?: string; url?: string } }) => {
		if (params?.auth?.token) sent.push({ where: `runner ${method}`, token: params.auth.token, url: params.auth.url });
		if (method === "repo.ensure") return { defaultBranch: "main", head: "1111111" };
		if (method === "repo.branches") return { branches: ["main"], current: "main", details: [] };
		if (method === "git.log") return { commits: [] };
		return { ok: true };
	}) as never;
	cli = new BoxCli(t.deps);
}, 60_000);
afterAll(async () => {
	await t.close();
	github.stop(true);
});

describe("box-initiated GitHub access uses the installation's token only", () => {
	test("yard worktree fetch: the installation's read token, sent with the stored URL", async () => {
		sent.length = 0;
		await call("menu", { op: "worktrees.fetch" });
		expect(sent).toEqual([{ where: "runner git.fetch", token: READ, url: CLONE_URL }]);
	});

	test("yard worktree add: the clone it brings up to date gets the installation's token", async () => {
		sent.length = 0;
		const [menu2] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu-two", title: "Menu two", instructions: "x", status: "ready", createdBy: alex.id }).returning();
		await call(menu2!.slug, { op: "worktrees.add", repo: "hearth" }).catch(() => {});
		await settle();
		expect(sent.length).toBeGreaterThan(0);
		expect(sent.every((s) => s.token === READ)).toBe(true);
	});

	test("yard project create: setting the project up reads GitHub with the installation's token", async () => {
		sent.length = 0;
		await call("menu", { op: "projects.create", title: "Follow-up", instructions: "Do the rest", repos: ["hearth"] });
		await settle();
		expect(sent.length).toBeGreaterThan(0);
		expect(sent.every((s) => s.token === READ)).toBe(true);
	});

	test("yard goal project add: a missing base branch is made with an installation token that may write that repository", async () => {
		sent.length = 0;
		await t.deps.db.insert(goal).values({ workspaceId: wsId, slug: "discord", title: "Discord", statement: "Build it", createdBy: alex.id, repos: [{ repoId, branch: "goal/discord" }] });
		await call(null, { op: "goal.project.add", goal: "discord", title: "Foundation", plan: "# Foundation\n\n- [ ] It works\n" });
		await settle();
		expect(branches.get("goal/discord")).toBe("abc1234");
		expect(sent.filter((s) => s.where.startsWith("github")).map((s) => s.token)).toEqual([WRITE, WRITE, WRITE]);
		expect(sent.every((s) => s.token !== OWN)).toBe(true);
	});

	test("yard goal project add without an installation for the repository says a person has to make the branch", async () => {
		await t.deps.db.delete(githubInstallation);
		await t.deps.db.update(goal).set({ repos: [{ repoId, branch: "goal/voice" }] }).where(eq(goal.slug, "discord"));
		const failure = await call(null, { op: "goal.project.add", goal: "discord", title: "Voice", plan: "# Voice\n\n- [ ] It works\n" }).then(
			() => null,
			(err: { code: string }) => err.code,
		);
		expect(failure).toBe("github_needs_person");
		expect(branches.has("goal/voice")).toBe(false);
	});
});

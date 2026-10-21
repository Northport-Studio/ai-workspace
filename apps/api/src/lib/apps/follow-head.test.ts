/**
 * A workspace's own apps follow its copy of their repository (docs/hosting.md, "Apps of the workspace"): a fetch that
 * moves the head restarts the apps that run, in dependency order, and leaves databases and stopped apps alone.
 */
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { appConfig, hostedInstance, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev");
	orgId = (await body(await alex.post("/v1/orgs", { name: "Northport" }))).id;
});
afterAll(() => t.close());

test("a new head restarts the workspace's running apps of that repository, what they depend on first", async () => {
	const db = t.deps.db;
	const runnerId = (await body(await alex.post(`/v1/orgs/${orgId}/runners`, { name: "apps" }))).runner.id as string;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "site", name: "Site", status: "ready", appsRunnerId: runnerId, createdBy: alex.id }).returning();
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: ws!.id, repoId: rp!.id, status: "ready" });
	const service = (start: string, port: number, extra: Record<string, unknown> = {}) => ({ kind: "service", start, ports: [{ name: "http", port, protocol: "http", public: true }], ...extra });
	const specs: Record<string, unknown> = {
		web: service("bun run dev", 5173, { dependsOn: ["api"] }),
		api: service("bun src/index.ts", 8787, { dependsOn: ["db"], databases: [{ app: "db", env: "DATABASE_URL" }] }),
		db: { kind: "database", engine: "postgres" },
		worker: service("bun run worker", 4000),
	};
	for (const [name, spec] of Object.entries(specs)) await db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: ws!.id, repoId: rp!.id, name, spec: spec as never });
	const states = { web: "running", api: "error", db: "running", worker: "stopped" } as const;
	for (const [name, state] of Object.entries(states)) await db.insert(hostedInstance).values({ containerId: null, workspaceId: ws!.id, repoId: rp!.id, appName: name, runnerId, subdomain: `${name}-site`, state, startedBy: alex.id });

	const started: { target: unknown; actor: unknown; options: unknown }[] = [];
	const start = spyOn(t.deps.apps, "start").mockImplementation(async (_owner, target, actor, options) => {
		started.push({ target, actor, options });
		return null as never;
	});
	try {
		await t.deps.apps.followHead(ws!.id, rp!.id);
	} finally {
		start.mockRestore();
	}
	expect(started).toEqual([
		{ target: { repo: "atlas", name: "api" }, actor: { id: alex.id }, options: { restart: true } },
		{ target: { repo: "atlas", name: "web" }, actor: { id: alex.id }, options: { restart: true } },
	]);
});

test("a fetch that moves the head is what triggers it", async () => {
	const follow = spyOn(t.deps.apps, "followHead").mockImplementation(async () => {});
	try {
		for (const hook of t.deps.repos.headChanged) hook({ id: "ws_x", orgId, runnerId: null }, { id: "rep_x" } as never, "abc");
		expect(follow).toHaveBeenCalledWith("ws_x", "rep_x");
	} finally {
		follow.mockRestore();
	}
});

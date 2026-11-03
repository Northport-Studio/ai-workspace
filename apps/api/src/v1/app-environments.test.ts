/**
 * App environments (docs/hosting.md, Environments): named sets of a workspace's apps with no project behind them. The
 * runner is a stand-in that records what it is asked: which branch is packed, the network, the volumes and the hosts.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { RequestError } from "@yard/shared";
import { eq } from "drizzle-orm";
import { appConfig, appEnv, appEnvironment, appEnvironmentSource, hostedDbCredential, hostedInstance, publicHost, repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let bea: TestUser;
let orgId: string;
let runnerId: string;
let wsId: string;
let repoId: string;
const calls: { method: string; params: Record<string, unknown> }[] = [];
let branches: Record<string, string> = {};
let version = "0.49.0";
const restore: { mockRestore(): void }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev");
	bea = await t.signUp("bea@elsewhere.dev");
	orgId = (await body(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	await body(await bea.post("/v1/orgs", { name: "Elsewhere" }));
	runnerId = (await body(await alex.post(`/v1/orgs/${orgId}/runners`, { name: "apps" }))).runner.id as string;
	const db = t.deps.db;
	await db.update(runner).set({ hostingEnabled: true }).where(eq(runner.id, runnerId));
	const [ws] = await db.insert(workspace).values({ orgId, slug: "site", name: "Site", status: "ready", runnerId, appsRunnerId: runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	repoId = rp!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready" });
	await db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: wsId, repoId, name: "web", spec: { kind: "service", workdir: "web", start: "bun run start", ports: [{ name: "http", port: 3000, protocol: "http", public: true }], databases: [{ app: "db", env: "DATABASE_URL" }], env: { LOG_LEVEL: "info" } } as never });
	await db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: wsId, repoId, name: "db", spec: { kind: "database", engine: "postgres" } as never });

	const { links, hosting } = t.deps;
	restore.push(
		spyOn(links, "isOnline").mockImplementation(() => true),
		spyOn(links, "version").mockImplementation(() => version),
		spyOn(hosting, "supported").mockImplementation(() => true),
		spyOn(hosting, "canHost").mockImplementation(() => true),
		spyOn(hosting, "state").mockImplementation(() => ({ docker: true, proxy: "up" }) as never),
		spyOn(hosting, "usableDomains").mockImplementation(async () => ["apps.example.com"]),
		spyOn(hosting, "usableDomain").mockImplementation(async () => "apps.example.com"),
		spyOn(hosting, "edgeDomain").mockImplementation(async () => null),
		spyOn(hosting, "scheduleEdgeSync").mockImplementation(() => {}),
		spyOn(links, "call").mockImplementation((async (_runner: string, method: string, params: Record<string, unknown>) => {
			calls.push({ method, params });
			if (method === "container.pathsExist") return { missing: [] };
			if (method === "container.sourceArchive") {
				if (params.branch && !branches[params.branch as string]) throw new RequestError(404, "branch_not_found", "gone");
				return { sha: `tree-${params.branch ?? "main"}`, size: 10 };
			}
			if (method === "repo.branches") return { branches: Object.keys(branches), current: "main", details: Object.entries(branches).map(([name, commit]) => ({ name, commit, date: "", subject: "" })) };
			if (method === "app.start" || method === "app.restart") return { state: "running", error: null, sourceSha: (params.source as { sha: string } | null)?.sha ?? null };
			return {};
		}) as never),
	);
});
afterEach(() => {
	calls.length = 0;
});
afterAll(async () => {
	for (const r of restore) r.mockRestore();
	await t.close();
});

const base = () => `/v1/workspaces/${wsId}/app-environments`;
const startedOf = (method = "app.start") => calls.filter((c) => c.method === method).map((c) => c.params as { app: { name: string; containerId: string }; network: string; hosts: { host: string }[]; volumes: { volume: string }[]; source: { sha: string } | null; env: Record<string, string> });

describe("app environments", () => {
	test("the workspace's own apps start as before: their own addresses, network and data", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/apps/start`, {});
		expect(res.status).toBe(200);
		const web = startedOf().find((s) => s.app.name === "web")!;
		expect(web.network).toBe(`yard-net-${wsId.replace(/_/g, "-")}`);
		expect(web.hosts.map((h) => h.host)).toEqual(["web-site.apps.example.com"]);
		expect(calls.find((c) => c.method === "container.sourceArchive")!.params.branch).toBeUndefined();
	});

	test("a member makes Staging without a project: its apps start from the base branch under addresses of their own", async () => {
		const res = await alex.post(base(), { name: "Staging", start: true });
		expect(res.status).toBe(201);
		const made = await body(res);
		expect(made).toMatchObject({ name: "Staging", slug: "staging", sources: [{ repo: "atlas", branch: null, baseBranch: "main", gone: false }], running: 2, total: 2 });
		const web = startedOf().find((s) => s.app.name === "web")!;
		const db = startedOf().find((s) => s.app.name === "db")!;
		expect(web.hosts.map((h) => h.host)).toEqual(["web-staging-site.apps.example.com"]);
		expect(web.network).toBe(`yard-net-${made.id.replace(/_/g, "-")}`);
		expect(db.volumes[0]!.volume).toContain(made.id);
		expect(calls.find((c) => c.method === "container.sourceArchive")!.params.branch).toBeUndefined();

		// Two copies of each app, side by side, each with database credentials of its own.
		const instances = await t.deps.db.select().from(hostedInstance).where(eq(hostedInstance.workspaceId, wsId));
		expect(instances.map((i) => `${i.appName}:${i.environmentId ? "staging" : "own"}`).sort()).toEqual(["db:own", "db:staging", "web:own", "web:staging"]);
		const creds = await t.deps.db.select().from(hostedDbCredential).where(eq(hostedDbCredential.repoId, repoId));
		expect(creds.map((c) => (c.environmentId ? "staging" : "own")).sort()).toEqual(["own", "staging"]);

		// The workspace's own list leaves the environment's instances out; the sidebar counts both.
		const own = await body(await alex.get(`/v1/workspaces/${wsId}/apps/view`));
		expect(own.apps.find((a: { name: string }) => a.name === "web").instance.urls[0].url).toBe("https://web-site.apps.example.com");
		expect((await body(await alex.get(`/v1/workspaces/${wsId}/apps/running`))).running).toBe(4);
		const view = await body(await alex.get(`${base()}/staging/view`));
		expect(view.environment.slug).toBe("staging");
		expect(view.apps.find((a: { name: string }) => a.name === "web").instance.urls[0].url).toBe("https://web-staging-site.apps.example.com");
	});

	test("an environment on another branch packs that branch's head; moving the branch restarts its running apps", async () => {
		branches = { main: "c-main", "feat/checkout": "c1" };
		const made = await body(await alex.post(base(), { name: "Checkout", sources: [{ repo: "atlas", branch: "feat/checkout" }] }));
		expect(made.sources[0]).toMatchObject({ branch: "feat/checkout", gone: false });
		const started = await alex.post(`${base()}/${made.slug}/apps/atlas/web/start`, {});
		expect(started.status).toBe(200);
		const packs = calls.filter((c) => c.method === "container.sourceArchive");
		expect(packs.length).toBeGreaterThan(0);
		expect(packs.every((p) => p.params.branch === "feat/checkout" && p.params.slug === null)).toBe(true);
		expect(calls.find((c) => c.method === "container.pathsExist")!.params.branch).toBe("feat/checkout");
		const [src] = await t.deps.db.select().from(appEnvironmentSource).where(eq(appEnvironmentSource.environmentId, made.id));
		expect(src!.headSha).toBe("c1");

		// A fetch that leaves the branch where it was changes nothing; one that moves it restarts the web app only.
		calls.length = 0;
		await t.deps.apps.followBranches(wsId, repoId);
		expect(startedOf("app.restart")).toEqual([]);
		branches["feat/checkout"] = "c2";
		await t.deps.apps.followBranches(wsId, repoId);
		expect(startedOf("app.restart").map((s) => `${s.app.name}@${s.app.containerId}`)).toEqual([`web@${made.id}`]);

		// Gone from the remote: the apps keep what they have, and the environment says so.
		calls.length = 0;
		delete branches["feat/checkout"];
		await t.deps.apps.followBranches(wsId, repoId);
		expect(startedOf("app.restart")).toEqual([]);
		expect((await body(await alex.get(`${base()}/${made.slug}/view`))).environment.sources[0].gone).toBe(true);
		const again = await alex.post(`${base()}/${made.slug}/apps/atlas/web/restart`, {});
		expect(again.status).toBe(409);
		expect((await body(again)).code).toBe("branch_gone");

		// Another branch: the running app restarts on it.
		branches.release = "r1";
		calls.length = 0;
		const patched = await alex.patch(`${base()}/${made.slug}`, { sources: [{ repo: "atlas", branch: "release" }] });
		expect((await body(patched)).sources[0]).toMatchObject({ branch: "release", gone: false });
		expect(startedOf("app.restart").map((s) => s.app.name)).toEqual(["web"]);
		expect(calls.filter((c) => c.method === "container.sourceArchive").every((p) => p.params.branch === "release")).toBe(true);
	});

	test("the base branch of the workspace moving restarts environments on the base branch, not those on a branch", async () => {
		const started: string[] = [];
		const spy = spyOn(t.deps.apps, "start").mockImplementation((async (owner: { environment?: { slug: string } | null }, target: { name: string }) => {
			started.push(`${owner.environment?.slug ?? "own"}/${target.name}`);
			return null as never;
		}) as never);
		try {
			await t.deps.apps.followHead(wsId, repoId);
		} finally {
			spy.mockRestore();
		}
		expect(started.sort()).toEqual(["own/web", "staging/web"]);
	});

	test("env values of an environment win over the workspace's for its apps only", async () => {
		expect((await alex.put(`/v1/workspaces/${wsId}/apps/env`, { entries: [{ repo: null, app: null, name: "LOG_LEVEL", value: "warn", secret: false }] })).status).toBe(200);
		expect((await alex.put(`${base()}/staging/apps/atlas/web/env/LOG_LEVEL`, { value: "debug", secret: false })).status).toBe(200);
		const env = (await body(await alex.get(`${base()}/staging/apps/atlas/web/env`))).vars.find((v: { name: string }) => v.name === "LOG_LEVEL");
		expect(env).toMatchObject({ value: "debug", source: { kind: "row", layer: "environment" } });
		const own = (await body(await alex.get(`/v1/workspaces/${wsId}/apps/atlas/web/env`))).vars.find((v: { name: string }) => v.name === "LOG_LEVEL");
		expect(own).toMatchObject({ value: "warn", source: { kind: "row", layer: "workspace" } });
		expect((await body(await alex.get(`${base()}/staging/env`))).entries.map((e: { name: string }) => e.name)).toEqual(["LOG_LEVEL"]);
		expect((await body(await alex.get(`/v1/workspaces/${wsId}/apps/env`))).entries.map((e: { value: string }) => e.value)).toEqual(["warn"]);
	});

	test("names: a taken slug is 409, a bad branch is 400 before any runner call, the 11th is too many", async () => {
		const taken = await alex.post(base(), { name: "staging" });
		expect(taken.status).toBe(409);
		expect((await body(taken)).code).toBe("slug_taken");
		calls.length = 0;
		for (const branch of ["--upload-pack=touch /tmp/x", "a..b", "a b", "x~1"]) {
			const bad = await alex.post(base(), { name: "Bad", sources: [{ repo: "atlas", branch }] });
			expect(bad.status).toBe(400);
		}
		expect((await alex.patch(`${base()}/staging`, { sources: [{ repo: "atlas", branch: "-x" }] })).status).toBe(400);
		expect(calls).toEqual([]);
		expect((await alex.post(base(), { name: "Nope", sources: [{ repo: "nope", branch: null }] })).status).toBe(400);
		const have = (await body(await alex.get(base()))).environments.length;
		for (let i = have; i < 10; i++) expect((await alex.post(base(), { name: `Env ${i}` })).status).toBe(201);
		const over = await alex.post(base(), { name: "Eleven" });
		expect(over.status).toBe(409);
		expect((await body(over)).code).toBe("too_many_environments");
		for (const e of (await body(await alex.get(base()))).environments.filter((x: { slug: string }) => x.slug.startsWith("env-"))) expect((await alex.delete(`${base()}/${e.slug}`)).status).toBe(200);
	});

	test("someone of another organization finds nothing", async () => {
		for (const res of [await bea.get(base()), await bea.get(`${base()}/staging/view`), await bea.post(base(), { name: "Mine" }), await bea.delete(`${base()}/staging`), await bea.post(`${base()}/staging/apps/start`, {})]) expect(res.status).toBe(404);
		const [env] = await t.deps.db.select().from(appEnvironment).where(eq(appEnvironment.slug, "staging"));
		expect(env).toBeTruthy();
	});

	test("an older runner cannot pack another branch than the base", async () => {
		version = "0.48.0";
		try {
			const res = await alex.post(`${base()}/checkout/apps/atlas/web/restart`, {});
			expect(res.status).toBe(409);
			expect((await body(res)).code).toBe("hosting_unavailable");
			expect((await body(await alex.get(`${base()}/checkout/view`))).blocked).toContain("0.49.0");
			// The same runner still runs an environment on the base branch.
			expect((await alex.post(`${base()}/staging/apps/atlas/web/restart`, {})).status).toBe(200);
		} finally {
			version = "0.49.0";
		}
	});

	test("deleting an environment takes its apps, data, env and network down and leaves the workspace's own alone", async () => {
		const [env] = await t.deps.db.select().from(appEnvironment).where(eq(appEnvironment.slug, "staging"));
		const res = await alex.delete(`${base()}/staging`);
		expect(res.status).toBe(200);
		const resets = calls.filter((c) => c.method === "app.reset");
		expect(resets.length).toBe(2);
		expect(resets.every((r) => r.params.keepData === false)).toBe(true);
		expect(resets.flatMap((r) => r.params.volumes as string[]).every((v) => v.includes(env!.id))).toBe(true);
		expect(calls.find((c) => c.method === "app.network.remove")!.params.network).toBe(`yard-net-${env!.id.replace(/_/g, "-")}`);
		const db = t.deps.db;
		expect(await db.select().from(hostedInstance).where(eq(hostedInstance.environmentId, env!.id))).toEqual([]);
		expect(await db.select().from(hostedDbCredential).where(eq(hostedDbCredential.environmentId, env!.id))).toEqual([]);
		expect(await db.select().from(publicHost).where(eq(publicHost.environmentId, env!.id))).toEqual([]);
		expect(await db.select().from(appEnv).where(eq(appEnv.environmentId, env!.id))).toEqual([]);
		expect(await db.select().from(appEnvironment).where(eq(appEnvironment.id, env!.id))).toEqual([]);
		// The workspace's own apps and their database are still there.
		const own = await db.select().from(hostedInstance).where(eq(hostedInstance.workspaceId, wsId));
		expect(own.filter((i) => !i.environmentId).map((i) => i.appName).sort()).toEqual(["db", "web"]);
		expect((await db.select().from(hostedDbCredential).where(eq(hostedDbCredential.workspaceId, wsId))).filter((c) => !c.environmentId)).toHaveLength(1);
		expect((await alex.get(`${base()}/staging/view`)).status).toBe(404);
	});
});

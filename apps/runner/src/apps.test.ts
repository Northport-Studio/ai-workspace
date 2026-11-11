/**
 * Apps in projects (docs/hosting.md), through the real API and a real runner,
 * with a stand-in hosting runner on the runner link (another runner of the
 * org, with hosting on and its domain verified): config layers across projects,
 * "not on this branch", the source packed from a worktree, env precedence,
 * secrets, reset and data, tickets for team apps, the project's lifecycle,
 * and the `yard app` commands from a box.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Container, ProjectApps, WorkspaceApps, WorkspaceAppsSettings } from "@yard/shared/contract";
import { type HostedAppRequest, LINK_PROTOCOL_VERSION, LinkMessage } from "@yard/shared/protocol";
import { type FakeGithub, type FakeS3, startFakeGithub, startFakeS3 } from "@yard/shared/testing";
import type { BoxSpec } from "./box/driver.ts";
import { loadDevice } from "./device.ts";
import { hostExec } from "./exec.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const DOMAIN = "preview.northport.dev";

/** A runner with hosting that runs nothing: it records what it is asked and answers as a healthy one would. */
class FakeHostingRunner {
	calls: { method: string; params: any }[] = [];
	ws!: WebSocket;
	connected = false;
	private seq = 1;
	private pending = new Map<string, (v: any) => void>();
	built = new Map<string, string>();

	async connect(apiUrl: string, token: string) {
		const dir = mkdtempSync(join(tmpdir(), "yard-fake-hosting-"));
		const device = await loadDevice(dir, hostExec, { machineId: "hosting-box", hostname: "hosting-box" });
		this.ws = new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws/runner`, { headers: { authorization: `Bearer ${token}` } } as never);
		const send = (m: unknown) => this.ws.send(JSON.stringify(m));
		const capabilities = { os: "linux", arch: "x64", hostname: "hosting-box", cpus: 2, memBytes: 2 ** 31, docker: "27.0", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } };
		this.ws.addEventListener("open", () => send({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: "0.30.0", capabilities, instance: "fake-hosting", device: device.info }));
		this.ws.addEventListener("message", async (event) => {
			const m = LinkMessage.parse(JSON.parse(String(event.data)));
			if (m.type === "challenge") send({ type: "proof", signature: await device.sign(m.nonce) });
			else if (m.type === "welcome") this.connected = true;
			else if (m.type === "ping") send({ type: "pong", t: m.t });
			else if (m.type === "rpc.res") this.pending.get(m.id)?.(m);
			else if (m.type === "rpc.req") {
				this.calls.push({ method: m.method, params: m.params });
				try {
					send({ type: "rpc.res", id: m.id, ok: true, result: this.answer(m.method, m.params as any) });
				} catch (err) {
					send({ type: "rpc.res", id: m.id, ok: false, error: { code: (err as { code?: string }).code ?? "refused", message: String((err as Error).message) } });
				}
			}
		});
	}

	private answer(method: string, p: any): unknown {
		const status = (state: string) => ({ instanceId: p.instanceId, state, error: null, sourceSha: p.source?.sha ?? null });
		switch (method) {
			case "hosting.configure":
				return { enabled: p.enabled, docker: true, proxy: p.enabled ? "up" : "off", ports: ["0.0.0.0:443"], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null };
			case "app.start":
			case "app.restart": {
				const rebuilt = this.built.get(p.instanceId) !== (p.source?.sha ?? "db");
				this.built.set(p.instanceId, p.source?.sha ?? "db");
				// The work goes on after the answer: "running" arrives as an event.
				setTimeout(() => this.emit("app.status", status("running")), 20);
				return method === "app.restart" ? { ...status("building"), rebuilt } : status("building");
			}
			case "app.stop":
			case "app.reset":
			case "app.network.remove":
				return { ok: true };
			case "app.status":
				return { instances: p.instanceIds.map((id: string) => ({ instanceId: id, state: "running", error: null, sourceSha: null })) };
			case "app.logs":
				return { lines: [{ seq: 1, t: Date.now(), stream: "build", text: "installing" }, { seq: 2, t: Date.now(), stream: "run", text: "listening on 3000" }].filter((l) => l.seq > p.since) };
			case "app.db.tables":
				return { tables: [{ schema: "public", name: "users", rows: 2 }] };
			case "app.db.rows":
				if (p.table !== "users") throw Object.assign(new Error("No table named that."), { code: "unknown_table" });
				return { columns: ["id", "email"], rows: [["1", "a@x.dev"]], truncated: false };
			case "app.db.query":
				if (/\b(insert|drop)\b/i.test(p.sql)) throw Object.assign(new Error("cannot execute in a read-only transaction"), { code: "refused" });
				return { columns: ["?column?"], rows: [["1"]], truncated: false };
		}
		throw new Error(`unexpected ${method}`);
	}

	emit(name: string, payload: unknown) {
		this.ws.send(JSON.stringify({ type: "event", name, payload }));
	}

	/** Calls the API over the link, as hosting's forward-auth does. */
	call(method: string, params: unknown): Promise<any> {
		const id = `f${this.seq++}`;
		return new Promise((resolve) => {
			this.pending.set(id, resolve);
			this.ws.send(JSON.stringify({ type: "rpc.req", id, method, params }));
		});
	}

	last(method: string): any {
		return this.calls.filter((c) => c.method === method).at(-1)?.params;
	}
}

let gh: FakeGithub;
let s3: FakeS3;
let stack: TestStack;
let alex: Person;
let hannah: Person;
let mallory: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let projectA: Container;
let projectB: Container;
let hostingRunnerId: string;
const hosting = new FakeHostingRunner();
const events: { channel: string; name: string; payload: any }[] = [];
const releases: (() => void)[] = [];

const apps = (p: Container, who = alex) => who.json<ProjectApps>(`/v1/containers/${p.id}/apps`);
const app = async (p: Container, name: string) => (await apps(p)).apps.find((a) => a.name === name);
const post = (p: Container, path: string, json: unknown = {}, who = alex) => who.request(`/v1/containers/${p.id}/apps/${path}`, { method: "POST", json });

beforeAll(async () => {
	gh = startFakeGithub();
	s3 = startFakeS3("northport-files");
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	await alex.json(`/v1/orgs/${orgId}/storage`, { method: "PUT", json: { kind: "r2", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev");
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	const atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	projectA = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Bulk select", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	projectB = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Dark mode", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${projectA.id}`)).status === "draft" && (await alex.json<Container>(`/v1/containers/${projectB.id}`)).status === "draft", 30_000, "the drafts");
	projectA = await alex.json<Container>(`/v1/containers/${projectA.id}`);
	projectB = await alex.json<Container>(`/v1/containers/${projectB.id}`);
	// Project A's branch has the web app's folder, uncommitted; B's does not.
	const home = runner.test.runner.account(wsId).home;
	mkdirSync(join(home, projectA.slug, "atlas", "web"), { recursive: true });
	writeFileSync(join(home, projectA.slug, "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 }) // uncommitted\n");

	// Another runner of the org hosts the apps: hosting on, hosting-only, its domain verified by its TXT record.
	const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "preview-01" } });
	const settings = await alex.json<{ domain: { status: string; records: { type: string; value: string | null }[] } }>(`/v1/orgs/${orgId}/runners/${created.runner.id}/hosting`, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: false } });
	expect(settings.domain.status).toBe("pending");
	const txt = settings.domain.records.find((r) => r.type === "TXT")!.value!;
	stack.api.deps.hosting.domains.resolveTxt = async (name) => (name === `_yard-verify.${DOMAIN}` ? [[txt]] : []);
	expect((await alex.json<{ domain: { status: string } }>(`/v1/orgs/${orgId}/runners/${created.runner.id}/hosting/verify`, { method: "POST", json: {} })).domain.status).toBe("verified");
	hostingRunnerId = created.runner.id;
	await hosting.connect(stack.url, created.token);
	await until(() => hosting.connected, 8000, "the hosting runner");
	for (const channel of [`ws:${wsId}`, `ctr:${projectA.id}`, `ctr:${projectB.id}`]) stack.api.deps.broker.subscribe(channel, { send: (text) => events.push({ channel, ...JSON.parse(text) }) });
}, 120_000);

afterAll(async () => {
	for (const release of releases) release();
	hosting.ws?.close();
	await stack?.stop();
	gh?.stop();
	s3?.stop();
});

const web = { kind: "service", workdir: "web", start: "bun server.ts", ports: [{ port: 3000 }], env: { FOO: "app", GREETING: "hello {{app.web.url}}" } };

describe("apps in projects", () => {
	test("a workspace app shows in every project; a branch without its folder cannot start it", async () => {
		const before = events.length;
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: web } });
		// Every project hears that configs changed, so its Apps tab reloads without a page reload.
		expect(events.slice(before).some((e) => e.channel === `ws:${wsId}` && e.name === "app.config")).toBe(true);
		expect(await app(projectA, "web")).toMatchObject({ source: "workspace", missing: [], instance: null });
		expect(await app(projectB, "web")).toMatchObject({ source: "workspace", missing: ["web"] });
		const refused = await post(projectB, "atlas/web/start");
		expect(refused.status).toBe(409);
		expect(((await refused.json()) as { code: string }).code).toBe("not_on_branch");
	});

	test("a project-layer app is its own until promoted; then every project sees it", async () => {
		await alex.json(`/v1/containers/${projectA.id}/apps/config/atlas/db`, { method: "PUT", json: { spec: { kind: "database", engine: "postgres" } } });
		expect(await app(projectA, "db")).toMatchObject({ source: "project" });
		expect(await app(projectB, "db")).toBeUndefined();
		await alex.json(`/v1/containers/${projectA.id}/apps/config/atlas/db/promote`, { method: "POST", json: {} });
		expect(await app(projectA, "db")).toMatchObject({ source: "workspace" });
		expect(await app(projectB, "db")).toMatchObject({ source: "workspace" });
		expect((await alex.request(`/v1/containers/${projectA.id}/apps/config/atlas/db`)).status).toBe(404);
		// The web app binds the database's URL.
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, databases: [{ app: "db", env: "DATABASE_URL" }], dependsOn: ["db"] } } });
	});

	test("start packs the worktree as it is now, starts the database first, and the URL is per app, project and repo", async () => {
		const res = await post(projectA, "atlas/web/start");
		expect(res.status).toBe(200);
		const starts = hosting.calls.filter((c) => c.method === "app.start").map((c) => c.params as HostedAppRequest);
		expect(starts.map((s) => s.app.name)).toEqual(["db", "web"]);
		const [db, w] = starts as [HostedAppRequest, HostedAppRequest];
		expect(db.source).toBeNull();
		expect(db.volumes[0]!.volume).toContain(`yard-vol-${projectA.id}-atlas-db`.toLowerCase());
		expect(w.hosts).toEqual([{ port: "web", host: `web-${projectA.slug}-atlas.${DOMAIN}`, visibility: "team", edge: false }]);
		const tarball = Bun.gunzipSync(new Uint8Array(await (await fetch(w.source!.url)).arrayBuffer()));
		expect(new TextDecoder().decode(tarball)).toContain("// uncommitted");
		expect(w.env.DATABASE_URL).toBe(`postgres://${db.db!.user}:${encodeURIComponent(db.db!.password)}@db-atlas:5432/${db.db!.database}`);
		expect(w.secretNames).toContain("DATABASE_URL");
		expect(w.env.GREETING).toBe(`hello https://web-${projectA.slug}-atlas.${DOMAIN}`);
		expect(w.env).toMatchObject({ PORT: "3000", HOST: "0.0.0.0", PUBLIC_URL: `https://web-${projectA.slug}-atlas.${DOMAIN}` });
		await until(async () => (await app(projectA, "web"))?.instance?.state === "running", 5000, "running");
		expect((await app(projectA, "web"))!.instance!.urls).toEqual([{ port: "web", url: `https://web-${projectA.slug}-atlas.${DOMAIN}`, visibility: "team", kind: "domain" }]);
		expect(events.some((e) => e.channel === `ctr:${projectA.id}` && e.name === "app.status" && e.payload.instance?.state === "running")).toBe(true);
		// The runner is told to wait for the database before it starts the web app.
		expect(db.after).toEqual([]);
		expect(w.after).toEqual([{ instanceId: (await app(projectA, "db"))!.instance!.id, name: "db" }]);
	});

	test("a release step is refused on static and database apps, and on a hosting runner that cannot run one", async () => {
		const bad = await alex.request(`/v1/workspaces/${wsId}/apps/atlas/site`, { method: "PUT", json: { spec: { kind: "static", build: "bun run build", publishDir: "dist", release: "bun run migrate", ports: [{ port: 8080 }] } } });
		expect(bad.status).toBe(400);
		expect(((await bad.json()) as { error: string }).error).toContain("release");
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, release: "bun run db:migrate" } } });
		const refused = await post(projectA, "atlas/web/restart");
		expect(refused.status).toBe(409);
		const body = (await refused.json()) as { code: string; error: string };
		expect(body.code).toBe("runner_too_old");
		expect(body.error).toContain("preview-01");
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, databases: [{ app: "db", env: "DATABASE_URL" }], dependsOn: ["db"] } } });
	});

	test("restart without changes sends the same source sha; a second public port gets its own host", async () => {
		const first = (hosting.last("app.start") as HostedAppRequest).source!.sha;
		await post(projectA, "atlas/web/restart");
		expect((hosting.last("app.restart") as HostedAppRequest).source!.sha).toBe(first);
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, ports: [{ name: "site", port: 3000 }, { name: "admin", port: 3001, visibility: "public" }] } } });
		await post(projectA, "atlas/web/restart");
		expect((hosting.last("app.restart") as HostedAppRequest).hosts).toEqual([
			{ port: "site", host: `web-site-${projectA.slug}-atlas.${DOMAIN}`, visibility: "team", edge: false },
			{ port: "admin", host: `web-admin-${projectA.slug}-atlas.${DOMAIN}`, visibility: "public", edge: false },
		]);
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: web } });
	});

	test("env: the project wins over the workspace, which wins over the app; secrets never come back", async () => {
		const envOf = async () => {
			await post(projectA, "atlas/web/restart");
			return (hosting.last("app.restart") as HostedAppRequest).env;
		};
		expect((await envOf()).FOO).toBe("app");
		await alex.json(`/v1/workspaces/${wsId}/apps/env`, { method: "PUT", json: { entries: [{ name: "FOO", value: "workspace" }, { name: "API_KEY", value: "sk-very-secret", secret: true }] } });
		await alex.json(`/v1/containers/${projectA.id}/apps/env`, { method: "PUT", json: { entries: [{ repo: "atlas", app: "web", name: "FOO", value: "project" }] } });
		const withProject = await envOf();
		expect(withProject.FOO).toBe("project");
		expect(withProject.API_KEY).toBe("sk-very-secret");
		expect((hosting.last("app.restart") as HostedAppRequest).secretNames).toContain("API_KEY");
		await alex.json(`/v1/containers/${projectA.id}/apps/env`, { method: "PUT", json: { entries: [] } });
		expect((await envOf()).FOO).toBe("workspace");
		const listed = await alex.request(`/v1/workspaces/${wsId}/apps/env`);
		const text = await listed.text();
		expect(text).not.toContain("sk-very-secret");
		expect(JSON.parse(text).entries).toContainEqual({ repo: null, app: null, name: "API_KEY", value: null, secret: true, set: true });
		// Sent back without a value, a secret keeps what is stored.
		await alex.json(`/v1/workspaces/${wsId}/apps/env`, { method: "PUT", json: { entries: [{ name: "FOO", value: "workspace" }, { name: "API_KEY", value: null, secret: true }] } });
		expect((await envOf()).API_KEY).toBe("sk-very-secret");
		// Whoever starts it, the env is the same.
		const byAlex = await envOf();
		await post(projectA, "atlas/web/restart", {}, hannah);
		expect((hosting.last("app.restart") as HostedAppRequest).env).toEqual(byAlex);
	});


	test("an app's own env: a link resolves to the sibling's hosted URL, what is missing is counted and said at start, and a value set on the app wins next time", async () => {
		const envUrl = `/v1/containers/${projectA.id}/apps/atlas/web/env`;
		type Resolved = { vars: { name: string; value: string | null; raw: string | null; secret: boolean; source: { kind: string; app: string | null; layer: string | null; scope: string | null }; status: string; detail: string | null }[]; issues: number };
		const one = (r: Resolved, name: string) => r.vars.find((v) => v.name === name);
		const original = (await app(projectA, "web"))!.spec;
		// A sibling API, and the web app pointing at it as internalize's does; a key nobody typed yet, as a confirmed proposal leaves it.
		mkdirSync(join(runner.test.runner.account(wsId).home, projectA.slug, "atlas", "api"), { recursive: true });
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/api`, { method: "PUT", json: { spec: { kind: "service", workdir: "api", start: "bun server.ts", ports: [{ name: "api", port: 4000 }], env: { APP_URL: "{{app.web.url}}" } } } });
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, databases: [{ app: "db", env: "DATABASE_URL" }], dependsOn: ["db"], env: { ...web.env, PUBLIC_API_URL: "{{app.api.url}}/api/v1", DOCS_URL: "{{app.docs.url}}" } } } });
		const repoId = (await app(projectA, "web"))!.repoId;
		const { appEnv: appEnvTable } = await import("../../api/src/db/schema/index.ts");
		await stack.api.deps.db.insert(appEnvTable).values({ scope: "workspace", orgId, workspaceId: wsId, repoId, appName: "web", name: "STRIPE_SECRET_KEY", value: null, secret: true });

		const apiUrl = `https://api-${projectA.slug}-atlas.${DOMAIN}`;
		const before = await alex.json<Resolved>(envUrl);
		expect(before.issues).toBe(2);
		// What needs attention comes first.
		expect(before.vars.slice(0, 2).map((v) => [v.name, v.status])).toEqual([["STRIPE_SECRET_KEY", "needs-value"], ["DOCS_URL", "broken-link"]]);
		expect(one(before, "PUBLIC_API_URL")).toEqual({ name: "PUBLIC_API_URL", value: `${apiUrl}/api/v1`, raw: "{{app.api.url}}/api/v1", secret: false, source: { kind: "link", app: "api", layer: null, scope: null }, status: "ok", detail: null });
		expect(one(before, "API_KEY")).toMatchObject({ value: null, secret: true, source: { kind: "row", layer: "workspace", scope: "all" }, status: "ok" });
		expect(one(before, "DATABASE_URL")).toMatchObject({ value: null, secret: true, source: { kind: "database", app: "db" } });
		expect(JSON.stringify(before)).not.toContain("sk-very-secret");
		expect((await app(projectA, "web"))!.envIssues).toBe(2);
		expect((await app(projectA, "api"))!.envIssues).toBe(0);

		// Started like that: not refused, the build and the app get the API's hosted URL, and the log's first line says what is missing.
		expect((await post(projectA, "atlas/web/restart")).status).toBe(200);
		const first = hosting.last("app.restart") as HostedAppRequest;
		expect(first.env.PUBLIC_API_URL).toBe(`${apiUrl}/api/v1`);
		expect(first.env.STRIPE_SECRET_KEY).toBeUndefined();
		// The missing values, and the note that a browser cannot use a team app's URL (`browserLinkNotes`).
		expect(first.notices).toEqual(["missing: DOCS_URL ({{app.docs.url}}: no app named docs), STRIPE_SECRET_KEY (needs a value)", expect.stringContaining("note: PUBLIC_API_URL points the browser at the team app api")]);

		// Set on the app, in the project: a row of that app's own. It wins over the workspace's at the next start.
		const set = await alex.json<Resolved>(`${envUrl}/STRIPE_SECRET_KEY`, { method: "PUT", json: { value: "sk_test_from_the_dialog", secret: true } });
		expect(one(set, "STRIPE_SECRET_KEY")).toMatchObject({ value: null, secret: true, source: { kind: "row", layer: "project", scope: "app" }, status: "ok" });
		expect(JSON.stringify(set)).not.toContain("sk_test_from_the_dialog");
		await alex.json<Resolved>(`${envUrl}/FOO`, { method: "PUT", json: { value: "from-the-dialog" } });
		const fixed = await alex.json<Resolved>(`${envUrl}/DOCS_URL`, { method: "PUT", json: { value: "{{app.api.url}}/docs" } });
		expect(fixed.issues).toBe(0);
		expect(one(fixed, "DOCS_URL")).toMatchObject({ value: `${apiUrl}/docs`, raw: "{{app.api.url}}/docs", source: { kind: "row", layer: "project", scope: "app" } });
		await post(projectA, "atlas/web/restart");
		const second = hosting.last("app.restart") as HostedAppRequest;
		expect(second.env).toMatchObject({ STRIPE_SECRET_KEY: "sk_test_from_the_dialog", FOO: "from-the-dialog", DOCS_URL: `${apiUrl}/docs` });
		expect(second.secretNames).toContain("STRIPE_SECRET_KEY");
		expect(second.notices).toEqual([expect.stringContaining("note: PUBLIC_API_URL points the browser at the team app api")]);
		// Project B does not get project A's values; the workspace's key is still missing there.
		expect((await alex.json<Resolved>(`/v1/containers/${projectB.id}/apps/atlas/web/env`)).issues).toBe(2);

		// Removed again: the app is back to what it inherits; a second removal has nothing to remove; a viewer of another org sees nothing.
		const back = await alex.json<Resolved>(`${envUrl}/FOO`, { method: "DELETE" });
		expect(one(back, "FOO")).toMatchObject({ value: "workspace", source: { kind: "row", layer: "workspace", scope: "all" } });
		const again = await alex.request(`${envUrl}/FOO`, { method: "DELETE" });
		expect([again.status, ((await again.json()) as { code: string }).code]).toEqual([404, "env_not_found"]);
		expect((await mallory.request(envUrl)).status).toBe(404);
		expect((await mallory.request(`${envUrl}/FOO`, { method: "PUT", json: { value: "x" } })).status).toBe(404);
		// A plain value needs one; a secret that is not stored cannot be "kept".
		expect((await alex.request(`${envUrl}/NEW_SECRET`, { method: "PUT", json: { value: null, secret: true } })).status).toBe(400);

		// As it was, for the tests below.
		for (const name of ["STRIPE_SECRET_KEY", "DOCS_URL"]) await alex.json(`${envUrl}/${name}`, { method: "DELETE" });
		await alex.json(`/v1/workspaces/${wsId}/apps/env`, { method: "PUT", json: { entries: [{ name: "FOO", value: "workspace" }, { name: "API_KEY", value: null, secret: true }] } });
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/api`, { method: "DELETE" });
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: original } });
	});
	test("logs and the data browser go through the hosting runner; writes are refused", async () => {
		expect((await alex.json<{ lines: { text: string }[] }>(`/v1/containers/${projectA.id}/apps/atlas/web/logs`)).lines.map((l) => l.text)).toEqual(["installing", "listening on 3000"]);
		const instanceId = (await app(projectA, "web"))!.instance!.id;
		hosting.emit("app.log", { instanceId, lines: [{ seq: 3, t: Date.now(), stream: "run", text: "GET /" }] });
		await until(() => events.some((e) => e.name === "app.log" && e.payload.lines[0]?.text === "GET /" && e.payload.name === "web"), 3000, "the live line");
		await until(async () => (await app(projectA, "db"))?.instance?.state === "running", 3000, "db running");
		expect((await alex.json(`/v1/containers/${projectA.id}/apps/atlas/db/db/tables`)).tables).toEqual([{ schema: "public", name: "users", rows: 2 }]);
		expect(hosting.last("app.db.tables").db.user).toBe("app");
		expect((await alex.json(`/v1/containers/${projectA.id}/apps/atlas/db/db/rows?table=users`)).rows).toEqual([["1", "a@x.dev"]]);
		expect((await alex.request(`/v1/containers/${projectA.id}/apps/atlas/db/db/rows?table=nope`)).status).toBe(400);
		const write = await alex.request(`/v1/containers/${projectA.id}/apps/atlas/db/db/query`, { method: "POST", json: { sql: "drop table users" } });
		expect(write.status).toBe(400);
		expect((await alex.request(`/v1/containers/${projectA.id}/apps/atlas/web/db/tables`)).status).toBe(400);
	});

	test("a team app opens with a ticket for people who can see the project, and nobody else", async () => {
		const url = `https://web-${projectA.slug}-atlas.${DOMAIN}/dashboard?x=1`;
		const ticket = await alex.json<{ redirect: string; ticket: string }>("/v1/hosted/auth/ticket", { json: { url } });
		expect(ticket.redirect).toStartWith(`https://web-${projectA.slug}-atlas.${DOMAIN}/__yard/auth?ticket=`);
		expect(decodeURIComponent(ticket.redirect)).toContain("next=/dashboard?x=1");
		const host = `web-${projectA.slug}-atlas.${DOMAIN}`;
		expect((await hosting.call("auth.check", { ticket: ticket.ticket, host })).result).toMatchObject({ ok: true });
		// The same ticket on a sibling's host, or tampered with, opens nothing.
		expect((await hosting.call("auth.check", { ticket: ticket.ticket, host: `db-${projectA.slug}-atlas.${DOMAIN}` })).result).toMatchObject({ ok: false });
		expect((await hosting.call("auth.check", { ticket: `${ticket.ticket}x`, host })).result).toMatchObject({ ok: false });
		expect((await mallory.request("/v1/hosted/auth/ticket", { method: "POST", json: { url } })).status).toBe(404);
	});

	test("the yard app commands work on the box's own project only", async () => {
		const sessions = stack.api.deps.boxSessions;
		const spec: BoxSpec = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), projectA.slug);
		releases.push(runner.test.runner.boxCli.hold(spec));
		mkdirSync(join(spec.runDir, "cli"), { recursive: true });
		// A terminal's session holds only while the terminal it names is open.
		stack.api.deps.terminals.add({ id: "trm_test", workspaceId: wsId, container: projectA.slug, runnerId: "", title: "test", userId: alex.id, shared: false });
		const session = sessions.issue({ userId: alex.id, workspaceId: wsId, container: projectA.slug, kind: "terminal", ref: "trm_test", ttlMs: 60_000 });
		let n = 0;
		const ask = async (request: unknown) => {
			const name = `a${++n}`;
			writeFileSync(join(spec.runDir, "cli", `${name}.json`), JSON.stringify({ session, request }));
			const result = join(spec.runDir, "cli", `${name}.result.json`);
			await until(() => existsSync(result), 30_000, name);
			return JSON.parse(readFileSync(result, "utf8"));
		};
		const ref = { repo: "atlas", name: "web" };
		expect(await ask({ op: "apps.list" })).toMatchObject({ ok: true, data: { apps: expect.arrayContaining([expect.objectContaining({ name: "web", instance: expect.objectContaining({ state: "running" }) })]) } });
		for (const op of ["apps.stop", "apps.start", "apps.restart"]) expect(await ask({ op, app: ref })).toMatchObject({ ok: true });
		expect(await ask({ op: "apps.logs", app: ref })).toMatchObject({ ok: true, data: { lines: [{ text: "installing" }, { text: "listening on 3000" }] } });
		expect(await ask({ op: "apps.db.tables", app: { repo: "atlas", name: "db" } })).toMatchObject({ ok: true, data: { tables: [{ name: "users" }] } });
		expect(await ask({ op: "apps.db.rows", app: { repo: "atlas", name: "db" }, table: "users" })).toMatchObject({ ok: true });
		expect(await ask({ op: "apps.db.query", app: { repo: "atlas", name: "db" }, sql: "select 1" })).toMatchObject({ ok: true });
		expect(await ask({ op: "apps.ticket", url: `https://web-${projectA.slug}-atlas.${DOMAIN}/` })).toMatchObject({ ok: true, data: { ticket: expect.any(String) } });
		// Device links: none yet, then the running app's link, with a terminal QR code on request.
		expect(await ask({ op: "apps.links", app: ref })).toMatchObject({ ok: true, data: { app: "atlas/web", configured: 0, links: [] } });
		const kept = (await alex.json<{ spec: Record<string, unknown> }>(`/v1/workspaces/${wsId}/apps/atlas/web`)).spec;
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...kept, deviceLinks: [{ label: "Development build", url: "exp+atlas://expo-development-client/?url={{app.web.url|urlencode}}" }] } } });
		const deep = `exp+atlas://expo-development-client/?url=${encodeURIComponent(`https://web-${projectA.slug}-atlas.${DOMAIN}`)}`;
		const links = await ask({ op: "apps.links", app: ref, qr: true });
		expect(links).toMatchObject({ ok: true, data: { configured: 1, pending: false, links: [{ label: "Development build", url: deep }] } });
		const qr = links.data.links[0].qr as string[];
		expect(qr.length).toBeGreaterThan(10);
		expect(new Set(qr.join(""))).toEqual(new Set(["█", "▀", "▄", " "]));
		expect(await ask({ op: "apps.list" })).toMatchObject({ ok: true, data: { apps: expect.arrayContaining([expect.objectContaining({ name: "web", deviceLinks: [{ label: "Development build", url: deep }] })]) } });
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: kept } });
		// Another project: neither named, nor through one of its URLs.
		expect(await ask({ op: "apps.start", project: projectB.slug, app: ref })).toMatchObject({ ok: false, code: "forbidden" });
		expect(await ask({ op: "apps.config.set", repo: "atlas", name: "worker", spec: { kind: "service", start: "bun worker.ts", ports: [{ port: 4000 }] } })).toMatchObject({ ok: true, data: { layer: "project" } });
		expect(await app(projectA, "worker")).toMatchObject({ source: "project" });
		expect(await app(projectB, "worker")).toBeUndefined();
		expect(await ask({ op: "apps.reset", app: ref, keepData: true })).toMatchObject({ ok: true });
	}, 60_000);

	test("save as org default: a new workspace with the repository gets the same apps, and edits stay apart", async () => {
		const saved = await alex.json<{ configs: { name: string; layer: string }[] }>(`/v1/workspaces/${wsId}/apps/atlas/save-as-default`, { method: "POST", json: {} });
		expect(saved.configs.map((c) => [c.name, c.layer])).toEqual([["db", "org"], ["web", "org"]]);
		// Only org admins: Hannah is a member.
		expect((await hannah.request(`/v1/workspaces/${wsId}/apps/atlas/save-as-default`, { method: "POST", json: {} })).status).toBe(403);
		const w2 = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Billing", runnerId: runner.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${w2}`)).status === "ready", 10_000, "workspace 2");
		const atlasId = projectA.repos[0]!.repoId;
		await alex.json(`/v1/workspaces/${w2}/repos`, { json: { repoId: atlasId } });
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${w2}/repos`)).repos[0]?.status === "ready", 15_000, "clone 2");
		let p2 = await alex.json<Container>(`/v1/workspaces/${w2}/containers`, { json: { instructions: "Invoices", repos: [{ repoId: atlasId, mode: "worktree" }] } });
		await until(async () => (await alex.json<Container>(`/v1/containers/${p2.id}`)).status === "draft", 30_000, "draft 2");
		p2 = await alex.json<Container>(`/v1/containers/${p2.id}`);
		expect((await apps(p2)).apps.map((a) => [a.name, a.source])).toEqual([["db", "org"], ["web", "org"]]);
		await alex.json(`/v1/workspaces/${w2}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, start: "bun run serve" } } });
		expect(await app(p2, "web")).toMatchObject({ source: "workspace", overrides: "org", spec: { start: "bun run serve" } });
		expect((await alex.json<{ configs: { name: string; spec: { start: string | null } }[] }>(`/v1/orgs/${orgId}/repos/atlas/apps`)).configs.find((c) => c.name === "web")!.spec.start).toBe("bun server.ts");
		expect((await alex.json<{ spec: { start: string } }>(`/v1/workspaces/${wsId}/apps/atlas/web`)).spec.start).toBe("bun server.ts");
	}, 90_000);

	test("a link port gets <app>-<10 random> with no sign-in, kept across restarts and a closed project, new on New link and on reset", async () => {
		const LINK = new RegExp(`^web-[a-z2-9]{10}\\.${DOMAIN.replace(/\./g, "\\.")}$`);
		const kept = (await alex.json<{ spec: unknown }>(`/v1/workspaces/${wsId}/apps/atlas/web`)).spec;
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web, ports: [{ port: 3000, visibility: "link" }] } } });
		const started = await post(projectA, "atlas/web/start");
		expect([started.status, started.status === 200 ? "" : await started.text()]).toEqual([200, ""]);
		const first = (hosting.last("app.start") as HostedAppRequest).hosts;
		expect(first).toHaveLength(1);
		expect(first[0]!.host).toMatch(LINK);
		// The runner serves it as public: no forward-auth.
		expect(first[0]!.visibility).toBe("public");
		await until(async () => (await app(projectA, "web"))?.instance?.state === "running", 5000, "running");
		expect((await app(projectA, "web"))!.instance!.urls).toEqual([{ port: "web", url: `https://${first[0]!.host}`, visibility: "link", kind: "domain" }]);
		// The env's own address is the link too.
		expect((hosting.last("app.start") as HostedAppRequest).env.PUBLIC_URL).toBe(`https://${first[0]!.host}`);
		// No certificate warning: this runner's TLS is not http01.
		expect((await app(projectA, "web"))!.linkWarning ?? null).toBeNull();

		const host = first[0]!.host;
		await post(projectA, "atlas/web/restart");
		expect((hosting.last("app.restart") as HostedAppRequest).hosts[0]!.host).toBe(host);
		await post(projectA, "atlas/web/stop");
		await post(projectA, "atlas/web/start");
		expect((hosting.last("app.start") as HostedAppRequest).hosts[0]!.host).toBe(host);
		await alex.json(`/v1/containers/${projectA.id}/close?force=true`, { method: "POST", json: {} });
		await alex.json(`/v1/containers/${projectA.id}/reopen`, { method: "POST", json: {} });
		await until(async () => !(await alex.json<Container>(`/v1/containers/${projectA.id}`)).closedAt, 30_000, "reopened");
		// The fixture's folder was never committed: closing let it go, so it is written again.
		const home = runner.test.runner.account(wsId).home;
		await until(() => existsSync(join(home, projectA.slug, "atlas")), 30_000, "the worktree back");
		mkdirSync(join(home, projectA.slug, "atlas", "web"), { recursive: true });
		writeFileSync(join(home, projectA.slug, "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 }) // uncommitted\n");
		const reopened = await post(projectA, "atlas/web/start");
		expect([reopened.status, reopened.status === 200 ? "" : await reopened.text()]).toEqual([200, ""]);
		expect((hosting.last("app.start") as HostedAppRequest).hosts[0]!.host).toBe(host);

		// New link: another address, and the old one is no longer known to Yard.
		expect((await post(projectA, "atlas/web/rotate-link")).status).toBe(200);
		const rotated = (hosting.last("app.restart") as HostedAppRequest).hosts[0]!.host;
		expect(rotated).toMatch(LINK);
		expect(rotated).not.toBe(host);
		const labels = await stack.api.deps.db.query.publicHost.findMany();
		expect(labels.map((l) => l.label)).not.toContain(host.split(".")[0]!);
		expect(labels.map((l) => l.label)).toContain(rotated.split(".")[0]!);
		// An app with no link port has nothing to rotate.
		expect((await post(projectA, "atlas/db/rotate-link")).status).toBe(409);

		// Reset without keeping data drops it too.
		await post(projectA, "atlas/web/reset", { keepData: false });
		await post(projectA, "atlas/web/start");
		const afterReset = (hosting.last("app.start") as HostedAppRequest).hosts[0]!.host;
		expect(afterReset).toMatch(LINK);
		expect(afterReset).not.toBe(rotated);

		// Under a domain whose certificates are per host (http01), the name is in public logs: the row says so.
		const hostingSettings = (tls: "http01" | "off") => alex.json(`/v1/orgs/${orgId}/runners/${hostingRunnerId}/hosting`, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: false, tls } });
		await hostingSettings("http01");
		expect((await app(projectA, "web"))!.linkWarning).toContain("certificate logs");
		await hostingSettings("off");
		expect((await app(projectA, "web"))!.linkWarning ?? null).toBeNull();
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: kept } });
	}, 90_000);

	test("reset keeps or drops a database's data; closing a project stops its apps, deleting it removes them", async () => {
		const creds = () => stack.api.deps.db.query.hostedDbCredential.findMany();
		await post(projectA, "atlas/db/reset", { keepData: true });
		expect(hosting.last("app.reset")).toMatchObject({ keepData: true });
		expect((await creds()).length).toBe(1);
		await post(projectA, "atlas/db/start");
		const password = (hosting.last("app.start") as HostedAppRequest).db!.password;
		await post(projectA, "atlas/db/reset", { keepData: false });
		expect(hosting.last("app.reset")).toMatchObject({ keepData: false, volumes: [expect.stringContaining("-atlas-db")] });
		expect((await creds()).length).toBe(0);
		await post(projectA, "atlas/db/start");
		expect((hosting.last("app.start") as HostedAppRequest).db!.password).not.toBe(password);

		await post(projectA, "atlas/web/start");
		const stopsBefore = hosting.calls.filter((c) => c.method === "app.stop").length;
		await alex.json(`/v1/containers/${projectA.id}/close?force=true`, { method: "POST", json: {} });
		expect(hosting.calls.filter((c) => c.method === "app.stop").length).toBeGreaterThan(stopsBefore);
		const resetsBefore = hosting.calls.filter((c) => c.method === "app.reset").length;
		expect((await alex.request(`/v1/containers/${projectA.id}?force=true`, { method: "DELETE" })).status).toBe(200);
		expect(hosting.calls.filter((c) => c.method === "app.reset").length).toBeGreaterThanOrEqual(resetsBefore + 2);
		expect(hosting.last("app.network.remove")).toMatchObject({ network: expect.stringContaining("yard-net-") });
	}, 60_000);
});

describe("apps of the workspace itself", () => {
	const SECOND = "apps.northport.dev";
	const view = (who = alex) => who.json<WorkspaceApps>(`/v1/workspaces/${wsId}/apps/view`);
	const wsApp = async (name: string) => (await view()).apps.find((a) => a.name === name);
	const act = (path: string, json: unknown = {}, who = alex) => who.request(`/v1/workspaces/${wsId}/apps/${path}`, { method: "POST", json });
	const settings = () => alex.json<WorkspaceAppsSettings>(`/v1/workspaces/${wsId}/apps/settings`);
	const running = async () => (await alex.json<{ running: number }>(`/v1/workspaces/${wsId}/apps/running`)).running;
	let slug: string;

	test("a workspace app starts from the workspace's own copy, gets <app>-<workspace> under the domain, and stops", async () => {
		slug = (await alex.json<{ slug: string }>(`/v1/workspaces/${wsId}`)).slug;
		// The base branch does not have the app's folder yet: it cannot start, as on a project's branch without it.
		expect(await wsApp("web")).toMatchObject({ source: "workspace", missing: ["web"], noWorktree: false, instance: null });
		const refused = await act("atlas/web/start");
		expect(refused.status).toBe(409);
		expect(((await refused.json()) as { code: string }).code).toBe("not_on_branch");
		// Now it is in the workspace's copy of the repository, as a merge into the base branch brings it (the copy is read-only otherwise).
		const home = runner.test.runner.account(wsId).home;
		chmodSync(join(home, "repos", "atlas"), 0o755);
		mkdirSync(join(home, "repos", "atlas", "web"), { recursive: true });
		writeFileSync(join(home, "repos", "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 }) // the workspace's copy\n");
		expect(await running()).toBe(0);
		const before = events.length;
		const started = await act("atlas/web/start");
		expect(started.status).toBe(200);
		const request = hosting.last("app.start") as HostedAppRequest;
		const host = `web-${slug}.${DOMAIN}`;
		expect(request.hosts).toEqual([{ port: "web", host, visibility: "team", edge: false }]);
		// Keyed by the workspace, not by a project: its own network and its own instance.
		expect(request.app.containerId).toBe(wsId);
		expect(request.network).toBe(`yard-net-${wsId.replace(/_/g, "-")}`);
		expect(request.env.PUBLIC_URL).toBe(`https://${host}`);
		const tarball = Bun.gunzipSync(new Uint8Array(await (await fetch(request.source!.url)).arrayBuffer()));
		expect(new TextDecoder().decode(tarball)).toContain("// the workspace's copy");
		await until(async () => (await wsApp("web"))?.instance?.state === "running", 5000, "the workspace app running");
		expect((await wsApp("web"))!.instance!.urls).toEqual([{ port: "web", url: `https://${host}`, visibility: "team", kind: "domain" }]);
		expect((await view()).runsOn).toMatchObject({ name: "preview-01" });
		expect(await running()).toBe(1);
		// The workspace's channel hears it, with no project.
		expect(events.slice(before).some((e) => e.channel === `ws:${wsId}` && e.name === "app.status" && e.payload.containerId === null && e.payload.name === "web" && e.payload.instance?.state === "running")).toBe(true);
		expect((await alex.json<{ lines: { text: string }[] }>(`/v1/workspaces/${wsId}/apps/atlas/web/logs`)).lines.map((l) => l.text)).toEqual(["installing", "listening on 3000"]);
		// A team app of the workspace opens for its members only.
		const ticket = await alex.json<{ ticket: string }>("/v1/hosted/auth/ticket", { json: { url: `https://${host}/` } });
		expect((await hosting.call("auth.check", { ticket: ticket.ticket, host })).result).toMatchObject({ ok: true });
		expect((await mallory.request("/v1/hosted/auth/ticket", { method: "POST", json: { url: `https://${host}/` } })).status).toBe(404);
		expect((await mallory.request(`/v1/workspaces/${wsId}/apps/view`)).status).toBe(404);

		expect((await act("atlas/web/stop")).status).toBe(200);
		expect(hosting.last("app.stop")).toMatchObject({ instanceId: request.instanceId });
		expect((await wsApp("web"))!.instance!.state).toBe("stopped");
		expect(await running()).toBe(0);
	}, 60_000);

	test("a database of the workspace has no address", async () => {
		expect((await act("atlas/db/start")).status).toBe(200);
		const request = hosting.last("app.start") as HostedAppRequest;
		expect(request.hosts).toEqual([]);
		expect(request.volumes[0]!.volume).toContain(`yard-vol-${wsId}-atlas-db`.toLowerCase());
		await until(async () => (await wsApp("db"))?.instance?.state === "running", 5000, "the database running");
		expect((await wsApp("db"))!.instance!.urls).toEqual([]);
		expect((await act("atlas/db/reset", { keepData: false })).status).toBe(200);
		expect((await wsApp("db"))!.instance).toBeNull();
	}, 30_000);

	test("a runner has several domains, and the workspace chooses which its apps are under", async () => {
		const base = `/v1/orgs/${orgId}/runners/${hostingRunnerId}/hosting`;
		const added = await alex.json<{ domain: { domain: string }; domains: { domain: string; status: string; records: { type: string; value: string | null }[] }[] }>(`${base}/domains`, { json: { domain: SECOND } });
		expect(added.domain.domain).toBe(DOMAIN);
		expect(added.domains.map((d) => [d.domain, d.status])).toEqual([[DOMAIN, "verified"], [SECOND, "pending"]]);
		// Pending, it is not on offer.
		expect((await settings()).domains.map((d) => d.domain)).toEqual([DOMAIN]);
		const txt = added.domains[1]!.records.find((r) => r.type === "TXT")!.value!;
		const known = stack.api.deps.hosting.domains.resolveTxt;
		stack.api.deps.hosting.domains.resolveTxt = async (name) => (name === `_yard-verify.${SECOND}` ? [[txt]] : known(name));
		expect((await alex.json<{ domains: { status: string }[] }>(`${base}/verify`, { method: "POST", json: {} })).domains.map((d) => d.status)).toEqual(["verified", "verified"]);
		// The runner is told both, the default first.
		await until(() => (hosting.last("hosting.configure")?.domains ?? []).length === 2, 5000, "the runner configured with both");
		expect(hosting.last("hosting.configure")).toMatchObject({ domain: DOMAIN, domains: [DOMAIN, SECOND] });

		const offered = await settings();
		expect(offered.hostedOn).toMatchObject({ id: hostingRunnerId, name: "preview-01" });
		expect(offered.domain).toBe(DOMAIN);
		expect(offered.domains).toEqual([
			{ domain: DOMAIN, runnerId: hostingRunnerId, runnerName: "preview-01", reach: "direct", proxiedBy: null },
			{ domain: SECOND, runnerId: hostingRunnerId, runnerName: "preview-01", reach: "direct", proxiedBy: null },
		]);
		// A domain that is not this runner's is refused; a viewer of another organization sees nothing.
		expect((await alex.request(`/v1/workspaces/${wsId}/apps/settings`, { method: "PUT", json: { domain: "elsewhere.example.org" } })).status).toBe(404);
		expect((await mallory.request(`/v1/workspaces/${wsId}/apps/settings`, { method: "PUT", json: { domain: SECOND } })).status).toBe(404);
		// An older runner routes its default domain only, and the API says so.
		const version = stack.api.deps.links.version;
		stack.api.deps.links.version = () => "0.23.0";
		const old = await alex.request(`/v1/workspaces/${wsId}/apps/settings`, { method: "PUT", json: { domain: SECOND } });
		expect(old.status).toBe(409);
		expect((await old.json()) as { code: string; error: string }).toMatchObject({ code: "runner_update_required", error: expect.stringContaining("0.24.0") });
		expect((await view()).blocked).toContain("too old to run an app from the workspace's own copy");
		stack.api.deps.links.version = version;

		const chosen = await alex.json<WorkspaceAppsSettings>(`/v1/workspaces/${wsId}/apps/settings`, { method: "PUT", json: { domain: SECOND } });
		expect(chosen).toMatchObject({ domain: SECOND, runnerId: null });
		expect((await act("atlas/web/start")).status).toBe(200);
		expect((hosting.last("app.start") as HostedAppRequest).hosts).toEqual([{ port: "web", host: `web-${slug}.${SECOND}`, visibility: "team", edge: false }]);
		await until(async () => (await wsApp("web"))?.instance?.state === "running", 5000, "running under the second domain");
		expect((await wsApp("web"))!.instance!.urls[0]!.url).toBe(`https://web-${slug}.${SECOND}`);

		// Given up, the choice falls back to the runner's default.
		expect((await alex.request(`${base}/domains/${SECOND}`, { method: "DELETE" })).status).toBe(200);
		expect(await settings()).toMatchObject({ domain: DOMAIN, domains: [{ domain: DOMAIN }] });
	}, 60_000);

	test("project previews are listed, and who can open them applies to the next one started", async () => {
		expect((await settings()).previewVisibility).toBe("team");
		expect((await alex.json<WorkspaceAppsSettings>(`/v1/workspaces/${wsId}/apps/settings`, { method: "PUT", json: { previewVisibility: "public" } })).previewVisibility).toBe("public");
		const home = runner.test.runner.account(wsId).home;
		mkdirSync(join(home, projectB.slug, "atlas", "web"), { recursive: true });
		writeFileSync(join(home, projectB.slug, "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 })\n");
		expect((await post(projectB, "atlas/web/start")).status).toBe(200);
		expect((hosting.last("app.start") as HostedAppRequest).hosts).toEqual([{ port: "web", host: `web-${projectB.slug}-atlas.${DOMAIN}`, visibility: "public", edge: false }]);
		await until(async () => (await view()).previews.some((p) => p.containerId === projectB.id && p.instance.state === "running"), 5000, "the preview listed");
		const preview = (await view()).previews.find((p) => p.containerId === projectB.id)!;
		expect(preview).toMatchObject({ slug: projectB.slug, title: projectB.title, repo: "atlas", name: "web" });
		expect(preview.instance.urls).toEqual([{ port: "web", url: `https://web-${projectB.slug}-atlas.${DOMAIN}`, visibility: "public", kind: "domain" }]);
		// The workspace's own app keeps what its config says.
		expect((await wsApp("web"))!.instance!.urls[0]!.visibility).toBe("team");
		// A preview does not count as one of the workspace's own running apps.
		expect(await running()).toBe(1);
		await post(projectB, "atlas/web/stop");
		expect((await view()).previews.some((p) => p.containerId === projectB.id)).toBe(false);
	}, 60_000);

	test("apps of two repositories: a link and a dependency across them, in start order, and a link to nothing is broken", async () => {
		// A backend with its database and API, and a mobile app whose Metro calls that API.
		await gh.addRepo("northport/backend", { files: { "package.json": "{}" } });
		await gh.addRepo("northport/mobile", { files: { "app.json": '{ "expo": { "scheme": "atlas" } }' } });
		gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas", "northport/backend", "northport/mobile"] });
		for (const fullName of ["northport/backend", "northport/mobile"]) {
			const repoId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName } })).id;
			await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId } });
		}
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos.every((r) => r.status === "ready"), 20_000, "the clones");
		await alex.json(`/v1/workspaces/${wsId}/apps/backend/pg`, { method: "PUT", json: { spec: { kind: "database", engine: "postgres" } } });
		await alex.json(`/v1/workspaces/${wsId}/apps/backend/api`, { method: "PUT", json: { spec: { kind: "service", start: "bun src/index.ts", ports: [{ port: 3000 }], dependsOn: ["pg"], databases: [{ app: "pg", env: "DATABASE_URL" }] } } });
		const metro = { kind: "service", start: "npx expo start --dev-client --port $PORT", ports: [{ port: 8081 }], dependsOn: ["backend/api"], env: { EXPO_PUBLIC_API_URL: "{{app.backend/api.url}}", LEGACY: "{{app.backend/gone.url}}" } };
		await alex.json(`/v1/workspaces/${wsId}/apps/mobile/metro`, { method: "PUT", json: { spec: metro } });

		// The env says what is broken before anything starts.
		const env = await alex.json<{ vars: { name: string; status: string; detail: string | null }[]; issues: number }>(`/v1/workspaces/${wsId}/apps/mobile/metro/env`);
		expect(env.vars.find((v) => v.name === "EXPO_PUBLIC_API_URL")).toMatchObject({ status: "ok" });
		expect(env.vars.find((v) => v.name === "LEGACY")).toMatchObject({ status: "broken-link", detail: "{{app.backend/gone.url}}: no app named backend/gone" });
		expect((await wsApp("metro"))!.envIssues).toBe(1);
		// A device link that runs code is refused; the development build's deep link is kept.
		const unsafe = await alex.request(`/v1/workspaces/${wsId}/apps/mobile/metro`, { method: "PUT", json: { spec: { ...metro, deviceLinks: [{ label: "x", url: "javascript:alert(1)" }] } } });
		expect(unsafe.status).toBe(400);
		expect(await unsafe.text()).toContain("javascript: links are not allowed");
		const deepLink = { label: "Development build", url: "exp+atlas://expo-development-client/?url={{app.metro.url|urlencode}}" };
		await alex.json(`/v1/workspaces/${wsId}/apps/mobile/metro`, { method: "PUT", json: { spec: { ...metro, env: { EXPO_PUBLIC_API_URL: "{{app.backend/api.url}}" }, deviceLinks: [deepLink] } } });
		expect(await wsApp("metro")).toMatchObject({ deviceLinks: [], deviceLinksPending: true });

		// Starting Metro alone brings the API and its database along, in order.
		const before = hosting.calls.length;
		expect((await act("mobile/metro/start")).status).toBe(200);
		const starts = hosting.calls.slice(before).filter((c) => c.method === "app.start").map((c) => c.params as HostedAppRequest);
		expect(starts.map((s) => `${s.app.repo}/${s.app.name}`)).toEqual(["backend/pg", "backend/api", "mobile/metro"]);
		const [pg, api, m] = starts as [HostedAppRequest, HostedAppRequest, HostedAppRequest];
		expect(api.after).toEqual([{ instanceId: pg.instanceId, name: "pg" }]);
		expect(m.after).toEqual([{ instanceId: api.instanceId, name: "backend/api" }]);
		const wsSlug = (await alex.json<{ slug: string }>(`/v1/workspaces/${wsId}`)).slug;
		expect(m.env.EXPO_PUBLIC_API_URL).toBe(`https://api-${wsSlug}.${DOMAIN}`);
		// Nothing of the other repository is injected into Metro's env.
		expect(Object.keys(m.env).filter((k) => k.startsWith("YARD_APP_"))).toEqual([]);
		await until(async () => (await view()).apps.filter((a) => ["pg", "api", "metro"].includes(a.name)).every((a) => a.instance?.state === "running"), 5000, "the three running");
		// Running, the deep link points the development build at Metro's address.
		expect(await wsApp("metro")).toMatchObject({ deviceLinks: [{ label: "Development build", url: `exp+atlas://expo-development-client/?url=${encodeURIComponent(`https://metro-${wsSlug}.${DOMAIN}`)}` }], deviceLinksPending: false });

		// Start all orders them the same way across repositories.
		for (const name of ["mobile/metro", "backend/api", "backend/pg"]) await act(`${name}/stop`);
		const again = hosting.calls.length;
		expect((await act("start")).status).toBe(200);
		const order = hosting.calls
			.slice(again)
			.filter((c) => c.method === "app.start")
			.map((c) => `${(c.params as HostedAppRequest).app.repo}/${(c.params as HostedAppRequest).app.name}`)
			.filter((n) => !n.startsWith("atlas/"));
		expect(order).toEqual(["backend/pg", "backend/api", "mobile/metro"]);
		await act("stop");
	}, 90_000);
});

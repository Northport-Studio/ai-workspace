/**
 * Hosting's app side with a stand-in Docker, driven through the runner's RPC
 * registry as the API would: `hosting.configure`, the start lifecycle (and a
 * restart that does not build again), forward-auth for `team` hosts, the edge
 * signature in proxy mode, one route per host and only under the verified
 * domain, the networks an app is on, turning hosting off, log redaction and
 * the backlog file, and the data browser's refusals. Also what keeps a start
 * honest: Docker probed again, a failed proxy named as such and retried, a
 * taken port named by its container, and a runner that is itself a container.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { edgeSignature, HOSTED_AUTH_PATH, HOSTED_COOKIE, type HostedAppRequest, HostedAppRequest as HostedAppRequestSchema, type HostingSettings } from "@yard/shared/protocol";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostingLocal } from "../config.ts";
import { type ApiChannel, RpcError, RpcRegistry } from "../rpc.ts";
import { appAlias } from "./apps.ts";
import { DbBrowser, checkReadQuery, parseCsv, parseMysqlXml, redisRows } from "./db.ts";
import { type Docker, dockerAvailable, parsePublishedPorts, parseSs, portHolder, portOwner } from "./docker.ts";
import { FakeDocker } from "../testing/fake-docker.ts";
import { appIsolationArgs } from "./apps.ts";
import { Hosting, type HostingOptions } from "./index.ts";
import { ForwardAuth } from "./auth.ts";
import { AppLogs, RING_LINES } from "./logs.ts";
import { migrateOldHostingConfig } from "./migrate.ts";
import { missingPaths, readTar, storeSource } from "./preflight.ts";
import { allowedHost, appRouteConfig, appRoutes, hostingConfig } from "./proxy.ts";
import { SharedProxy } from "./shared-proxy.ts";
import { loadPersistedConfig, savePersistedConfig } from "../persist.ts";

const until = async (fn: () => boolean, ms = 5000, what = "a condition") => {
	const end = Date.now() + ms;
	while (!fn()) {
		if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(10);
	}
};

// ---------------------------------------------------------------- a stand-in API

/** The API's side of the link, in-process: what hosting calls and emits, and the registry the API would call into. */
interface FakeApi extends ApiChannel {
	events: { name: string; payload: Record<string, unknown> }[];
	authChecks: { ticket: string; host: string }[];
}

function fakeApi(): FakeApi {
	const api: FakeApi = {
		events: [],
		authChecks: [],
		async call(method, params) {
			if (method !== "auth.check") throw new RpcError("unknown_method", method);
			const p = params as { ticket: string; host: string };
			api.authChecks.push(p);
			const ok = p.ticket === "good-ticket" && p.host === "web-p1-atlas.preview.test";
			return { ok, userId: ok ? "usr_1" : null, expiresAt: ok ? Date.now() + 3_600_000 : null } as never;
		},
		emit(name, payload) {
			api.events.push({ name, payload: payload as Record<string, unknown> });
		},
	};
	return api;
}

/** Calls the registry as the link does, answering `{ ok, result }` or `{ ok: false, error }`. */
const rpc = (registry: RpcRegistry) => async (method: string, params: unknown): Promise<{ ok: boolean; result?: any; error?: { code: string; message: string } }> => {
	try {
		return { ok: true, result: await registry.dispatch(method, params) };
	} catch (err) {
		return { ok: false, error: { code: err instanceof RpcError ? err.code : "internal", message: String((err as Error).message) } };
	}
};

const local = (over: Partial<HostingLocal> = {}): HostingLocal => ({ listen: "127.0.0.1:0", cert: null, key: null, acmeEmail: null, dnsTokenFile: null, webUrl: null, tunnelPort: 7481, ...over });
const settings = (over: Partial<HostingSettings> = {}): HostingSettings => ({ enabled: true, domain: "preview.test", domains: [], tls: "off", maxApps: null, listen: null, webUrl: "https://yard.test", public: null, edge: null, ...over });

function hostingWith(docker: Docker, api: FakeApi, dir = mkdtempSync(join(tmpdir(), "yard-hosting-")), over: Partial<HostingOptions> = {}) {
	const registry = new RpcRegistry();
	const hosting = new Hosting({ dataDir: dir, local: local(), api: () => api, runnerId: () => "rnr_test", device: () => null, keys: () => [], docker, internalPort: 0, probe: { http: async () => true, tcp: async () => true }, pollMs: 10, hostProcess: async () => null, ...over });
	hosting.register(registry);
	return { hosting, registry, call: rpc(registry), dir };
}

// ---------------------------------------------------------------- fixtures

function tarball(files: Record<string, string>, links: Record<string, string> = {}): Uint8Array {
	const dir = mkdtempSync(join(tmpdir(), "yard-src-"));
	for (const [p, content] of Object.entries(files)) {
		mkdirSync(join(dir, p, ".."), { recursive: true });
		writeFileSync(join(dir, p), content);
	}
	for (const [p, target] of Object.entries(links)) symlinkSync(target, join(dir, p));
	const out = join(dir, "..", `${dir.split("/").pop()}.tar.gz`);
	const r = Bun.spawnSync(["tar", "-czf", out, "-C", dir, "."]);
	if (r.exitCode !== 0) throw new Error(String(r.stderr));
	return new Uint8Array(readFileSync(out));
}

const sources = new Map<string, Uint8Array>();
let sourceServer: ReturnType<typeof Bun.serve>;
const sourceUrl = (sha: string) => `http://127.0.0.1:${sourceServer.port}/src/${sha}?sig=x`;

function request(over: Partial<Omit<HostedAppRequest, "app">> & { sha?: string; app?: Record<string, unknown> } = {}): HostedAppRequest {
	const sha = over.sha ?? "aaaaaaaaaaaa1111";
	return HostedAppRequestSchema.parse({
		instanceId: "hin_web1",
		network: "yard-net-ctr-1",
		hosts: [
			{ port: "web", host: "web-p1-atlas.preview.test", visibility: "team" },
			{ port: "admin", host: "web-admin-p1-atlas.preview.test", visibility: "public" },
		],
		env: { PORT: "3000", API_TOKEN: "sk_live_supersecret" },
		secretNames: ["API_TOKEN"],
		source: { url: sourceUrl(sha), sha },
		...over,
		app: {
			kind: "service",
			containerId: "ctr_1",
			repo: "Atlas",
			name: "web",
			workdir: "apps/web",
			setup: "bun install",
			start: "bun run start",
			ports: [
				{ name: "web", port: 3000 },
				{ name: "admin", port: 3001 },
			],
			...over.app,
		},
	});
}

beforeAll(() => {
	sources.set("aaaaaaaaaaaa1111", tarball({ "apps/web/package.json": "{}", "README.md": "hi" }));
	sources.set("bbbbbbbbbbbb2222", tarball({ "README.md": "no apps/web here" }));
	sourceServer = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			const sha = new URL(req.url).pathname.split("/").pop()!;
			const body = sources.get(sha);
			return body ? new Response(body) : new Response("gone", { status: 404 });
		},
	});
});
afterAll(() => sourceServer.stop(true));

// ---------------------------------------------------------------- hosting over the registry

describe("hosting with Docker", () => {
	let api: FakeApi;
	let docker: FakeDocker;
	let hosting: Hosting;
	let call: ReturnType<typeof rpc>;
	let dir: string;

	beforeAll(async () => {
		api = fakeApi();
		docker = new FakeDocker();
		({ hosting, call, dir } = hostingWith(docker, api));
		const state = await call("hosting.configure", settings());
		expect(state.result).toMatchObject({ enabled: true, docker: true, proxy: "up", maxApps: 20 });
	});
	afterAll(() => hosting.stop());

	test("it offers apps; the proxy is started on the listen address, with no Docker socket", async () => {
		expect(await hosting.capabilities()).toEqual({ docker: true, maxApps: 20, release: true });
		expect(api.events.some((e) => e.name === "hosting.state" && e.payload.proxy === "up")).toBe(true);
		const run = docker.calls.find((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")))!;
		expect(run).toContain("127.0.0.1:0:8000");
		expect(run.join(" ")).not.toContain("docker.sock");
		const own = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "hosting.yml"), "utf8"));
		expect(own.http.routers["yard-catchall"]).toMatchObject({ rule: "HostRegexp(`^.+$`)", priority: 1 });
		expect(own.http.routers["yard-hosting"].rule).toBe("Host(`yard.preview.test`) || Host(`hello.preview.test`) || Host(`preview.test`)");
		expect(own.http.middlewares["yard-team-auth"].forwardAuth.forwardBody).toBe(false);
		const traefik = JSON.parse(readFileSync(join(dir, "proxy", "traefik.yml"), "utf8"));
		expect(traefik.entryPoints.web.transport.respondingTimeouts).toMatchObject({ readTimeout: "0s", idleTimeout: "0s" });
		// No tunnel and no ACME unless asked for.
		expect(traefik.entryPoints.tunnel).toBeUndefined();
		expect(traefik.certificatesResolvers).toBeUndefined();
	});

	test("rpc: bad params are refused with a code", async () => {
		expect((await call("app.stop", {})).error?.code).toBe("invalid_params");
	});

	test("a service starts, goes running with its routes live, and a restart with the same sha does not build", async () => {
		const req = request();
		const res = await call("app.start", req);
		expect(res.ok).toBe(true);
		expect(res.result).toMatchObject({ instanceId: "hin_web1", rebuilt: true });
		await until(() => api.events.some((e) => e.name === "app.status" && e.payload.state === "running"), 5000, "running");
		const states = api.events.filter((e) => e.name === "app.status" && e.payload.instanceId === "hin_web1").map((e) => e.payload.state);
		expect(states.slice(0, 4)).toEqual(["fetching", "building", "starting", "running"]);

		// The app container: on its project's network only, with its alias, a restart policy, env values never in argv.
		const run = docker.calls.find((c) => c[0] === "run" && c.includes("yard-app-hin-web1"))!;
		// A service gets no capability back (its port is above 1024), and the same limits.
		expect(run.filter((_, j) => run[j - 1] === "--cap-drop")).toEqual(["ALL"]);
		expect(run).not.toContain("--cap-add");
		expect(run.join(" ")).toContain("--pids-limit 1024");
		expect(run.join(" ")).toContain("--memory 2g");
		expect(run).toEqual(expect.arrayContaining(["--network", "yard-net-ctr-1", "--network-alias", "web-atlas", "--restart", "on-failure:5", "-e", "API_TOKEN"]));
		expect(run.filter((a) => a === "--network")).toHaveLength(1);
		expect(run.join(" ")).not.toContain("sk_live_supersecret");
		expect(run.slice(-3)).toEqual(["sh", "-c", "bun run start"]);
		expect(docker.calls.some((c) => c[0] === "create" && c.includes("bun install"))).toBe(true);
		// The proxy joins the project's network; nothing joins a box's.
		const connects = docker.calls.filter((c) => c[0] === "network" && c[1] === "connect");
		expect(connects.map((c) => c[2])).toEqual(["yard-net-ctr-1"]);

		// One route file, one router per host, each to its own port.
		const routes = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "app-hin-web1.yml"), "utf8"));
		expect(Object.values(routes.http.routers).map((r) => (r as { rule: string }).rule)).toEqual(["Host(`web-p1-atlas.preview.test`)", "Host(`web-admin-p1-atlas.preview.test`)"]);

		// Logs: streamed as events, the secret value hidden.
		await until(() => api.events.some((e) => e.name === "app.log"), 3000, "log events");
		const logged = api.events.filter((e) => e.name === "app.log").flatMap((e) => e.payload.lines as { text: string }[]);
		expect(logged.some((l) => l.text.includes("token ****"))).toBe(true);
		expect(JSON.stringify(api.events)).not.toContain("sk_live_supersecret");

		const commitsBefore = docker.count((c) => c[0] === "commit");
		const again = await call("app.restart", request());
		expect(again.result).toMatchObject({ rebuilt: false });
		await until(() => docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-web1")) === 2, 5000, "the second run");
		expect(docker.count((c) => c[0] === "commit")).toBe(commitsBefore);
	});

	test("an app is never put on another network than its project's", async () => {
		const res = await call("app.start", request({ instanceId: "hin_box", network: "yard-box-ws-1" }));
		expect(res.error?.code).toBe("invalid_params");
	});

	test("a source the workspace's runner packed here (local:) is used with no download", async () => {
		storeSource(dir, "cccccccccccc3333", sources.get("aaaaaaaaaaaa1111")!);
		const res = await call("app.start", request({ instanceId: "hin_local", sha: "cccccccccccc3333", source: { url: "local:cccccccccccc3333", sha: "cccccccccccc3333" } }));
		expect(res.ok).toBe(true);
		await until(() => api.events.some((e) => e.payload.instanceId === "hin_local" && e.payload.state === "running"), 5000, "the local source's app");
		// One packed elsewhere that never arrived is refused plainly.
		const missing = await call("app.start", request({ instanceId: "hin_gone", sha: "dddddddddddd4444", source: { url: "local:dddddddddddd4444", sha: "dddddddddddd4444" } }));
		expect(missing.error?.code).toBe("source_unavailable");
	});

	test("a source without the app's workdir is not on this branch", async () => {
		const res = await call("app.start", request({ instanceId: "hin_web2", sha: "bbbbbbbbbbbb2222" }));
		expect(res.error?.code).toBe("not_on_branch");
		const pre = await call("app.preflight", { source: { url: sourceUrl("bbbbbbbbbbbb2222"), sha: "bbbbbbbbbbbb2222" }, apps: [{ name: "web", paths: ["apps/web", "README.md"] }] });
		expect(pre.result).toEqual({ apps: [{ name: "web", missing: ["apps/web"] }] });
	});

	test("forward-auth: no ticket is sent to sign in, a ticket becomes a host-only cookie, the cookie works only on its host", async () => {
		const auth = async (host: string, uri: string, headers: Record<string, string> = {}) => {
			const own = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "hosting.yml"), "utf8"));
			const address = own.http.middlewares["yard-team-auth"].forwardAuth.address as string;
			return fetch(address, { redirect: "manual", headers: { "x-forwarded-host": host, "x-forwarded-uri": uri, "x-forwarded-for": "203.0.113.9", ...headers } });
		};
		const host = "web-p1-atlas.preview.test";
		const anon = await auth(host, "/dash?x=1");
		expect(anon.status).toBe(302);
		expect(anon.headers.get("location")).toBe(`https://yard.test/open-app?url=${encodeURIComponent(`https://${host}/dash?x=1`)}`);

		const bad = await auth(host, `${HOSTED_AUTH_PATH}?ticket=bad&next=/dash`);
		expect(bad.headers.get("location")).toBe(anon.headers.get("location")!.replace("%3Fx%3D1", ""));
		expect(bad.headers.get("set-cookie")).toBeNull();

		const good = await auth(host, `${HOSTED_AUTH_PATH}?ticket=good-ticket&next=${encodeURIComponent("https://evil.test/")}`);
		expect(good.status).toBe(302);
		expect(good.headers.get("location")).toBe(`https://${host}/`);
		const cookie = good.headers.get("set-cookie")!;
		expect(cookie).toMatch(new RegExp(`^${HOSTED_COOKIE}=[^;]+; Path=/; Max-Age=\\d+; HttpOnly; SameSite=Lax$`));
		const value = cookie.split(";")[0]!;
		expect((await auth(host, "/", { cookie: value })).status).toBe(200);
		expect((await auth("web-admin-p1-atlas.preview.test", "/", { cookie: value })).status).toBe(302);

		// The ticket header (yard-shot) passes, and its answer is cached.
		const checks = api.authChecks.length;
		expect((await auth(host, "/", { "x-yard-ticket": "good-ticket" })).status).toBe(200);
		expect((await auth(host, "/", { "x-yard-ticket": "good-ticket" })).status).toBe(200);
		expect(api.authChecks.length).toBe(checks);
	});

	test("the runner's own pages and the catch-all are served on the internal port", async () => {
		const at = (host: string) => fetch(`http://127.0.0.1:${hosting.internalPort}/`, { headers: { host } });
		expect((await at("hello.preview.test")).status).toBe(200);
		expect((await at("nothing.preview.test")).status).toBe(404);
	});

	test("without a usable domain the routes go; with it again they come back", async () => {
		const file = join(dir, "proxy", "dynamic", "app-hin-web1.yml");
		await call("hosting.configure", settings({ domain: null }));
		expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).http.routers)).toEqual([]);
		await call("hosting.configure", settings());
		expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).http.routers)).toHaveLength(2);
	});

	test("stop takes the route down; reset removes container, image, log and the volumes unless kept", async () => {
		expect((await call("app.stop", { instanceId: "hin_web1" })).ok).toBe(true);
		expect(() => readFileSync(join(dir, "proxy", "dynamic", "app-hin-web1.yml"))).toThrow();
		expect((await call("app.reset", { instanceId: "hin_web1", volumes: ["yard-vol-ctr_1-atlas-db"], keepData: true })).ok).toBe(true);
		expect(docker.calls.some((c) => c[0] === "volume")).toBe(false);
		expect(docker.calls.some((c) => c[0] === "image" && c[1] === "rm")).toBe(true);
		expect((await call("app.reset", { instanceId: "hin_web1", volumes: ["yard-vol-ctr_1-atlas-db"], keepData: false })).ok).toBe(true);
		expect(docker.calls.some((c) => c.join(" ") === "volume rm -f yard-vol-ctr_1-atlas-db")).toBe(true);
		const logs = await call("app.logs", { instanceId: "hin_web1" });
		expect(logs.result).toEqual({ lines: [] });
	});

	test("a database runs the engine image with its credentials in the environment and no published port", async () => {
		const req = request({ instanceId: "hin_db1", source: null, hosts: [], env: {}, secretNames: [], volumes: [{ volume: "yard-vol-ctr_1-atlas-db", path: "/var/lib/postgresql/data" }], db: { user: "app", password: "pw-123456", database: "app" }, app: { kind: "database", engine: "postgres", name: "db", workdir: null, ports: [] } });
		expect((await call("app.start", req)).result).toMatchObject({ rebuilt: false });
		await until(() => api.events.some((e) => e.payload.instanceId === "hin_db1" && e.payload.state === "running"), 5000, "the database");
		const i = docker.calls.findIndex((c) => c[0] === "run" && c.includes("yard-app-hin-db1"));
		const run = docker.calls[i]!;
		expect(run).toEqual(expect.arrayContaining(["-v", "yard-vol-ctr_1-atlas-db:/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD", "--network-alias", "db-atlas", "postgres:16"]));
		expect(run).not.toContain("-p");
		expect(docker.envs[i]!.POSTGRES_PASSWORD).toBe("pw-123456");
		// No capability but what the engine's entrypoint needs, and limits on memory, CPU and processes.
		const flag = (name: string) => run.filter((_, j) => run[j - 1] === name);
		expect(flag("--cap-drop")).toEqual(["ALL"]);
		expect(flag("--cap-add").sort()).toEqual(["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETGID", "SETUID"]);
		expect(flag("--pids-limit")).toEqual(["1024"]);
		expect(flag("--memory")).toEqual(["2g"]);
		expect(flag("--cpus")).toEqual(["2"]);
	});

	test("turning hosting off stops the app containers and removes the proxy; volumes stay", async () => {
		const before = docker.calls.length;
		const state = await call("hosting.configure", settings({ enabled: false }));
		expect(state.result).toMatchObject({ enabled: false, proxy: "off" });
		const after = docker.calls.slice(before);
		expect(after.some((c) => c[0] === "stop" && c.includes("yard-app-hin-db1"))).toBe(true);
		expect(after.some((c) => c[0] === "rm" && c.some((a) => a.startsWith("yard-proxy-")))).toBe(true);
		expect(after.some((c) => c[0] === "volume")).toBe(false);
		expect((await call("app.start", request({ instanceId: "hin_web3" }))).error?.code).toBe("hosting_off");
		// On again: the proxy comes back.
		await call("hosting.configure", settings());
		expect(docker.calls.slice(before).filter((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")))).toHaveLength(1);
	});
});

describe("hosting in proxy mode", () => {
	test("edge names are routed only with a valid edge signature; certificates are only for the verified domain", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		const { hosting, call, dir } = hostingWith(docker, api);
		const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
		try {
			await call("hosting.configure", settings({ tls: "http01", public: { edgeDomain: "yrd.test", mode: "proxy", edgeKey: key } }));
			const traefik = JSON.parse(readFileSync(join(dir, "proxy", "traefik.yml"), "utf8"));
			expect(traefik.entryPoints.http.http.redirections.entryPoint).toMatchObject({ to: "web", scheme: "https" });
			expect(traefik.certificatesResolvers["yard-acme"].acme.httpChallenge.entryPoint).toBe("http");
			const req = request({ instanceId: "hin_edge", hosts: [{ port: "web", host: "web-p1-atlas.preview.test", visibility: "public", edge: false }, { port: "web", host: "web-k3j2m1x9.yrd.test", visibility: "public", edge: true }, { port: "admin", host: "evil.example.com", visibility: "public", edge: false }] });
			expect((await call("app.start", req)).ok).toBe(true);
			await until(() => api.events.some((e) => e.payload.instanceId === "hin_edge" && e.payload.state === "running"), 5000, "running");
			const routers = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "app-hin-edge.yml"), "utf8")).http.routers as Record<string, { rule: string; middlewares: string[]; tls?: { certResolver?: string } }>;
			const byHost = Object.fromEntries(Object.values(routers).map((r) => [r.rule, r]));
			// The own-domain host gets an ACME certificate; the edge name the proxy's own, behind the signature check; a host outside both, nothing.
			expect(byHost["Host(`web-p1-atlas.preview.test`)"]!.tls).toEqual({ certResolver: "yard-acme" });
			expect(byHost["Host(`web-k3j2m1x9.yrd.test`)"]!.middlewares[0]).toBe("yard-edge-auth@file");
			expect(byHost["Host(`web-k3j2m1x9.yrd.test`)"]!.tls).toEqual({});
			expect(byHost["Host(`evil.example.com`)"]).toBeUndefined();

			const check = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${hosting.internalPort}${hosting.checkPaths.edge}`, { headers: { "x-forwarded-host": "web-k3j2m1x9.yrd.test", "x-forwarded-method": "GET", "x-forwarded-uri": "/x?y=1", ...headers } });
			const t = Math.floor(Date.now() / 1000);
			expect((await check({ "x-yard-edge": await edgeSignature(key, t, "web-k3j2m1x9.yrd.test", "GET", "/x?y=1") })).status).toBe(200);
			// Straight to the origin: no signature, an old one, one for another path, one with another key.
			expect((await check({})).status).toBe(403);
			expect((await check({ "x-yard-edge": await edgeSignature(key, t - 3600, "web-k3j2m1x9.yrd.test", "GET", "/x?y=1") })).status).toBe(403);
			expect((await check({ "x-yard-edge": await edgeSignature(key, t, "web-k3j2m1x9.yrd.test", "GET", "/other") })).status).toBe(403);
			expect((await check({ "x-yard-edge": await edgeSignature(Buffer.from("x".repeat(32)).toString("base64"), t, "web-k3j2m1x9.yrd.test", "GET", "/x?y=1") })).status).toBe(403);
		} finally {
			hosting.stop();
		}
	});

	test("hosts are allowed under the verified domain and as one label under the edge domain", () => {
		const s = { domain: "preview.test", edge: { domain: "yrd.test", mode: "tunnel" as const } };
		expect(allowedHost({ host: "web-x.preview.test", edge: false }, s)).toBe(true);
		expect(allowedHost({ host: "web-x.yrd.test", edge: true }, s)).toBe(true);
		expect(allowedHost({ host: "a.b.yrd.test", edge: true }, s)).toBe(false);
		expect(allowedHost({ host: "web-x.yrd.test", edge: false }, s)).toBe(false);
		expect(allowedHost({ host: "web-x.preview.test", edge: false }, { domain: null, edge: null })).toBe(false);
	});

	test("a second verified domain is routed too, each with its own wildcard certificate and the runner's pages", () => {
		const s = { domain: "preview.test", domains: ["preview.test", "apps.example.test"], edge: null, tls: "dns01" as const };
		expect(allowedHost({ host: "web-ws.apps.example.test", edge: false }, s)).toBe(true);
		expect(allowedHost({ host: "web-ws.other.test", edge: false }, s)).toBe(false);
		// An older API sends no list: only the default domain is served, as before.
		expect(allowedHost({ host: "web-ws.apps.example.test", edge: false }, { domain: "preview.test", edge: null })).toBe(false);
		const route = { router: "yard-hin-1-web", host: "web-ws.apps.example.test", port: 3000, team: true, edge: false, url: "http://yard-app-hin-1:3000" };
		const routers = (appRouteConfig([route], s) as { http: { routers: Record<string, { tls?: { domains?: { main: string }[] } }> } }).http.routers;
		expect(routers["yard-hin-1-web"]!.tls!.domains).toEqual([{ main: "apps.example.test", sans: ["*.apps.example.test"] }] as never);
		const own = (hostingConfig({ ...s, listen: "0.0.0.0:443", edgeServer: null, tunnelPort: 7481, daemonUrl: "http://10.0.0.1:1", authPath: "/a", edgeAuthPath: "/e" }) as { http: { routers: Record<string, { rule: string }> } }).http.routers;
		expect(own["yard-hosting"]!.rule).toContain("yard.preview.test");
		expect(own["yard-hosting-1"]!.rule).toContain("yard.apps.example.test");
	});
});

describe("the edge runner", () => {
	test("refuses to run apps", async () => {
		const api = fakeApi();
		const { hosting, call } = hostingWith(new FakeDocker(), api);
		try {
			await call("hosting.configure", settings({ domain: null, edge: { domain: "yrd.test", limits: (await import("@yard/shared/protocol")).DEFAULT_EDGE_LIMITS } }));
			expect((await call("app.start", request())).error?.code).toBe("edge_runs_no_apps");
			expect(hosting.edgePort).not.toBeNull();
		} finally {
			hosting.stop();
		}
	});
});

describe("hosting without Docker", () => {
	test("offers no apps and answers every app method with no_docker", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "version" ? { code: 1, stdout: "", stderr: "Cannot connect to the Docker daemon" } : null);
		const { hosting, call } = hostingWith(docker, api);
		try {
			expect(await hosting.capabilities()).toEqual({ docker: false, maxApps: 0, release: true });
			const state = await call("hosting.configure", settings());
			expect(state.result).toMatchObject({ enabled: true, docker: false });
			expect(state.result.lastError).toContain("Docker");
			const refused = await call("app.start", request());
			expect(refused.error?.code).toBe("no_docker");
			// The refusal and the state say why, not only that.
			expect(refused.error?.message).toContain("the Docker daemon is not running or not reachable");
			expect(state.result.dockerReason).toContain("Cannot connect to the Docker daemon");
			expect((await call("app.db.tables", { instanceId: "x", engine: "postgres", db: null })).error?.code).toBe("no_docker");
		} finally {
			hosting.stop();
		}
	});

	test("the probe says why: not on PATH, the socket's permissions, a timeout", async () => {
		const answering = (r: { code: number; stdout?: string; stderr?: string }) => {
			const d = new FakeDocker();
			d.handler = () => ({ stdout: "", stderr: "", ...r });
			return dockerAvailable(d);
		};
		expect(await answering({ code: 127, stderr: 'Executable not found in $PATH: "docker"' })).toEqual({ ok: false, reason: "docker is not on PATH" });
		expect((await answering({ code: 124 })).reason).toContain("timed out");
		expect((await answering({ code: 1, stdout: '{"Client":{"Version":"27.0"},"Server":null}', stderr: "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock" })).reason).toStartWith("no permission to use the Docker socket");
		expect(await answering({ code: 0, stdout: '{"Client":{"Version":"27.0"},"Server":{"Version":"27.0"}}' })).toEqual({ ok: true, reason: null });
	});
});

describe("a start that finds no apps", () => {
	test("Docker that did not answer at first and answers later: the start succeeds with no new configure", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		let down = true;
		docker.handler = (args) => (args[0] === "version" && down ? { code: 1, stdout: "", stderr: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" } : null);
		const { hosting, call } = hostingWith(docker, api);
		try {
			expect(await hosting.capabilities()).toEqual({ docker: false, maxApps: 0, release: true });
			expect((await call("hosting.configure", settings())).result).toMatchObject({ docker: false, proxy: "off" });
			expect((await call("app.start", request())).error?.code).toBe("no_docker");
			// The daemon comes up. Nothing configures the runner again.
			down = false;
			const configures = docker.count((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")));
			expect(configures).toBe(0);
			const res = await call("app.start", request());
			expect(res.ok).toBe(true);
			expect(hosting.state).toMatchObject({ docker: true, dockerReason: null, proxy: "up", lastError: null });
			await until(() => api.events.some((e) => e.name === "app.status" && e.payload.state === "running"), 5000, "running");
		} finally {
			hosting.stop();
		}
	});

	test("a configure that found no Docker is tried again by itself", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		let down = true;
		docker.handler = (args) => (args[0] === "version" && down ? { code: 1, stdout: "", stderr: "Cannot connect to the Docker daemon" } : null);
		const { hosting, call } = hostingWith(docker, api, undefined, { retryMs: 20 });
		try {
			await call("hosting.configure", settings());
			down = false;
			await until(() => hosting.state.proxy === "up", 5000, "the retry");
			expect(hosting.state.docker).toBe(true);
		} finally {
			hosting.stop();
		}
	});

	test("a proxy that did not start: the start is refused with proxy_down and the proxy's error, and a retry recovers", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		let taken = true;
		docker.handler = (args) => (args[0] === "run" && args.some((a) => a.startsWith("yard-proxy-")) && taken ? { code: 125, stdout: "", stderr: "docker: Error response from daemon: driver failed programming external connectivity: Bind for 0.0.0.0:443 failed: port is already allocated." } : null);
		const { hosting, call } = hostingWith(docker, api, undefined, { retryMs: 40 });
		try {
			const state = await call("hosting.configure", settings());
			expect(state.result).toMatchObject({ docker: true, proxy: "down" });
			expect(state.result.lastError).toContain("port is already allocated");
			const refused = await call("app.start", request());
			expect(refused.error?.code).toBe("proxy_down");
			expect(refused.error?.message).toContain("port is already allocated");
			expect(refused.error?.message).not.toContain("Docker is not available");
			taken = false;
			await until(() => hosting.state.proxy === "up", 5000, "the retry");
			expect((await call("app.start", request())).ok).toBe(true);
		} finally {
			hosting.stop();
		}
	});

	test("a port another container publishes: the error names that container and how to move the listen address", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		// `docker ps --format '{{.Names}}\t{{.Ports}}'` on a Coolify host, as the CLI documents it.
		const ps = ["coolify-proxy\t0.0.0.0:80->80/tcp, :::80->80/tcp, 0.0.0.0:443->443/tcp, :::443->443/tcp, 0.0.0.0:8080->8080/tcp, 443/udp", "coolify\t8000/tcp, 8443/tcp, 9000/tcp, 0.0.0.0:8000->8080/tcp", "yard-proxy\t0.0.0.0:443->8000/tcp"].join("\n");
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: ps, stderr: "" } : null);
		expect(parsePublishedPorts(ps)[1]).toEqual({ name: "coolify", ports: [{ host: "0.0.0.0", port: 8000 }] });
		expect(parsePublishedPorts("a\t[::]:8000-8002->8000-8002/tcp")[0]!.ports.map((p) => p.port)).toEqual([8000, 8001, 8002]);
		// The proxy's own container is not "another"; a port only exposed (8443/tcp) is not published.
		expect(await portHolder(docker, "0.0.0.0", 443, "yard-proxy")).toBe("coolify-proxy");
		expect(await portHolder(docker, "127.0.0.1", 8443, "yard-proxy")).toBeNull();
		const { hosting, call } = hostingWith(docker, api, undefined, { local: local({ listen: "0.0.0.0:443" }) });
		try {
			const state = await call("hosting.configure", settings());
			expect(state.result.proxy).toBe("down");
			expect(state.result.lastError).toContain("port 443 is taken by coolify-proxy");
			expect(state.result.lastError).toContain("RUNNER_HOSTING_LISTEN");
			expect(docker.count((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")))).toBe(0);
			const refused = await call("app.start", request());
			expect(refused.error?.code).toBe("proxy_down");
			expect(refused.error?.message).toContain("coolify-proxy");
		} finally {
			hosting.stop();
		}
	});

	test("ss output names the process that listens on a port", async () => {
		const ss = ['LISTEN 0 511 0.0.0.0:443 0.0.0.0:* users:(("nginx",pid=812,fd=6),("nginx",pid=813,fd=6))', 'LISTEN 0 4096 127.0.0.1:5432 0.0.0.0:*', 'LISTEN 0 4096 [::]:80 [::]:* users:(("caddy",pid=9,fd=7))'].join("\n");
		expect(parseSs(ss, 443)).toBe("nginx");
		expect(parseSs(ss, 80)).toBe("caddy");
		expect(parseSs(ss, 5432, "0.0.0.0")).toBe("unknown process");
		expect(parseSs(ss, 5432, "10.0.0.5")).toBeNull();
		expect(parseSs(ss, 8443)).toBeNull();
		expect(await portOwner(new FakeDocker(), "0.0.0.0", 443, "yard-proxy", async () => "docker-proxy")).toEqual({ kind: "unknown", name: "docker-proxy" });
	});

	test("a taken port with no listen address chosen: the runner goes behind that proxy on the Docker bridge gateway, TLS off, no :80", async () => {
		const ps = "coolify-proxy\t0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp";
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: ps, stderr: "" } : args[0] === "network" && args[1] === "inspect" && args[2] === "bridge" ? { code: 0, stdout: JSON.stringify([{ IPAM: { Config: [{ Gateway: "172.17.0.1" }] } }]), stderr: "" } : null);
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }) });
		try {
			const state = await call("hosting.configure", settings({ tls: "http01" }));
			expect(state.result).toMatchObject({ proxy: "up", lastError: null, listen: "172.17.0.1:8443", listenFrom: "auto", ports: ["172.17.0.1:8443"], certificate: "none" });
			expect(state.result.behindProxy).toMatchObject({ owner: "coolify-proxy", ownerKind: "container", upstream: "172.17.0.1:8443" });
			const run = docker.calls.find((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")))!;
			expect(run).toContain("172.17.0.1:8443:8000");
			expect(run.join(" ")).not.toContain("0.0.0.0");
			expect(run.join(" ")).not.toContain(":80:");
		} finally {
			hosting.stop();
		}
	});

	test("a yard-proxy published on another address than the configured listen is recreated, with the hash unchanged", async () => {
		const docker = new FakeDocker();
		let hash = "";
		docker.handler = (args) => {
			if (args[0] === "container" && args[1] === "inspect" && args.at(-1)?.startsWith("yard-proxy")) {
				return { code: 0, stdout: JSON.stringify([{ State: { Status: "running", Running: true }, Config: { Labels: { "yard.proxy.config": hash } }, NetworkSettings: { Ports: { "8000/tcp": [{ HostIp: "127.0.0.1", HostPort: "9999" }] } } }]), stderr: "" };
			}
			return null;
		};
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "127.0.0.1:8443", listenFrom: "default" }) });
		try {
			await call("hosting.configure", settings({ tls: "off" }));
			const isProxyRun = (c: string[]) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy"));
			const labels = docker.calls.find(isProxyRun)!;
			hash = labels.find((a) => a.startsWith("yard.proxy.config="))!.split("=")[1]!;
			expect(labels).toContain("yard.proxy.listen=127.0.0.1:8443");
			docker.calls.length = 0;
			await call("hosting.configure", settings({ tls: "off" }));
			expect(docker.calls.some(isProxyRun)).toBe(true);
		} finally {
			hosting.stop();
		}
	});

	test("a container on :443 with a bridge gateway: the runner listens on the gateway", async () => {
		const ps = "coolify-proxy\t0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp";
		const docker = new FakeDocker();
		docker.handler = (args) => {
			if (args[0] === "ps") return { code: 0, stdout: ps, stderr: "" };
			if (args[0] === "network" && args[1] === "inspect") return { code: 0, stdout: JSON.stringify([{ IPAM: { Config: [{ Gateway: "127.0.0.2" }] } }]), stderr: "" };
			return null;
		};
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }) });
		try {
			const state = await call("hosting.configure", settings({ tls: "http01" }));
			expect(state.result.behindProxy).toMatchObject({ ownerKind: "container", upstream: "127.0.0.2:8443", bridgeUpstream: "127.0.0.2:8443" });
			expect(state.result.listen).toBe("127.0.0.2:8443");
		} finally {
			hosting.stop();
		}
	});

	test("a host process (nginx) on :443 is named and the runner goes behind it, taking the next port when 8443 is taken", async () => {
		const docker = new FakeDocker();
		const hostProcess = async (_host: string, port: number) => (port === 443 ? "nginx" : port === 8443 ? "something" : null);
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }), hostProcess });
		try {
			const state = await call("hosting.configure", settings());
			expect(state.result.behindProxy).toMatchObject({ owner: "nginx", ownerKind: "process", upstream: "127.0.0.1:8444" });
			expect(state.result.listen).toBe("127.0.0.1:8444");
		} finally {
			hosting.stop();
		}
	});

	test("the port chosen behind another proxy is written down and kept across a restart, even though the runner's own proxy now holds it", async () => {
		const ps = "coolify-proxy\t0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp";
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: ps, stderr: "" } : args[0] === "network" && args[1] === "inspect" && args[2] === "bridge" ? { code: 0, stdout: JSON.stringify([{ IPAM: { Config: [{ Gateway: "172.17.0.1" }] } }]), stderr: "" } : null);
		// Another runner on the server already has 8443.
		const hostProcess = async (_h: string, port: number) => (port === 8443 ? "docker-proxy" : null);
		const first = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }), hostProcess });
		try {
			const state = await first.call("hosting.configure", settings());
			expect(state.result.listen).toBe("172.17.0.1:8444");
			expect(JSON.parse(readFileSync(join(first.dir, "listen.json"), "utf8")).listen).toBe("172.17.0.1:8444");
		} finally {
			first.hosting.stop();
		}
		// A restart: 8444 is now published by our own yard-proxy (and 8445 is free, 8443 still taken). The port stays.
		const own = `${ps}\nyard-proxy-${readFileSync(join(first.dir, "runner-id"), "utf8").trim()}\t172.17.0.1:8444->8000/tcp`;
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: own, stderr: "" } : args[0] === "network" && args[1] === "inspect" && args[2] === "bridge" ? { code: 0, stdout: JSON.stringify([{ IPAM: { Config: [{ Gateway: "172.17.0.1" }] } }]), stderr: "" } : null);
		const again = hostingWith(docker, fakeApi(), first.dir, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }), hostProcess: async (_h, port) => (port === 8443 || port === 8444 ? "docker-proxy" : null) });
		try {
			const state = await again.call("hosting.configure", settings());
			expect(state.result).toMatchObject({ proxy: "up", lastError: null, listen: "172.17.0.1:8444" });
		} finally {
			again.hosting.stop();
		}
	});

	test("a persisted port that something else holds is an error naming the holder with the next free port, not a new port", async () => {
		const ps = "coolify-proxy\t0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp\nother-runner-proxy\t127.0.0.1:8444->8000/tcp";
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: ps, stderr: "" } : null);
		const dir = mkdtempSync(join(tmpdir(), "yard-hosting-"));
		writeFileSync(join(dir, "behind-listen.json"), JSON.stringify({ listen: "127.0.0.1:8444" }));
		const { hosting, call } = hostingWith(docker, fakeApi(), dir, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }) });
		try {
			const state = await call("hosting.configure", settings());
			expect(state.result.proxy).toBe("down");
			expect(state.result.lastError).toContain("port 8444 is taken by other-runner-proxy");
			expect(state.result.lastError).toContain("127.0.0.1:8445");
			expect(state.result.listenSuggestion).toBe("127.0.0.1:8445");
			expect(docker.count((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")))).toBe(0);
			expect(JSON.parse(readFileSync(join(dir, "behind-listen.json"), "utf8")).listen).toBe("127.0.0.1:8444");
		} finally {
			hosting.stop();
		}
	});

	test("an explicit address that is taken: the holder is named and the suggestion is the next free loopback port, never 0.0.0.0", async () => {
		const docker = new FakeDocker();
		const hostProcess = async (_h: string, port: number) => (port === 443 ? "nginx" : port === 9443 ? "node" : null);
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "machine" }), hostProcess });
		try {
			const state = await call("hosting.configure", settings());
			expect(state.result.lastError).toContain("port 443 is taken by nginx");
			expect(state.result.listenSuggestion).toBe("127.0.0.1:8443");
		} finally {
			hosting.stop();
		}
		const moved = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }), hostProcess });
		try {
			const state = await moved.call("hosting.configure", settings({ listen: "127.0.0.1:9443" }));
			expect(state.result.lastError).toContain("port 9443 is taken by node");
			expect(state.result.listenSuggestion).toBe("127.0.0.1:9444");
			expect(state.result.listenSuggestion).not.toContain("0.0.0.0");
		} finally {
			moved.hosting.stop();
		}
	});

	test("free ports: the old path, unchanged (0.0.0.0:443, HTTP-01, no behind-proxy state)", async () => {
		const docker = new FakeDocker();
		const { hosting, call } = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }) });
		try {
			const state = await call("hosting.configure", settings({ tls: "http01" }));
			expect(state.result).toMatchObject({ proxy: "up", listen: "0.0.0.0:443", certificate: "acme", ports: ["0.0.0.0:443", "0.0.0.0:80"] });
			expect(state.result.behindProxy ?? null).toBeNull();
		} finally {
			hosting.stop();
		}
	});

	test("an explicitly chosen listen address is kept, and detection never picks 0.0.0.0", async () => {
		const ps = "coolify-proxy\t0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp";
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "ps" ? { code: 0, stdout: ps, stderr: "" } : null);
		const moved = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "default" }) });
		try {
			const state = await moved.call("hosting.configure", settings({ listen: "127.0.0.1:9443" }));
			expect(state.result).toMatchObject({ proxy: "up", listen: "127.0.0.1:9443", listenFrom: "yard" });
			expect(state.result.behindProxy ?? null).toBeNull();
		} finally {
			moved.hosting.stop();
		}
		const machine = hostingWith(docker, fakeApi(), undefined, { local: local({ listen: "0.0.0.0:443", listenFrom: "machine" }) });
		try {
			const state = await machine.call("hosting.configure", settings());
			expect(state.result).toMatchObject({ proxy: "down", listen: "0.0.0.0:443" });
			expect(state.result.lastError).toContain("port 443 is taken by coolify-proxy");
			expect(state.result.behindProxy ?? null).toBeNull();
		} finally {
			machine.hosting.stop();
		}
	});

	test("behind another proxy the catch-all takes only the verified domains", () => {
		const base = { domain: "apps.example.com", listen: "127.0.0.1:8443", tls: "off" as const, edge: null, edgeServer: null, tunnelPort: 7481, daemonUrl: "http://172.30.0.1:7480", authPath: "/a", edgeAuthPath: "/e" };
		const behind = hostingConfig({ ...base, behind: true }) as { http: { routers: Record<string, { rule: string }> } };
		expect(behind.http.routers["yard-catchall"]!.rule).toBe("HostRegexp(`^(?:[a-z0-9-]+\\.)*(?:apps\\.example\\.com)$`)");
		const open = hostingConfig(base) as { http: { routers: Record<string, { rule: string }> } };
		expect(open.http.routers["yard-catchall"]!.rule).toBe("HostRegexp(`^.+$`)");
	});

	test("a start during a running configure waits for it", async () => {
		const api = fakeApi();
		const docker = new FakeDocker();
		const run = docker.run.bind(docker);
		docker.run = async (args, options = {}) => {
			if (args[0] === "run" && args.some((a) => a.startsWith("yard-proxy-"))) await Bun.sleep(300);
			return run(args, options);
		};
		const { hosting, call } = hostingWith(docker, api);
		try {
			const configuring = call("hosting.configure", settings());
			await until(() => hosting.state.proxy === "starting", 2000, "the configure to be under way");
			// What the API has to say about this start (missing env values) is at the top of its log.
			const notice = "missing: STRIPE_SECRET_KEY (needs a value), DOCS_URL ({{app.docs.url}}: no app named docs)";
			const res = await call("app.start", request({ notices: [notice] }));
			expect(res.ok).toBe(true);
			expect(hosting.state.proxy).toBe("up");
			await configuring;
			const lines = (await call("app.logs", { instanceId: "hin_web1" })).result.lines as { stream: string; text: string }[];
			expect(lines[0]).toMatchObject({ stream: "system", text: notice });
		} finally {
			hosting.stop();
		}
	});
});

describe("a runner that is itself a container", () => {
	const id = "0f3c".repeat(16);
	const inContainer = () => {
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "container" && args[1] === "inspect" && args.includes("{{.Name}}") ? (args.at(-1) === id ? { code: 0, stdout: "/yard-runner-1\n", stderr: "" } : { code: 1, stdout: "", stderr: "Error: No such container" }) : null);
		return docker;
	};

	test("joins the proxy's network, listens on all its addresses, is reached by name, and joins a project's network to probe its apps", async () => {
		const api = fakeApi();
		const docker = inContainer();
		const { hosting, call, dir } = hostingWith(docker, api, undefined, { container: () => ({ id }) });
		try {
			expect((await call("hosting.configure", settings({ public: { edgeDomain: "yrd.test", mode: "tunnel", edgeKey: null } }))).result).toMatchObject({ proxy: "up", lastError: null });
			expect(hosting.internalHost).toBe("0.0.0.0");
			const rid = readFileSync(join(dir, "runner-id"), "utf8").trim();
			expect(docker.calls.some((c) => c.join(" ") === `network connect yard-proxy-${rid} ${id}`)).toBe(true);
			// The gateway address is the host's, not this container's: nobody asks for it.
			expect(docker.calls.some((c) => c.join(" ") === `network inspect yard-proxy-${rid}`)).toBe(false);
			const own = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "hosting.yml"), "utf8"));
			expect(own.http.services["yard-hosting"].loadBalancer.servers[0].url).toBe(`http://yard-runner-1:${hosting.internalPort}`);
			expect(own.http.middlewares["yard-team-auth"].forwardAuth.address).toStartWith(`http://yard-runner-1:${hosting.internalPort}/`);

			expect((await call("app.start", request())).ok).toBe(true);
			await until(() => api.events.some((e) => e.name === "app.status" && e.payload.state === "running"), 5000, "running");
			const connects = docker.calls.filter((c) => c[0] === "network" && c[1] === "connect").map((c) => c.slice(2).join(" "));
			expect(connects).toEqual([`yard-proxy-${rid} ${id}`, `yard-net-ctr-1 yard-proxy-${rid}`, `yard-net-ctr-1 ${id}`]);
			// Before a project's network is removed, the runner leaves it too.
			expect((await call("app.network.remove", { network: "yard-net-ctr-1" })).ok).toBe(true);
			expect(docker.calls.some((c) => c.join(" ") === `network disconnect -f yard-net-ctr-1 ${id}`)).toBe(true);
		} finally {
			hosting.stop();
		}
	});

	test("that cannot find its own id says so", async () => {
		const api = fakeApi();
		for (const found of [{ id: null }, { id: "ffff".repeat(16) }]) {
			const { hosting, call } = hostingWith(inContainer(), api, undefined, { container: () => found });
			try {
				const state = await call("hosting.configure", settings());
				expect(state.result.proxy).toBe("down");
				expect(state.result.lastError).toContain("the computer runs in a container but cannot find its own id");
				expect((await call("app.start", request())).error?.code).toBe("proxy_down");
			} finally {
				hosting.stop();
			}
		}
	});
});

describe("a hoster's settings from before", () => {
	test("move into the runner config, with the token when the machine had no runner, and the file is renamed", () => {
		const data = mkdtempSync(join(tmpdir(), "yard-data-"));
		mkdirSync(join(data, "hoster"), { recursive: true });
		writeFileSync(join(data, "hoster", "hoster.json"), JSON.stringify({ apiUrl: "https://api.example.dev/", token: "yhs_old", domain: "preview.example.dev", listen: "0.0.0.0:8443", tls: "manual", cert: "/etc/c.pem", key: "/etc/k.pem", webUrl: "https://example.dev" }));
		writeFileSync(join(data, "hoster", "state.json"), "{}");
		writeFileSync(join(data, "hoster", "device.key"), "the hoster's device key");
		expect(migrateOldHostingConfig(data)).toEqual({ tookToken: true, domain: "preview.example.dev" });
		// The runner proves the same machine the hoster was pinned to.
		expect(readFileSync(join(data, "device.key"), "utf8")).toBe("the hoster's device key");
		const saved = loadPersistedConfig(data)!;
		expect(saved).toMatchObject({ apiUrl: "https://api.example.dev", token: "yhs_old", hosting: { listen: "0.0.0.0:8443", cert: "/etc/c.pem", key: "/etc/k.pem", webUrl: "https://example.dev" } });
		// The directory moved along: apps, sources and the renamed file.
		expect(existsSync(join(data, "hosting", "hoster.json.migrated"))).toBe(true);
		expect(existsSync(join(data, "hosting", "state.json"))).toBe(true);
		expect(existsSync(join(data, "hoster"))).toBe(false);
		// Once.
		expect(migrateOldHostingConfig(data)).toBeNull();

		// A machine with a runner of its own keeps that runner's token.
		const both = mkdtempSync(join(tmpdir(), "yard-data-"));
		savePersistedConfig(both, { apiUrl: "https://api.example.dev", token: "yrn_runner" });
		mkdirSync(join(both, "hoster"), { recursive: true });
		writeFileSync(join(both, "device.key"), "the runner's own key");
		writeFileSync(join(both, "hoster", "device.key"), "the hoster's device key");
		writeFileSync(join(both, "hoster", "hoster.json"), JSON.stringify({ apiUrl: "https://api.example.dev", token: "yhs_old", domain: "p.example.dev", listen: "0.0.0.0:443" }));
		expect(migrateOldHostingConfig(both)?.tookToken).toBe(false);
		expect(loadPersistedConfig(both)).toMatchObject({ token: "yrn_runner", hosting: { listen: "0.0.0.0:443" } });
		expect(readFileSync(join(both, "device.key"), "utf8")).toBe("the runner's own key");
	});
});

describe("release steps and dependencies", () => {
	let api: FakeApi;
	let docker: FakeDocker;
	let hosting: Hosting;
	let call: ReturnType<typeof rpc>;
	let dir: string;

	beforeAll(async () => {
		api = fakeApi();
		docker = new FakeDocker();
		({ hosting, call, dir } = hostingWith(docker, api));
		await call("hosting.configure", settings());
	});
	afterAll(() => hosting.stop());

	const stateOf = (id: string) => api.events.filter((e) => e.name === "app.status" && e.payload.instanceId === id).at(-1)?.payload;
	const db = (id: string) => request({ instanceId: id, source: null, hosts: [], env: {}, secretNames: [], app: { kind: "database", name: "db", engine: "postgres", workdir: null, setup: null, start: null, ports: [] } });
	const api1 = (id: string, after: HostedAppRequest["after"], release = "bun run db:migrate") =>
		request({ instanceId: id, hosts: [{ port: "web", host: `${id.replace(/_/g, "-")}.preview.test`, visibility: "team", edge: false }], after, app: { name: "api", release, ports: [{ name: "web", port: 3000 }] } });
	const index = (pred: (c: string[]) => boolean) => docker.calls.findIndex(pred);

	test("the release step runs after the database runs and before the app starts, on the project network, and in the log", async () => {
		expect((await call("app.start", db("hin_db1"))).ok).toBe(true);
		expect((await call("app.start", api1("hin_api1", [{ instanceId: "hin_db1", name: "db" }]))).ok).toBe(true);
		await until(() => stateOf("hin_api1")?.state === "running", 5000, "the api running");
		const dbRun = index((c) => c[0] === "run" && c.includes("yard-app-hin-db1"));
		const release = index((c) => c[0] === "run" && c.includes("yard-release-hin-api1"));
		const appRun = index((c) => c[0] === "run" && c.includes("yard-app-hin-api1"));
		expect(dbRun).toBeGreaterThanOrEqual(0);
		expect(release).toBeGreaterThan(dbRun);
		expect(appRun).toBeGreaterThan(release);
		const args = docker.calls[release]!;
		expect(args).toEqual(expect.arrayContaining(["--rm", "--network", "yard-net-ctr-1", "-w", "/app/apps/web"]));
		expect(args.slice(-3)).toEqual(["sh", "-c", "bun run db:migrate"]);
		// Its env comes by name, never in argv.
		expect(args.join(" ")).not.toContain("sk_live_supersecret");
		const lines = (await call("app.logs", { instanceId: "hin_api1" })).result.lines as { stream: string; text: string }[];
		expect(lines.some((l) => l.stream === "system" && l.text === "release: bun run db:migrate")).toBe(true);
		expect(lines.some((l) => l.stream === "build" && l.text.includes("bun run db:migrate"))).toBe(true);
	});

	test("a restart with the same source runs the release again", async () => {
		const before = docker.count((c) => c[0] === "run" && c.includes("yard-release-hin-api1"));
		const again = await call("app.restart", api1("hin_api1", [{ instanceId: "hin_db1", name: "db" }]));
		expect(again.result).toMatchObject({ rebuilt: false });
		await until(() => docker.count((c) => c[0] === "run" && c.includes("yard-release-hin-api1")) === before + 1, 5000, "the second release");
	});

	test("a release that fails leaves the app in error with its route never live, and what depends on it is not started", async () => {
		docker.streamExit = (args) => (args.includes("yard-release-hin-api2") ? 3 : 0);
		await call("app.start", api1("hin_api2", [{ instanceId: "hin_db1", name: "db" }]));
		await until(() => stateOf("hin_api2")?.state === "error", 5000, "the api failing");
		expect(stateOf("hin_api2")?.error).toBe("release failed (exit 3)");
		expect(docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-api2"))).toBe(0);
		expect(existsSync(join(dir, "proxy", "dynamic", "app-hin-api2.yml"))).toBe(false);

		const metro = request({ instanceId: "hin_metro2", hosts: [], after: [{ instanceId: "hin_api2", name: "backend/api" }], app: { name: "metro", ports: [{ name: "web", port: 8081 }] } });
		await call("app.start", metro);
		await until(() => stateOf("hin_metro2")?.state === "error", 5000, "metro refused");
		expect(String(stateOf("hin_metro2")?.error)).toContain("backend/api is not running");
		expect(docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-metro2"))).toBe(0);
		docker.streamExit = () => 0;
	});

	test("an app waits for a dependency that is still starting", async () => {
		// The dependency's build hangs until released.
		let release!: () => void;
		const gate = new Promise<number>((resolve) => (release = () => resolve(0)));
		const stream = docker.stream.bind(docker);
		docker.stream = (args, onLine) => (args.includes("yard-release-hin-api3") ? { stop() {}, done: gate } : stream(args, onLine));
		await call("app.start", api1("hin_api3", [{ instanceId: "hin_db1", name: "db" }]));
		await call("app.start", request({ instanceId: "hin_metro3", hosts: [], after: [{ instanceId: "hin_api3", name: "api" }], app: { name: "metro", ports: [{ name: "web", port: 8081 }] } }));
		await Bun.sleep(100);
		expect(docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-metro3"))).toBe(0);
		release();
		await until(() => stateOf("hin_metro3")?.state === "running", 5000, "metro running after the api");
		expect(index((c) => c[0] === "run" && c.includes("yard-app-hin-metro3"))).toBeGreaterThan(index((c) => c[0] === "run" && c.includes("yard-app-hin-api3")));
		docker.stream = stream;
	});
});

// ---------------------------------------------------------------- pieces

describe("routes", () => {
	test("one router per host, each with its own Host rule and port; team hosts get forward-auth, the ticket and edge headers are stripped", () => {
		const routes = appRoutes(request(), "yard-app-hin-web1");
		expect(routes.map((r) => [r.host, r.port, r.team])).toEqual([
			["web-p1-atlas.preview.test", 3000, true],
			["web-admin-p1-atlas.preview.test", 3001, false],
		]);
		const config = appRouteConfig(routes, { tls: "off", domain: "preview.test", edge: null }) as { http: { routers: Record<string, { rule: string; middlewares?: string[]; service: string }>; services: Record<string, { loadBalancer: { servers: { url: string }[] } }> } };
		const [web, admin] = Object.values(config.http.routers);
		expect(web!.middlewares).toEqual(["yard-team-auth@file", "yard-strip-headers@file"]);
		expect(admin!.middlewares).toEqual(["yard-strip-headers@file"]);
		expect(config.http.services[admin!.service]!.loadBalancer.servers[0]!.url).toBe("http://yard-app-hin-web1:3001");
		// A host that could break out of the rule is dropped.
		expect(appRoutes(request({ hosts: [{ port: "web", host: "a`) || Host(`b", visibility: "public", edge: false }] }), "c")).toEqual([]);
		expect(appAlias("web", "Atlas_UI")).toBe("web-atlas-ui");
	});

	test("a forward routes <host>/api to the sibling, strips the path, and keeps the host's sign-in", () => {
		const routes = appRoutes({ ...request(), forwards: [{ port: "web", path: "/api", url: "http://api-atlas:4000" }] }, "yard-app-hin-web1");
		const fwd = routes.find((r) => r.pathPrefix);
		expect(fwd).toMatchObject({ host: "web-p1-atlas.preview.test", team: true, url: "http://api-atlas:4000", pathPrefix: "/api" });
		const config = appRouteConfig(routes, { tls: "off", domain: "preview.test", edge: null }) as { http: { routers: Record<string, { rule: string; middlewares?: string[]; priority?: number }>; middlewares: Record<string, { stripPrefix: { prefixes: string[] } }> } };
		const router = config.http.routers[fwd!.router]!;
		expect(router.rule).toBe("Host(`web-p1-atlas.preview.test`) && (Path(`/api`) || PathPrefix(`/api/`))");
		expect(router.middlewares).toEqual(["yard-team-auth@file", `${fwd!.router}-strip`, "yard-strip-headers@file"]);
		expect(router.priority).toBe(1000);
		expect(config.http.middlewares[`${fwd!.router}-strip`]!.stripPrefix.prefixes).toEqual(["/api"]);
	});

	test("two apps on port 5173 are each their own container, routed by Host", () => {
		const one = appRoutes(request({ hosts: [{ port: "web", host: "one-p1.preview.test", visibility: "public", edge: false }] }), "yard-app-one");
		const two = appRoutes(request({ hosts: [{ port: "web", host: "two-p1.preview.test", visibility: "public", edge: false }] }), "yard-app-two");
		for (const [i, r] of [...one, ...two].entries()) {
			r.router = `app-${i}`;
			r.url = `http://${i === 0 ? "yard-app-one" : "yard-app-two"}:5173`;
		}
		const config = appRouteConfig([...one, ...two], { tls: "off", domain: "preview.test", edge: null }) as { http: { routers: Record<string, { rule: string; service: string }>; services: Record<string, { loadBalancer: { servers: { url: string }[] } }> } };
		const routers = Object.values(config.http.routers);
		expect(routers.map((r) => r.rule)).toEqual(["Host(`one-p1.preview.test`)", "Host(`two-p1.preview.test`)"]);
		expect(routers.map((r) => config.http.services[r.service]!.loadBalancer.servers[0]!.url)).toEqual(["http://yard-app-one:5173", "http://yard-app-two:5173"]);
	});
});

describe("logs", () => {
	test("secret values are hidden, the ring keeps 2000 lines, the file answers after a restart", async () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-logs-"));
		const sent: number[] = [];
		const logs = new AppLogs(dir, (_, lines) => sent.push(...lines.map((l) => l.seq)), 5);
		logs.begin("i1", ["hunter2-secret", "abc"]);
		logs.push("i1", "run", "password=hunter2-secret short=abc");
		for (let i = 0; i < RING_LINES + 10; i++) logs.push("i1", "run", `line ${i}`);
		const lines = logs.lines("i1", 0, 2000);
		expect(lines.length).toBe(2000);
		expect(lines.at(-1)!.text).toBe(`line ${RING_LINES + 9}`);
		logs.flushAll();
		expect(sent.length).toBe(RING_LINES + 11);
		expect(readFileSync(join(dir, "i1.log"), "utf8")).toContain("password=**** short=abc");
		expect(readFileSync(join(dir, "i1.log"), "utf8")).not.toContain("hunter2-secret");
		logs.stop();

		// A new process: the ring is empty, the file answers, and numbering goes on.
		const again = new AppLogs(dir, () => {}, 5);
		const backlog = again.lines("i1", 0, 5);
		expect(backlog.map((l) => l.text)).toEqual([2005, 2006, 2007, 2008, 2009].map((n) => `line ${n}`));
		expect(again.lines("i1", backlog.at(-1)!.seq, 5)).toEqual([]);
		again.push("i1", "system", "next");
		expect(again.lines("i1", 0, 1)[0]!.seq).toBe(RING_LINES + 12);
		// A new start empties the file.
		again.begin("i1", []);
		again.stop();
		expect(readFileSync(join(dir, "i1.log"), "utf8")).toBe("");
	});
});

describe("data browser", () => {
	test("writes, several statements and client commands are refused before anything runs", () => {
		const refused = (sql: string, engine: "postgres" | "mysql" = "postgres") => {
			try {
				checkReadQuery(sql, engine);
				return null;
			} catch (err) {
				return (err as RpcError).code;
			}
		};
		expect(refused("insert into users values (1)")).toBe("read_only");
		expect(refused("DROP TABLE users")).toBe("read_only");
		expect(refused("select 1; delete from users")).toBe("read_only");
		expect(refused("select 1 \\! rm -rf /")).toBe("read_only");
		expect(refused("select * from t into outfile '/tmp/x'", "mysql")).toBe("read_only");
		expect(refused("select ';' as x, $$;$$ as y; -- trailing")).toBeNull();
		expect(refused("with x as (select 1) select * from x;")).toBeNull();
		expect(checkReadQuery("select 1; -- done", "postgres").sql).toBe("select 1");
	});

	test("a table must be in the catalogue; the query runs read-only with a row cap; NULLs survive", async () => {
		const docker = new FakeDocker();
		let script = "";
		docker.handler = (args) => {
			if (args[0] !== "exec") return null;
			const marker = args[args.indexOf("-P") + 1]!.slice("null=".length);
			const stdin = (docker as unknown as { lastStdin: string }).lastStdin;
			script = stdin;
			if (stdin.includes("information_schema")) return { code: 0, stdout: "table_schema,table_name,reltuples\npublic,users,2\npublic,Order Items,-1\n", stderr: "" };
			return { code: 0, stdout: `id,name\n1,${marker}\n2,""\n3,"a,b"\n`, stderr: "" };
		};
		const run = docker.run.bind(docker);
		docker.run = (args, options = {}) => {
			(docker as unknown as { lastStdin: string }).lastStdin = String((options as { stdin?: string }).stdin ?? "");
			return run(args, options);
		};
		const db = new DbBrowser(docker);
		const t = { container: "yard-app-hin-db1", engine: "postgres" as const, db: { user: "app", password: "pw", database: "app" } };
		expect(await db.tables(t)).toEqual([
			{ schema: "public", name: "users", rows: 2 },
			{ schema: "public", name: "Order Items", rows: null },
		]);
		await expect(db.rows(t, "users; drop table users", 0, 50)).rejects.toMatchObject({ code: "not_found" });
		const rows = await db.rows(t, "Order Items", 0, 2);
		expect(script).toContain('FROM "public"."Order Items" LIMIT 3 OFFSET 0');
		expect(rows).toEqual({ columns: ["id", "name"], rows: [["1", null], ["2", ""]], truncated: true });
		// The password travels in the exec's environment, not its argv.
		const exec = docker.calls.findLast((c) => c[0] === "exec")!;
		expect(exec).toContain("PGPASSWORD");
		expect(exec).not.toContain("pw");

		await db.query(t, "select * from users", 500);
		expect(script).toMatch(/^BEGIN;\nSET TRANSACTION READ ONLY;\nSET LOCAL statement_timeout = '10s';\nSELECT \* FROM \(\nselect \* from users\n\) AS yard_query LIMIT 501\n;\nROLLBACK;\n$/);
		docker.handler = () => ({ code: 3, stdout: "", stderr: "psql:<stdin>:4: ERROR:  cannot execute INSERT in a read-only transaction" });
		await expect(db.query(t, "with x as (insert into users values (3) returning *) select * from x", 10)).rejects.toMatchObject({ code: "read_only" });
		await expect(db.query({ ...t, engine: "redis" }, "DEL users", 10)).rejects.toMatchObject({ code: "read_only" });
	});

	test("output parsers", () => {
		expect(parseCsv('a,b\n"x\ny","q""t"\n,\n')).toEqual([["a", "b"], ["x\ny", 'q"t'], ["", ""]]);
		expect(parseMysqlXml('<?xml version="1.0"?>\n<resultset statement="select" xmlns:xsi="x">\n  <row>\n\t<field name="id">1</field>\n\t<field name="n" xsi:nil="true" />\n\t<field name="s">a &amp; &lt;b&gt;</field>\n  </row>\n</resultset>\n')).toEqual({ columns: ["id", "n", "s"], rows: [["1", null, "a & <b>"]] });
		expect(redisRows("HGETALL", '{"f":"v"}')).toEqual({ columns: ["field", "value"], rows: [["f", "v"]] });
		expect(redisRows("HGETALL", '["f","v","g","w"]').rows).toEqual([["f", "v"], ["g", "w"]]);
		expect(redisRows("GET", "null")).toEqual({ columns: ["value"], rows: [[null]] });
	});
});

describe("source", () => {
	test("paths through a symlink count as missing; `..` never appears", () => {
		const entries = readTar(tarball({ "apps/web/index.ts": "" }, { "linked": "/etc" }));
		expect(missingPaths(entries, ["apps/web", "apps/web/index.ts", "linked/passwd", "linked", "nope", "../etc"])).toEqual(["linked/passwd", "linked", "nope", "../etc"]);
	});
});

// ---------------------------------------------------------------- several runners on one daemon

describe("a proxy of its own per runner", () => {
	const proxyRuns = (d: FakeDocker) => d.calls.filter((c) => c[0] === "run" && c.some((a) => a.startsWith("yard-proxy-")));
	const nameOf = (c: string[]) => c[c.indexOf("--name") + 1]!;
	const idOf = (dir: string) => readFileSync(join(dir, "runner-id"), "utf8").trim();
	const dynamicOf = (dir: string) => join(dir, "proxy", "dynamic");

	test("two runners with different data dirs on one daemon each keep their proxy; the second never removes the first's", async () => {
		const docker = new FakeDocker();
		const a = hostingWith(docker, fakeApi());
		const b = hostingWith(docker, fakeApi());
		try {
			expect((await a.call("hosting.configure", settings())).result.proxy).toBe("up");
			expect((await b.call("hosting.configure", settings())).result.proxy).toBe("up");
			const [ida, idb] = [idOf(a.dir), idOf(b.dir)];
			expect(ida).not.toBe(idb);
			expect(docker.running.has(`yard-proxy-${ida}`)).toBe(true);
			expect(docker.running.has(`yard-proxy-${idb}`)).toBe(true);
			expect(docker.calls.some((c) => c[0] === "rm" && c.includes(`yard-proxy-${ida}`) && docker.calls.indexOf(c) > docker.calls.findIndex((x) => x.includes(`yard-proxy-${idb}`) && x[0] === "run"))).toBe(false);
			const run = proxyRuns(docker).find((c) => nameOf(c) === `yard-proxy-${ida}`)!;
			expect(run).toContain(`yard.runner=${ida}`);
			expect(run).toContain(`yard-proxy-${ida}`);
		} finally {
			a.hosting.stop();
			b.hosting.stop();
		}
	});

	test("the id lives in dataDir/runner-id and is the same after a restart; RUNNER_HOSTING_PROXY_NAME overrides it", async () => {
		const docker = new FakeDocker();
		const first = hostingWith(docker, fakeApi());
		await first.call("hosting.configure", settings());
		first.hosting.stop();
		const id = idOf(first.dir);
		expect(id).toMatch(/^[0-9a-f]{8}$/);
		const again = hostingWith(docker, fakeApi(), first.dir);
		try {
			await again.call("hosting.configure", settings());
			expect(idOf(first.dir)).toBe(id);
			expect(again.hosting.state.proxyInfo?.name).toBe(`yard-proxy-${id}`);
		} finally {
			again.hosting.stop();
		}
		const { readRunnerId } = await import("./identity.ts");
		expect(readRunnerId(first.dir, { RUNNER_HOSTING_PROXY_NAME: "yard-proxy-Edge1" })).toBe("edge1");
	});

	test("a stopped or wrongly published container of the proxy's name is replaced, not a blocker", async () => {
		const docker = new FakeDocker();
		const dir = mkdtempSync(join(tmpdir(), "yard-hosting-"));
		const { readRunnerId } = await import("./identity.ts");
		const id = readRunnerId(dir);
		docker.plant(`yard-proxy-${id}`, { running: false, labels: { "yard.hosting": "1", "yard.runner": id }, ports: ["0.0.0.0:443:8000"], mounts: [{ source: dynamicOf(dir), destination: "/etc/traefik/dynamic" }] });
		const h = hostingWith(docker, fakeApi(), dir);
		try {
			const state = await h.call("hosting.configure", settings());
			expect(state.result).toMatchObject({ proxy: "up", lastError: null });
			expect(proxyRuns(docker).length).toBe(1);
		} finally {
			h.hosting.stop();
		}
	});

	test("a container of that name that another runner owns is never removed: this one takes another name", async () => {
		const docker = new FakeDocker();
		const dir = mkdtempSync(join(tmpdir(), "yard-hosting-"));
		const { readRunnerId } = await import("./identity.ts");
		const id = readRunnerId(dir);
		docker.plant(`yard-proxy-${id}`, { labels: { "yard.hosting": "1", "yard.runner": "someoneelse" }, mounts: [{ source: "/elsewhere/proxy/dynamic", destination: "/etc/traefik/dynamic" }] });
		const h = hostingWith(docker, fakeApi(), dir);
		try {
			const state = await h.call("hosting.configure", settings());
			expect(state.result.proxy).toBe("up");
			expect(docker.running.has(`yard-proxy-${id}`)).toBe(true);
			expect(docker.calls.some((c) => c[0] === "rm" && c.includes(`yard-proxy-${id}`))).toBe(false);
			expect(state.result.proxyInfo.name).toBe(`yard-proxy-${id}-2`);
			expect(state.result.problems.map((p: { kind: string }) => p.kind)).toContain("name_conflict");
		} finally {
			h.hosting.stop();
		}
	});

	test("a legacy yard-proxy from this data dir is adopted; one from another data dir is left alone; a stale one does not block", async () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-hosting-"));
		const mine = new FakeDocker();
		mine.plant("yard-proxy", { labels: { "yard.hosting": "1", "yard.proxy.config": "old" }, mounts: [{ source: dynamicOf(dir), destination: "/etc/traefik/dynamic" }] });
		const a = hostingWith(mine, fakeApi(), dir);
		try {
			const state = await a.call("hosting.configure", settings());
			expect(state.result).toMatchObject({ proxy: "up", proxyInfo: { adoptedLegacy: true } });
			expect(mine.running.has("yard-proxy")).toBe(false);
			expect(mine.running.has(`yard-proxy-${idOf(dir)}`)).toBe(true);
		} finally {
			a.hosting.stop();
		}
		const other = new FakeDocker();
		other.plant("yard-proxy", { labels: { "yard.hosting": "1" }, mounts: [{ source: "/srv/other/proxy/dynamic", destination: "/etc/traefik/dynamic" }] });
		const b = hostingWith(other, fakeApi());
		try {
			expect((await b.call("hosting.configure", settings())).result).toMatchObject({ proxy: "up", proxyInfo: { adoptedLegacy: false } });
			expect(other.running.has("yard-proxy")).toBe(true);
		} finally {
			b.hosting.stop();
		}
		const stale = new FakeDocker();
		stale.plant("yard-proxy", { running: false });
		const c = hostingWith(stale, fakeApi());
		try {
			expect((await c.call("hosting.configure", settings())).result.proxy).toBe("up");
		} finally {
			c.hosting.stop();
		}
	});

	test("an identical failing docker run is not repeated back to back", async () => {
		const docker = new FakeDocker();
		let fail = true;
		docker.handler = (args) => (args[0] === "run" && args.some((a) => a.startsWith("yard-proxy-")) && fail ? { code: 125, stdout: "", stderr: "docker: boom" } : null);
		const h = hostingWith(docker, fakeApi(), undefined, { retryMs: 60_000 });
		try {
			await h.call("hosting.configure", settings());
			const n = proxyRuns(docker).length;
			const again = await h.call("hosting.configure", settings());
			expect(proxyRuns(docker).length).toBe(n);
			expect(again.result.lastError).toContain("not repeated");
			fail = false;
		} finally {
			h.hosting.stop();
		}
	});

	test("a proxy removed with docker rm -f is set up again on the health check and the app networks are re-joined", async () => {
		const docker = new FakeDocker();
		const h = hostingWith(docker, fakeApi(), undefined, { retryMs: 40, healthMs: 40 });
		try {
			await h.call("hosting.configure", settings());
			expect((await h.call("app.start", request())).ok).toBe(true);
			await until(() => h.hosting.state.proxy === "up" && docker.running.has("yard-app-hin_web1") || docker.running.size > 1, 5000, "the app");
			const name = `yard-proxy-${idOf(h.dir)}`;
			const runs = proxyRuns(docker).length;
			docker.running.delete(name);
			docker.specs.delete(name);
			docker.connected.delete(name);
			await until(() => proxyRuns(docker).length > runs, 5000, "the proxy to be created again");
			await until(() => docker.calls.filter((c) => c[0] === "network" && c[1] === "connect" && c.includes("yard-net-ctr-1") && c.includes(name)).length >= 2, 5000, "the network to be joined again");
		} finally {
			h.hosting.stop();
		}
	});

	test("a proxy published on another address than the resolved one is recreated", async () => {
		const docker = new FakeDocker();
		const h = hostingWith(docker, fakeApi(), undefined, { retryMs: 40, healthMs: 40 });
		try {
			await h.call("hosting.configure", settings());
			const name = `yard-proxy-${idOf(h.dir)}`;
			const runs = proxyRuns(docker).length;
			const spec = docker.specs.get(name)!;
			docker.specs.set(name, { ...spec, ports: spec.ports.map((p) => p.replace("127.0.0.1:0", "127.0.0.1:9999")) });
			await until(() => proxyRuns(docker).length > runs, 5000, "the recreate");
			expect(docker.specs.get(name)!.ports.some((p) => p.includes("127.0.0.1:0:8000"))).toBe(true);
		} finally {
			h.hosting.stop();
		}
	});
});

describe("two orgs on one proxy", () => {
	test("one container and listen address; routes, auth and domains stay per org", async () => {
		const docker = new FakeDocker();
		const a = hostingWith(docker, fakeApi());
		expect((await a.call("hosting.configure", settings())).result).toMatchObject({ proxy: "up" });
		const proxy = a.hosting.sharedProxy()!;
		expect(proxy).not.toBeNull();
		const b = hostingWith(docker, fakeApi(), undefined, { org: "beta", proxy: () => new SharedProxy(() => a.hosting.sharedProxy(), "beta") });
		expect((await b.call("hosting.configure", settings({ domain: "beta.test" }))).result).toMatchObject({ enabled: true });
		// One proxy container, created once.
		expect(docker.calls.filter((c) => c[0] === "run" && c.some((x) => x.startsWith("yard-proxy-")))).toHaveLength(1);

		await a.call("app.start", request({ instanceId: "hin_a" }));
		await b.call("app.start", request({ instanceId: "hin_b", hosts: [{ port: "web", host: "web-p1-atlas.beta.test", visibility: "team", edge: false }] }));
		await until(() => existsSync(join(a.dir, "proxy", "dynamic", "app-o-beta--hin-b.yml")), 5000, "org B's route file");

		const dyn = join(a.dir, "proxy", "dynamic");
		const own = JSON.parse(readFileSync(join(dyn, "app-hin-a.yml"), "utf8"));
		const other = JSON.parse(readFileSync(join(dyn, "app-o-beta--hin-b.yml"), "utf8"));
		// Org A's team routes use its middleware, org B's its own: a ticket of one never passes for the other.
		expect(JSON.stringify(own)).toContain("yard-team-auth@file");
		expect(JSON.stringify(own)).not.toContain("yard-team-auth-beta");
		expect(JSON.stringify(other)).toContain("yard-team-auth-beta@file");
		const member = JSON.parse(readFileSync(join(dyn, "hosting-beta.yml"), "utf8"));
		expect(member.http.middlewares["yard-team-auth-beta"].forwardAuth.address).not.toBe(JSON.parse(readFileSync(join(dyn, "hosting.yml"), "utf8")).http.middlewares["yard-team-auth"].forwardAuth.address);
		// Instances of org B are not org A's.
		expect(proxy.published()).toEqual(["hin-a"]);
		expect(proxy.publishedFor("beta")).toEqual(["hin-b"]);
		expect(a.hosting.sharedProxy()!.publishedFor("alpha")).toEqual([]);

		// Leaving takes org B's routes and middlewares away; org A's stay.
		await proxy.detach("beta");
		expect(existsSync(join(dyn, "app-o-beta--hin-b.yml"))).toBe(false);
		expect(existsSync(join(dyn, "hosting-beta.yml"))).toBe(false);
		expect(existsSync(join(dyn, "app-hin-a.yml"))).toBe(true);
		a.hosting.stop();
		b.hosting.stop();
	});
});

describe("forward-auth ticket redirect", () => {
	const make = (scheme: "http" | "https" | ((h: string) => "http" | "https")) =>
		new ForwardAuth({ check: async () => ({ ok: true, userId: "u", expiresAt: null }), webUrl: "https://yard.test", secure: false, scheme });
	const hit = (auth: ForwardAuth, host: string, next: string) =>
		auth.handle(new Request("http://runner:7480/", { headers: { "x-forwarded-host": host, "x-forwarded-uri": `${HOSTED_AUTH_PATH}?ticket=t&next=${encodeURIComponent(next)}`, "x-forwarded-for": "203.0.113.9" } }));

	test("the accepted ticket redirects to an absolute https URL and sets the cookie", async () => {
		const r = await hit(make("https"), "app.example.com", "/dash?x=1");
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe("https://app.example.com/dash?x=1");
		expect(r.headers.get("set-cookie")).toContain(`${HOSTED_COOKIE}=`);
	});

	test("the http scheme is kept, and per-host schemes apply", async () => {
		const auth = make((h) => (h === "plain.test" ? "http" : "https"));
		expect((await hit(auth, "plain.test", "/")).headers.get("location")).toBe("http://plain.test/");
		expect((await hit(auth, "secure.test", "/a")).headers.get("location")).toBe("https://secure.test/a");
	});

	test("two apps on the same port, each its own host, land on their own https URL", async () => {
		const auth = make("https");
		const a = await hit(auth, "web-a.example.com", "/");
		const b = await hit(auth, "web-b.example.com", "/");
		expect(a.headers.get("location")).toBe("https://web-a.example.com/");
		expect(b.headers.get("location")).toBe("https://web-b.example.com/");
	});
});

describe("app container isolation", () => {
	test("a service binding a low port gets NET_BIND_SERVICE only; limits come from the runner's settings", () => {
		const args = appIsolationArgs({ kind: "service", ports: [{ port: 80 } as never] }, { memory: "512m", cpus: "0.5", pids: 256 });
		expect(args).toEqual(["--cap-drop", "ALL", "--cap-add", "NET_BIND_SERVICE", "--pids-limit", "256", "--memory", "512m", "--memory-swap", "512m", "--cpus", "0.5"]);
		expect(appIsolationArgs({ kind: "static", ports: [{ port: 8080 } as never] })).not.toContain("--cap-add");
	});
});

// ---------------------------------------------------------------- project networks and their addresses

describe("project networks and the address pool", () => {
	const db = (instanceId: string, project: string) =>
		request({ instanceId, network: `yard-net-${project.replace(/_/g, "-")}`, source: null, hosts: [], env: {}, secretNames: [], volumes: [], db: { user: "app", password: "pw-123456", database: "app" }, app: { kind: "database", engine: "postgres", name: "db", workdir: null, ports: [], containerId: project } });
	const stateOf = (api: FakeApi, id: string) => api.events.filter((e) => e.name === "app.status" && e.payload.instanceId === id).at(-1)?.payload;
	const running = (api: FakeApi, id: string) => until(() => stateOf(api, id)?.state === "running", 5000, `${id} running`);
	/** This runner's id, from the label on the proxy's network. */
	const runnerOf = (docker: FakeDocker) => [...docker.nets.entries()].find(([n]) => n.startsWith("yard-proxy-"))![1].labels["yard.runner"]!;

	async function setup(docker = new FakeDocker({ networks: true, defaultPools: 3 }), dir?: string) {
		const api = fakeApi();
		const h = hostingWith(docker, api, dir);
		expect((await h.call("hosting.configure", settings())).result).toMatchObject({ proxy: "up" });
		return { api, docker, ...h };
	}

	test("40 projects each start a database: every start succeeds, each network a /24 of the pool, none shared", async () => {
		// Docker's own pools would have run out after 3 networks here.
		const { api, docker, hosting, call } = await setup();
		try {
			for (let i = 0; i < 40; i++) expect((await call("app.start", db(`hin_db${i}`, `ctr_p${i}`))).ok).toBe(true);
			for (let i = 0; i < 40; i++) await running(api, `hin_db${i}`);
			const subnets = Array.from({ length: 40 }, (_, i) => docker.subnetOf(`yard-net-ctr-p${i}`));
			for (const s of subnets) expect(s).toMatch(/^10\.213\.\d{1,3}\.0\/24$/);
			expect(new Set(subnets).size).toBe(40);
			// The proxy's network is one of the pool's too, so no create used Docker's default pools.
			expect(docker.calls.filter((c) => c[0] === "network" && c[1] === "create").every((c) => c.includes("--subnet"))).toBe(true);
		} finally {
			hosting.stop();
		}
	});

	test("networks that are already there (by hand, another runner) are not overlapped", async () => {
		const docker = new FakeDocker({ networks: true });
		docker.addNetwork("someone-elses", "10.213.0.0/20");
		const { api, hosting, call } = await setup(docker);
		try {
			await call("app.start", db("hin_a", "ctr_a"));
			await running(api, "hin_a");
			expect(docker.subnetOf("yard-net-ctr-a")).toBe("10.213.17.0/24");
			expect(docker.subnetOf(`yard-proxy-${runnerOf(docker)}`)).toBe("10.213.16.0/24");
		} finally {
			hosting.stop();
		}
	});

	test("a network from before the update is used as it is, never recreated while an app runs on it", async () => {
		const docker = new FakeDocker({ networks: true });
		docker.addNetwork("yard-net-ctr-old", null, { "yard.hosting": "1" });
		const before = docker.subnetOf("yard-net-ctr-old");
		const { api, hosting, call } = await setup(docker);
		try {
			await call("app.start", db("hin_old", "ctr_old"));
			await running(api, "hin_old");
			expect(docker.count((c) => c[0] === "network" && (c[1] === "create" || c[1] === "rm") && c.includes("yard-net-ctr-old"))).toBe(0);
			expect(docker.subnetOf("yard-net-ctr-old")).toBe(before);
		} finally {
			hosting.stop();
		}
	});

	test("the last app of a project stopping removes its network; started again, the network and its routes come back", async () => {
		const { api, docker, hosting, call, dir } = await setup();
		try {
			await call("app.start", request({ instanceId: "hin_w", network: "yard-net-ctr-w" }));
			await call("app.start", db("hin_wdb", "ctr_w"));
			await running(api, "hin_w");
			await running(api, "hin_wdb");
			// One of two stops: the network stays for the other.
			await call("app.stop", { instanceId: "hin_wdb" });
			expect(docker.subnetOf("yard-net-ctr-w")).not.toBeNull();
			await call("app.stop", { instanceId: "hin_w" });
			expect(docker.subnetOf("yard-net-ctr-w")).toBeNull();
			// The proxy left it first, or Docker would have refused.
			expect(docker.calls.some((c) => c[0] === "network" && c[1] === "disconnect" && c.includes("yard-net-ctr-w"))).toBe(true);

			const joins = docker.count((c) => c[0] === "network" && c[1] === "connect" && c[2] === "yard-net-ctr-w");
			await call("app.start", request({ instanceId: "hin_w", network: "yard-net-ctr-w" }));
			await until(() => docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-w")) === 2 && stateOf(api, "hin_w")?.state === "running", 5000, "running again");
			expect(docker.subnetOf("yard-net-ctr-w")).toMatch(/^10\.213\./);
			expect(docker.count((c) => c[0] === "network" && c[1] === "connect" && c[2] === "yard-net-ctr-w")).toBe(joins + 1);
			expect(readFileSync(join(dir, "proxy", "dynamic", "app-hin-w.yml"), "utf8")).toContain("web-p1-atlas.preview.test");
		} finally {
			hosting.stop();
		}
	});

	test("on start, this runner's networks with no app go; one with an app, another runner's or another org's stay", async () => {
		const first = await setup(new FakeDocker({ networks: true }));
		const { docker, dir } = first;
		const runner = runnerOf(docker);
		first.hosting.stop();
		const mine = { "yard.hosting": "1", "yard.runner": runner };
		docker.addNetwork("yard-net-ctr-orphan", null, mine);
		docker.addNetwork("yard-net-ctr-live", null, mine);
		docker.plant("yard-app-hin-live");
		docker.networks.set("yard-app-hin-live", "yard-net-ctr-live");
		docker.addNetwork("yard-net-ctr-theirs", null, { "yard.hosting": "1", "yard.runner": "someone-else" });
		docker.addNetwork("yard-net-ctr-org2", null, { ...mine, "yard.org": "org_2" });
		docker.addNetwork("yard-net-ctr-unlabelled", null);

		const second = await setup(docker, dir);
		try {
			expect(docker.subnetOf("yard-net-ctr-orphan")).toBeNull();
			for (const kept of ["yard-net-ctr-live", "yard-net-ctr-theirs", "yard-net-ctr-org2", "yard-net-ctr-unlabelled", `yard-proxy-${runner}`]) expect(docker.subnetOf(kept)).not.toBeNull();
		} finally {
			second.hosting.stop();
		}
	});

	test("a create that finds no address sweeps once and tries again", async () => {
		const { api, docker, hosting, call } = await setup();
		try {
			docker.addNetwork("yard-net-ctr-gone", "10.213.200.0/24", { "yard.hosting": "1", "yard.runner": runnerOf(docker) });
			let refused = 0;
			docker.handler = (args) => {
				if (args[0] === "network" && args[1] === "create" && args.includes("yard-net-ctr-new") && docker.subnetOf("yard-net-ctr-gone")) {
					refused++;
					return { code: 1, stdout: "", stderr: "Error response from daemon: all predefined address pools have been fully subnetted" };
				}
				return null;
			};
			await call("app.start", db("hin_new", "ctr_new"));
			await running(api, "hin_new");
			expect(refused).toBe(1);
			expect(docker.subnetOf("yard-net-ctr-gone")).toBeNull();
		} finally {
			hosting.stop();
		}
	});

	test("no address left at all: the instance says so plainly, not in Docker's words", async () => {
		const { api, docker, hosting, call } = await setup();
		try {
			docker.handler = (args) => (args[0] === "network" && args[1] === "create" ? { code: 1, stdout: "", stderr: "Error response from daemon: all predefined address pools have been fully subnetted" } : null);
			expect((await call("app.start", db("hin_full", "ctr_full"))).ok).toBe(true);
			await until(() => stateOf(api, "hin_full")?.state === "error", 5000, "the error");
			const error = String(stateOf(api, "hin_full")!.error);
			expect(error).toMatch(/^The computer has no network addresses left for this project \(\d+ networks in use\)\. Stop apps of finished projects, or widen RUNNER_NETWORK_POOL on the runner\.$/);
			expect(error).not.toContain("predefined");
		} finally {
			hosting.stop();
		}
	});
});

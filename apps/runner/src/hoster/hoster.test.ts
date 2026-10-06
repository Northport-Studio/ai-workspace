/**
 * The hoster's app side with a stand-in Docker: RPC over a stand-in API
 * link, the start lifecycle (and a restart that does not build again),
 * forward-auth for `team` hosts, one route per host, log redaction and the
 * backlog file, and the data browser's refusals.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { HOSTED_AUTH_PATH, HOSTED_COOKIE, type HosterAppRequest, HosterAppRequest as HosterAppRequestSchema } from "@yard/shared/protocol";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDevice } from "../device.ts";
import { hostExec } from "../exec.ts";
import { RpcError } from "../rpc.ts";
import { appAlias } from "./apps.ts";
import { DbBrowser, checkReadQuery, parseCsv, parseMysqlXml, redisRows } from "./db.ts";
import { type HosterDaemon, startHoster } from "./daemon.ts";
import type { Docker, DockerResult, DockerStream } from "./docker.ts";
import { AppLogs, RING_LINES } from "./logs.ts";
import { missingPaths, readTar } from "./preflight.ts";
import { appRouteConfig, appRoutes } from "./proxy.ts";

const until = async (fn: () => boolean, ms = 5000, what = "a condition") => {
	const end = Date.now() + ms;
	while (!fn()) {
		if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(10);
	}
};

/** Answers docker commands from a script and records them. */
class FakeDocker implements Docker {
	calls: string[][] = [];
	envs: Record<string, string>[] = [];
	running = new Set<string>();
	handler: (args: string[]) => DockerResult | null = () => null;

	async run(args: string[], options: { env?: Record<string, string> } = {}): Promise<DockerResult> {
		this.calls.push(args);
		this.envs.push(options.env ?? {});
		const custom = this.handler(args);
		if (custom) return custom;
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const [cmd, sub] = args;
		if (cmd === "version") return ok('{"Client":{"Version":"27.0"},"Server":{"Version":"27.0"}}');
		if (cmd === "network" && sub === "inspect") return args.includes("--format") ? ok("id") : ok(JSON.stringify([{ IPAM: { Config: [{ Subnet: "172.30.0.0/16", Gateway: "127.0.0.1" }] } }]));
		if (cmd === "container" && sub === "inspect") {
			const name = args[2]!;
			if (!this.running.has(name)) return { code: 1, stdout: "[]", stderr: `Error: No such container: ${name}` };
			return ok(JSON.stringify([{ State: { Status: "running", Running: true, ExitCode: 0 }, RestartCount: 0, NetworkSettings: { Networks: { "yard-net-ctr-1": { IPAddress: "172.30.0.5" } } }, Config: { Labels: {} } }]));
		}
		if (cmd === "run") {
			this.running.add(args[args.indexOf("--name") + 1]!);
			return ok("container-id\n");
		}
		if (cmd === "rm") {
			this.running.delete(args.at(-1)!);
			return ok();
		}
		if (cmd === "stop") {
			this.running.delete(args.at(-1)!);
			return ok();
		}
		return ok();
	}

	stream(args: string[], onLine: (line: string, from: "stdout" | "stderr") => void): DockerStream {
		this.calls.push(args);
		this.envs.push({});
		if (args[0] === "logs") {
			// Follows until stopped, like `docker logs -f`.
			onLine("listening on 3000 with token sk_live_supersecret", "stdout");
			let stop = () => {};
			const done = new Promise<number>((resolve) => {
				stop = () => resolve(0);
			});
			return { stop, done };
		}
		onLine(`step: ${args.join(" ")}`, "stdout");
		return { stop() {}, done: Promise.resolve(0) };
	}

	count(pred: (a: string[]) => boolean): number {
		return this.calls.filter(pred).length;
	}
}

// ---------------------------------------------------------------- a stand-in API

interface FakeApi {
	url: string;
	hello: Record<string, unknown> | null;
	events: { name: string; payload: Record<string, unknown> }[];
	call(method: string, params: unknown): Promise<{ ok: boolean; result?: unknown; error?: { code: string; message: string } }>;
	authChecks: { ticket: string; host: string }[];
	stop(): void;
}

function fakeApi(): FakeApi {
	let socket: { send(s: string): void } | null = null;
	let next = 1;
	const waiting = new Map<string, (m: { ok: boolean; result?: unknown; error?: { code: string; message: string } }) => void>();
	const api: FakeApi = {
		url: "",
		hello: null,
		events: [],
		authChecks: [],
		call(method, params) {
			const id = `a${next++}`;
			return new Promise((resolve) => {
				waiting.set(id, resolve);
				socket!.send(JSON.stringify({ type: "rpc.req", id, method, params }));
			});
		},
		stop: () => server.stop(true),
	};
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req, srv) {
			if (srv.upgrade(req)) return;
			return new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				socket = ws;
			},
			message(ws, data) {
				const m = JSON.parse(String(data));
				if (m.type === "hello") {
					api.hello = m;
					ws.send(JSON.stringify({ type: "welcome", hosterId: "hst_test", serverTime: new Date().toISOString() }));
				} else if (m.type === "rpc.res") waiting.get(m.id)?.(m);
				else if (m.type === "event") api.events.push(m);
				else if (m.type === "rpc.req" && m.method === "auth.check") {
					api.authChecks.push(m.params);
					const ok = m.params.ticket === "good-ticket" && m.params.host === "web-p1-atlas.preview.test";
					ws.send(JSON.stringify({ type: "rpc.res", id: m.id, ok: true, result: { ok, userId: ok ? "usr_1" : null, expiresAt: ok ? Date.now() + 3_600_000 : null } }));
				}
			},
		},
	});
	api.url = `http://127.0.0.1:${server.port}`;
	return api;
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

function request(over: Partial<Omit<HosterAppRequest, "app">> & { sha?: string; app?: Record<string, unknown> } = {}): HosterAppRequest {
	const sha = over.sha ?? "aaaaaaaaaaaa1111";
	return HosterAppRequestSchema.parse({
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

// ---------------------------------------------------------------- the daemon over a link

describe("hoster daemon with Docker", () => {
	let api: FakeApi;
	let docker: FakeDocker;
	let daemon: HosterDaemon;
	let dir: string;

	beforeAll(async () => {
		api = fakeApi();
		docker = new FakeDocker();
		dir = mkdtempSync(join(tmpdir(), "yard-hoster-"));
		daemon = startHoster(
			{ apiUrl: api.url, token: "yhs_test", domain: "preview.test", listen: "127.0.0.1:0", tls: "off", webUrl: "https://yard.test" },
			{ device: () => loadDevice(dir, hostExec, { machineId: "m1", hostname: "m1" }), backoffMinMs: 50, dataDir: dir, docker, internalPort: 0, probe: { http: async () => true, tcp: async () => true }, pollMs: 10 },
		);
		await daemon.ready;
		await until(() => daemon.connected(), 5000, "the hoster to connect");
	});
	afterAll(() => {
		daemon.stop();
		api.stop();
	});

	test("hello says protocol 2 and offers apps; the proxy is started on the listen address", () => {
		expect(api.hello).toMatchObject({ protocol: 2, capabilities: { maxApps: 20 } });
		const run = docker.calls.find((c) => c[0] === "run" && c.includes("yard-proxy"))!;
		expect(run).toContain("127.0.0.1:0:8000");
		expect(run.join(" ")).not.toContain("docker.sock");
		const hosterYml = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "hoster.yml"), "utf8"));
		expect(hosterYml.http.routers["yard-catchall"]).toMatchObject({ rule: "HostRegexp(`^.+$`)", priority: 1 });
		expect(hosterYml.http.middlewares["yard-team-auth"].forwardAuth.forwardBody).toBe(false);
		const traefik = JSON.parse(readFileSync(join(dir, "proxy", "traefik.yml"), "utf8"));
		expect(traefik.entryPoints.web.transport.respondingTimeouts).toMatchObject({ readTimeout: "0s", idleTimeout: "0s" });
	});

	test("rpc: unknown methods and bad params are refused with a code", async () => {
		expect((await api.call("app.nope", {})).error?.code).toBe("unknown_method");
		expect((await api.call("app.stop", {})).error?.code).toBe("invalid_params");
	});

	test("a service starts, goes running with its routes live, and a restart with the same sha does not build", async () => {
		const req = request();
		const res = await api.call("app.start", req);
		expect(res.ok).toBe(true);
		expect(res.result).toMatchObject({ instanceId: "hin_web1", rebuilt: true });
		await until(() => api.events.some((e) => e.name === "app.status" && e.payload.state === "running"), 5000, "running");
		const states = api.events.filter((e) => e.name === "app.status" && e.payload.instanceId === "hin_web1").map((e) => e.payload.state);
		expect(states.slice(0, 4)).toEqual(["fetching", "building", "starting", "running"]);

		// The app container: on the project network with its alias, a restart policy, env values never in argv.
		const run = docker.calls.find((c) => c[0] === "run" && c.includes("yard-app-hin-web1"))!;
		expect(run).toEqual(expect.arrayContaining(["--network", "yard-net-ctr-1", "--network-alias", "web-atlas", "--restart", "on-failure:5", "-e", "API_TOKEN"]));
		expect(run.join(" ")).not.toContain("sk_live_supersecret");
		expect(run.slice(-3)).toEqual(["sh", "-c", "bun run start"]);
		expect(docker.calls.some((c) => c[0] === "create" && c.includes("bun install"))).toBe(true);

		// One route file, one router per host, each to its own port.
		const routes = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "app-hin-web1.yml"), "utf8"));
		expect(Object.values(routes.http.routers).map((r) => (r as { rule: string }).rule)).toEqual(["Host(`web-p1-atlas.preview.test`)", "Host(`web-admin-p1-atlas.preview.test`)"]);

		// Logs: streamed as events, the secret value hidden.
		await until(() => api.events.some((e) => e.name === "app.log"), 3000, "log events");
		const logged = api.events.filter((e) => e.name === "app.log").flatMap((e) => e.payload.lines as { text: string }[]);
		expect(logged.some((l) => l.text.includes("token ****"))).toBe(true);
		expect(JSON.stringify(api.events)).not.toContain("sk_live_supersecret");

		const commitsBefore = docker.count((c) => c[0] === "commit");
		const again = await api.call("app.restart", request());
		expect(again.result).toMatchObject({ rebuilt: false });
		await until(() => docker.count((c) => c[0] === "run" && c.includes("yard-app-hin-web1")) === 2, 5000, "the second run");
		expect(docker.count((c) => c[0] === "commit")).toBe(commitsBefore);
	});

	test("a source without the app's workdir is not on this branch", async () => {
		const res = await api.call("app.start", request({ instanceId: "hin_web2", sha: "bbbbbbbbbbbb2222" }));
		expect(res.error?.code).toBe("not_on_branch");
		const pre = await api.call("app.preflight", { source: { url: sourceUrl("bbbbbbbbbbbb2222"), sha: "bbbbbbbbbbbb2222" }, apps: [{ name: "web", paths: ["apps/web", "README.md"] }] });
		expect(pre.result).toEqual({ apps: [{ name: "web", missing: ["apps/web"] }] });
	});

	test("forward-auth: no ticket is sent to sign in, a ticket becomes a host-only cookie, the cookie works only on its host", async () => {
		const auth = async (host: string, uri: string, headers: Record<string, string> = {}) => {
			const hosterYml = JSON.parse(readFileSync(join(dir, "proxy", "dynamic", "hoster.yml"), "utf8"));
			const address = hosterYml.http.middlewares["yard-team-auth"].forwardAuth.address as string;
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
		expect(good.headers.get("location")).toBe("/");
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

	test("the hoster's own pages and the catch-all are served on the internal port", async () => {
		const at = (host: string) => fetch(`http://127.0.0.1:${daemon.port}/`, { headers: { host } });
		expect((await at("hello.preview.test")).status).toBe(200);
		expect((await at("nothing.preview.test")).status).toBe(404);
	});

	test("stop takes the route down; reset removes container, image, log and the volumes unless kept", async () => {
		expect((await api.call("app.stop", { instanceId: "hin_web1" })).ok).toBe(true);
		expect(() => readFileSync(join(dir, "proxy", "dynamic", "app-hin-web1.yml"))).toThrow();
		expect((await api.call("app.reset", { instanceId: "hin_web1", volumes: ["yard-vol-ctr_1-atlas-db"], keepData: true })).ok).toBe(true);
		expect(docker.calls.some((c) => c[0] === "volume")).toBe(false);
		expect(docker.calls.some((c) => c[0] === "image" && c[1] === "rm")).toBe(true);
		expect((await api.call("app.reset", { instanceId: "hin_web1", volumes: ["yard-vol-ctr_1-atlas-db"], keepData: false })).ok).toBe(true);
		expect(docker.calls.some((c) => c.join(" ") === "volume rm -f yard-vol-ctr_1-atlas-db")).toBe(true);
		const logs = await api.call("app.logs", { instanceId: "hin_web1" });
		expect(logs.result).toEqual({ lines: [] });
	});

	test("a database runs the engine image with its credentials in the environment and no published port", async () => {
		const req = request({ instanceId: "hin_db1", source: null, hosts: [], env: {}, secretNames: [], volumes: [{ volume: "yard-vol-ctr_1-atlas-db", path: "/var/lib/postgresql/data" }], db: { user: "app", password: "pw-123456", database: "app" }, app: { kind: "database", engine: "postgres", name: "db", workdir: null, ports: [] } });
		expect((await api.call("app.start", req)).result).toMatchObject({ rebuilt: false });
		await until(() => api.events.some((e) => e.payload.instanceId === "hin_db1" && e.payload.state === "running"), 5000, "the database");
		const i = docker.calls.findIndex((c) => c[0] === "run" && c.includes("yard-app-hin-db1"));
		const run = docker.calls[i]!;
		expect(run).toEqual(expect.arrayContaining(["-v", "yard-vol-ctr_1-atlas-db:/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD", "--network-alias", "db-atlas", "postgres:16"]));
		expect(run).not.toContain("-p");
		expect(docker.envs[i]!.POSTGRES_PASSWORD).toBe("pw-123456");
	});
});

describe("hoster daemon without Docker", () => {
	test("offers no apps and answers every app method with no_docker", async () => {
		const api = fakeApi();
		const dir = mkdtempSync(join(tmpdir(), "yard-hoster-"));
		const docker = new FakeDocker();
		docker.handler = (args) => (args[0] === "version" ? { code: 1, stdout: "", stderr: "Cannot connect to the Docker daemon" } : null);
		const daemon = startHoster({ apiUrl: api.url, token: "t", domain: "preview.test", listen: "127.0.0.1:0", tls: "off" }, { device: () => loadDevice(dir, hostExec, { machineId: "m2", hostname: "m2" }), backoffMinMs: 50, dataDir: dir, docker });
		try {
			await until(() => daemon.connected(), 5000, "connect");
			expect(api.hello).toMatchObject({ capabilities: { maxApps: 0 } });
			expect((await api.call("app.start", request())).error?.code).toBe("no_docker");
			expect((await api.call("app.db.tables", { instanceId: "x", engine: "postgres", db: null })).error?.code).toBe("no_docker");
			expect((await fetch(`http://127.0.0.1:${daemon.port}/`, { headers: { host: "hello.preview.test" } })).status).toBe(200);
		} finally {
			daemon.stop();
			api.stop();
		}
	});
});

// ---------------------------------------------------------------- pieces

describe("routes", () => {
	test("one router per host, each with its own Host rule and port; team hosts get forward-auth and the ticket stripped", () => {
		const routes = appRoutes(request(), "yard-app-hin-web1");
		expect(routes.map((r) => [r.host, r.port, r.team])).toEqual([
			["web-p1-atlas.preview.test", 3000, true],
			["web-admin-p1-atlas.preview.test", 3001, false],
		]);
		const config = appRouteConfig(routes) as { http: { routers: Record<string, { rule: string; middlewares?: string[]; service: string }>; services: Record<string, { loadBalancer: { servers: { url: string }[] } }> } };
		const [web, admin] = Object.values(config.http.routers);
		expect(web!.middlewares).toEqual(["yard-team-auth@file", "yard-strip-ticket@file"]);
		expect(admin!.middlewares).toBeUndefined();
		expect(config.http.services[admin!.service]!.loadBalancer.servers[0]!.url).toBe("http://yard-app-hin-web1:3001");
		// A host that could break out of the rule is dropped.
		expect(appRoutes(request({ hosts: [{ port: "web", host: "a`) || Host(`b", visibility: "public" }] }), "c")).toEqual([]);
		expect(appAlias("web", "Atlas_UI")).toBe("web-atlas-ui");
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

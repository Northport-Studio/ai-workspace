/**
 * The hoster daemon (docs/hoster.md). It keeps a link to the API
 * (`/ws/hoster`: hello with a device proof, welcome, pings, backoff), answers
 * the API's `hosterMethods` over `rpc.req`, calls `hosterApiMethods`
 * (checking a visitor's ticket), and emits `hosterEvents` (state changes and
 * log lines).
 *
 * With Docker on the machine, Traefik (proxy.ts) listens on `listen` and
 * routes app hosts to their containers; this process then serves on the
 * `yard-proxy` network's gateway address only: its own `yard.<domain>` page,
 * the built-in `hello.<domain>` app, the "no app here" catch-all, and the
 * forward-auth check for `team` hosts. Without Docker it serves `listen`
 * itself, as before, and answers every app method with `no_docker`.
 */
import {
	HOSTER_PROTOCOL_VERSION,
	hostedNames,
	type HosterApiMethod,
	hosterApiMethods,
	type HosterEvent,
	hosterEvents,
	HosterLinkMessage,
	type HosterMethod,
	hosterMethods,
	LinkCloseCode,
	type MethodParams,
	type MethodResult,
} from "@yard/shared/protocol";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { arch, cpus, hostname, platform, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { DeviceIdentity } from "../device.ts";
import { log } from "../log.ts";
import { writeFileAtomic } from "../persist.ts";
import { RpcError } from "../rpc.ts";
import { RUNNER_VERSION } from "../version.ts";
import { Apps, type Probe } from "./apps.ts";
import { defaultWebUrl, ForwardAuth } from "./auth.ts";
import { DbBrowser } from "./db.ts";
import { type Docker, dockerAvailable, dockerCli, networkGateway } from "./docker.ts";
import { AppLogs } from "./logs.ts";
import { preflight } from "./preflight.ts";
import { Proxy, PROXY_NETWORK } from "./proxy.ts";

export const HosterConfig = z.object({
	apiUrl: z.string(),
	token: z.string(),
	domain: z.string().regex(/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$|^localhost$/i, "a domain such as preview.example.com"),
	listen: z.string().default("0.0.0.0:443"),
	tls: z.enum(["off", "manual"]).default("off"),
	cert: z.string().optional(),
	key: z.string().optional(),
	/** Where visitors of `team` apps sign in; by default the API's URL without a leading `api.`. */
	webUrl: z.string().url().optional(),
	/** How many app instances this hoster offers to run (only when Docker is there). */
	maxApps: z.number().int().min(1).max(1000).optional(),
});
export type HosterConfig = z.infer<typeof HosterConfig>;

export const hosterDir = (runnerDataDir: string) => join(runnerDataDir, "hoster");
const configFile = (dir: string) => join(dir, "hoster.json");

export function loadHosterConfig(dir: string): HosterConfig | null {
	const file = configFile(dir);
	if (!existsSync(file)) return null;
	const parsed = HosterConfig.safeParse(JSON.parse(readFileSync(file, "utf8")));
	return parsed.success ? parsed.data : null;
}

/** The token is in here: 0600, like the runner's own config. */
export function saveHosterConfig(dir: string, config: HosterConfig): void {
	writeFileAtomic(configFile(dir), `${JSON.stringify(config, null, 2)}\n`, 0o600);
}

const page = (title: string, body: string) =>
	`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:22px">${title}</h1><p>${body}</p></main>`;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const DEFAULT_MAX_APPS = 20;
/** Where the daemon listens behind the proxy, on the proxy network's gateway. */
const DEFAULT_INTERNAL_PORT = 7480;
const API_CALL_TIMEOUT_MS = 15_000;

export interface HosterDaemon {
	hosterId: () => string | null;
	connected: () => boolean;
	fatal: () => string | null;
	/** The port this process serves on (`listen` without Docker, the internal one behind the proxy). */
	readonly port: number;
	/** Resolves once Docker was looked for and the server is up. */
	ready: Promise<void>;
	/** Calls the API over the link. */
	callApi<M extends HosterApiMethod>(method: M, params: MethodParams<typeof hosterApiMethods, M>): Promise<MethodResult<typeof hosterApiMethods, M>>;
	stop(): void;
}

export interface HosterOptions {
	device: () => Promise<DeviceIdentity>;
	backoffMinMs?: number;
	/** `<runner data>/hoster`: app state, sources, logs and the proxy's files. */
	dataDir?: string;
	/** The Docker CLI; tests pass a fake. */
	docker?: Docker;
	/** Overrides for tests. */
	internalPort?: number;
	probe?: Probe;
	fetcher?: typeof fetch;
	pollMs?: number;
}

/** The handlers, one per `hosterMethods` entry, typed by the contract. */
type Handlers = { [M in HosterMethod]: (params: z.output<(typeof hosterMethods)[M]["params"]>) => Promise<z.input<(typeof hosterMethods)[M]["result"]>> };

export function startHoster(config: HosterConfig, options: HosterOptions): HosterDaemon {
	let hosterId: string | null = null;
	let ws: WebSocket | null = null;
	let stopped = false;
	let fatal: string | null = null;
	let backoff = options.backoffMinMs ?? 1000;
	let pinger: ReturnType<typeof setInterval> | null = null;
	let nextId = 1;
	const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

	const domain = config.domain.toLowerCase();
	const dataDir = options.dataDir ?? join(tmpdir(), "yard-hoster");
	const docker = options.docker ?? dockerCli();
	let hasDocker = false;
	let apps: Apps | null = null;
	let db: DbBrowser | null = null;
	let server: ReturnType<typeof Bun.serve> | null = null;
	let auth: ForwardAuth | null = null;
	/** The forward-auth path: unguessable, so a visitor cannot reach it through the catch-all. */
	const authPath = `/__yard_forward_auth/${crypto.randomUUID()}`;

	const send = (m: HosterLinkMessage) => {
		if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
	};
	const emit = <E extends HosterEvent>(name: E, payload: z.input<(typeof hosterEvents)[E]>) => {
		if (hosterId) send({ type: "event", name, payload });
	};
	const callApi = <M extends HosterApiMethod>(method: M, params: MethodParams<typeof hosterApiMethods, M>): Promise<MethodResult<typeof hosterApiMethods, M>> =>
		new Promise((resolve, reject) => {
			if (!hosterId || ws?.readyState !== WebSocket.OPEN) return reject(new RpcError("link_closed", "not connected to the API"));
			const id = `h${nextId++}`;
			const timer = setTimeout(() => {
				pending.delete(id);
				reject(new RpcError("timeout", `${method} timed out`));
			}, API_CALL_TIMEOUT_MS);
			pending.set(id, {
				resolve: (value) => {
					const parsed = hosterApiMethods[method].result.safeParse(value);
					if (parsed.success) resolve(parsed.data as MethodResult<typeof hosterApiMethods, M>);
					else reject(new RpcError("invalid_result", `${method} returned an unexpected shape`));
				},
				reject,
				timer,
			});
			send({ type: "rpc.req", id, method, params });
		});
	const dropPending = () => {
		for (const [, p] of pending) {
			clearTimeout(p.timer);
			p.reject(new RpcError("link_closed", "the link closed"));
		}
		pending.clear();
	};

	const logs = new AppLogs(join(dataDir, "logs"), (instanceId, lines) => emit("app.log", { instanceId, lines }));

	const needApps = (): Apps => {
		if (!hasDocker || !apps) throw new RpcError("no_docker", "this hoster cannot run apps: Docker is not available on its machine (see yard hoster doctor)");
		return apps;
	};
	const dbTarget = (p: { instanceId: string; engine: "postgres" | "mysql" | "redis"; db: { user: string; password: string; database: string } | null }) => {
		const a = needApps();
		const known = a.kindOf(p.instanceId);
		if (known.kind && (known.kind !== "database" || (known.engine && known.engine !== p.engine))) throw new RpcError("not_a_database", "this app is not that database");
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(p.instanceId)) throw new RpcError("invalid_params", "an instance id");
		return { container: hostedNames.container(p.instanceId), engine: p.engine, db: p.db };
	};
	const handlers: Handlers = {
		"app.start": (p) => needApps().start(p),
		"app.restart": (p) => needApps().start(p),
		"app.stop": async (p) => {
			await needApps().stop(p.instanceId);
			return { ok: true as const };
		},
		"app.reset": async (p) => {
			await needApps().reset(p.instanceId, p.volumes, p.keepData);
			return { ok: true as const };
		},
		"app.network.remove": async (p) => {
			await needApps().removeNetwork(p.network);
			return { ok: true as const };
		},
		"app.status": async (p) => ({ instances: await needApps().status(p.instanceIds) }),
		"app.logs": async (p) => {
			needApps();
			return { lines: logs.lines(p.instanceId, p.since, p.tail) };
		},
		"app.preflight": async (p) => {
			needApps();
			return preflight(dataDir, p.source, p.apps, options.fetcher);
		},
		"app.db.tables": async (p) => {
			const target = dbTarget(p);
			return { tables: await db!.tables(target) };
		},
		"app.db.rows": async (p) => {
			const target = dbTarget(p);
			return db!.rows(target, p.table, p.offset, p.limit);
		},
		"app.db.query": async (p) => {
			const target = dbTarget(p);
			return db!.query(target, p.sql, p.limit);
		},
	};

	const handleRequest = async (id: string, method: string, raw: unknown) => {
		try {
			const def = (hosterMethods as Record<string, { params: z.ZodType }>)[method];
			const handler = (handlers as Record<string, (p: unknown) => Promise<unknown>>)[method];
			if (!def || !handler) throw new RpcError("unknown_method", `unknown method ${method}`);
			const params = def.params.safeParse(raw);
			if (!params.success) throw new RpcError("invalid_params", params.error.issues[0]?.message ?? "invalid params");
			send({ type: "rpc.res", id, ok: true, result: await handler(params.data) });
		} catch (err) {
			const code = err instanceof RpcError ? err.code : "internal";
			const message = err instanceof Error ? err.message : String(err);
			if (!(err instanceof RpcError)) log.error("hoster_rpc_failed", { method, error: message });
			send({ type: "rpc.res", id, ok: false, error: { code, message } });
		}
	};

	const serveFetch = (req: Request): Response | Promise<Response> => {
		const url = new URL(req.url);
		if (auth && url.pathname === authPath) return auth.handle(req);
		const name = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
		const headers = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
		if (name === `yard.${domain}` || name === domain) {
			if (url.pathname === "/healthz") return Response.json({ hoster: "yard", version: RUNNER_VERSION, connected: hosterId !== null, docker: hasDocker });
			return new Response(page("Yard hoster", `This machine serves previews under <code>*.${domain}</code>. ${hosterId ? "It is connected." : "It is not connected to Yard right now."}`), { headers });
		}
		if (name === `hello.${domain}`) return new Response(page("It works", `<code>${escapeHtml(name)}</code> reached this hoster: the wildcard DNS record, the certificate and the routing are right.`), { headers });
		return new Response(page("No app here", `Nothing is published at <code>${escapeHtml(name || "this address")}</code>.`), { status: 404, headers });
	};

	const lastColon = config.listen.lastIndexOf(":");
	const [listenHost, listenPort] = [config.listen.slice(0, lastColon), Number(config.listen.slice(lastColon + 1))];

	/** Docker or not, then the server (and the proxy), then the link. */
	const init = async () => {
		mkdirSync(dataDir, { recursive: true, mode: 0o700 });
		hasDocker = await dockerAvailable(docker);
		if (stopped) return;
		if (!hasDocker) {
			log.warn("hoster_no_docker", { note: "apps cannot run here until Docker is installed; serving the domain directly" });
			server = Bun.serve({
				hostname: listenHost || "0.0.0.0",
				port: listenPort,
				...(config.tls === "manual" && config.cert && config.key ? { tls: { cert: readFileSync(config.cert, "utf8"), key: readFileSync(config.key, "utf8") } } : {}),
				fetch: serveFetch,
			});
			return;
		}
		const proxy = new Proxy(docker, join(dataDir, "proxy"));
		await proxy.ensureNetwork();
		const gateway = await networkGateway(docker, PROXY_NETWORK);
		if (!gateway) throw new Error(`the ${PROXY_NETWORK} network has no gateway address`);
		const webUrl = config.webUrl ?? defaultWebUrl(config.apiUrl);
		auth = new ForwardAuth({
			check: (ticket, host) => callApi("auth.check", { ticket, host }),
			webUrl,
			secure: config.tls !== "off",
			scheme: domain === "localhost" || domain.endsWith(".localhost") ? "http" : "https",
		});
		// The gateway address: containers (the proxy) reach it, the internet does not.
		server = Bun.serve({ hostname: gateway, port: options.internalPort ?? DEFAULT_INTERNAL_PORT, fetch: serveFetch });
		await proxy.start({ domain, listen: config.listen, tls: config.tls, cert: config.cert, key: config.key, daemonUrl: `http://${gateway}:${server.port}`, authPath });
		apps = new Apps({ docker, dir: dataDir, logs, proxy, emitStatus: (s) => emit("app.status", s), probe: options.probe, fetcher: options.fetcher, pollMs: options.pollMs });
		db = new DbBrowser(docker);
		await apps.reconcile();
		log.info("hoster_proxy_ready", { listen: config.listen, internal: `${gateway}:${server.port}` });
	};

	let lastFrameAt = Date.now();
	const retry = () => {
		if (stopped) return;
		setTimeout(() => void connect(), backoff);
		backoff = Math.min(30_000, backoff * 2);
	};

	const connect = async () => {
		if (stopped) return;
		// The device first: without it there is nothing to prove, so try again later instead of giving up.
		let device: DeviceIdentity;
		try {
			device = await options.device();
		} catch (err) {
			log.error("hoster_device_unavailable", { error: String(err), retryInMs: backoff });
			return retry();
		}
		// Docker may have come (or gone) since the last connection: the hello says what this machine can do now.
		if (apps) hasDocker = await dockerAvailable(docker);
		const socket = new WebSocket(`${config.apiUrl.replace(/^http/, "ws").replace(/\/$/, "")}/ws/hoster`, { headers: { authorization: `Bearer ${config.token}` } } as never);
		ws = socket;
		lastFrameAt = Date.now();
		socket.addEventListener("open", () => {
			const total = cpus().length;
			send({
				type: "hello",
				protocol: HOSTER_PROTOCOL_VERSION,
				version: RUNNER_VERSION,
				domain,
				tls: config.tls,
				capabilities: { maxApps: hasDocker && apps ? (config.maxApps ?? DEFAULT_MAX_APPS) : 0, buildCpus: total, memoryMb: Math.round(totalmem() / 1048576), os: platform(), arch: arch(), hostname: hostname().slice(0, 255) },
				device: device.info,
			});
		});
		socket.addEventListener("message", async (event) => {
			lastFrameAt = Date.now();
			let raw: unknown;
			try {
				raw = JSON.parse(String(event.data));
			} catch {
				return;
			}
			const parsed = HosterLinkMessage.safeParse(raw);
			if (!parsed.success) return;
			const m = parsed.data;
			if (m.type === "challenge") send({ type: "proof", signature: await device.sign(m.nonce) });
			else if (m.type === "welcome") {
				hosterId = m.hosterId;
				backoff = options.backoffMinMs ?? 1000;
				log.info("hoster_connected", { hosterId, domain, docker: hasDocker });
				pinger = setInterval(() => send({ type: "ping", t: Date.now() }), 10_000);
			} else if (m.type === "ping") send({ type: "pong", t: m.t });
			else if (m.type === "rpc.req") void handleRequest(m.id, m.method, m.params);
			else if (m.type === "rpc.res") {
				const p = pending.get(m.id);
				if (!p) return;
				pending.delete(m.id);
				clearTimeout(p.timer);
				if (m.ok) p.resolve(m.result);
				else p.reject(new RpcError(m.error?.code ?? "error", m.error?.message));
			}
		});
		socket.addEventListener("close", (event) => {
			if (ws !== socket) return;
			hosterId = null;
			dropPending();
			if (pinger) clearInterval(pinger);
			if (stopped) return;
			if ([LinkCloseCode.tokenRejected, LinkCloseCode.deviceRejected, LinkCloseCode.versionMismatch, LinkCloseCode.helloInvalid].includes(event.code as never)) {
				fatal = event.code === LinkCloseCode.deviceRejected ? "this hoster is pinned to another machine; an org admin can Reset device on the Hosters page" : event.code === LinkCloseCode.tokenRejected ? "the API rejected this hoster's token" : `the API refused the connection (${event.code} ${event.reason})`;
				log.error("hoster_fatal", { code: event.code, reason: event.reason });
				return;
			}
			log.warn("hoster_link_closed", { code: event.code, retryInMs: backoff });
			retry();
		});
	};
	const ready = init().then(
		() => {
			if (stopped) return void server?.stop(true);
			if (server) log.info("hoster_listening", { listen: config.listen, port: server.port, tls: config.tls, domain, docker: hasDocker });
			void connect();
		},
		(err) => {
			fatal = `the hoster could not start: ${err instanceof Error ? err.message : String(err)}`;
			log.error("hoster_start_failed", { error: String(err) });
		},
	);
	// The API pings every 10 s: a link that has been quiet for 35 s is dead (a half-open socket says nothing), so it is
	// dropped and dialled again, as the runner does.
	const watchdog = setInterval(() => {
		if (ws && hosterId && Date.now() - lastFrameAt > 35_000) {
			log.warn("hoster_link_silent", { ms: Date.now() - lastFrameAt });
			ws.close(4000, "silence");
		}
	}, 5_000);

	return {
		hosterId: () => hosterId,
		connected: () => hosterId !== null,
		fatal: () => fatal,
		get port() {
			return server?.port ?? listenPort;
		},
		ready,
		callApi,
		stop() {
			stopped = true;
			clearInterval(watchdog);
			if (pinger) clearInterval(pinger);
			dropPending();
			ws?.close(1000, "hoster stopping");
			apps?.close();
			logs.stop();
			server?.stop(true);
		},
	};
}

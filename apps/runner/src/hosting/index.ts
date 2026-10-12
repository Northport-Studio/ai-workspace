/**
 * Hosting: the runner feature that runs a project's apps behind its own proxy
 * (docs/hosting.md). It has no link of its own: the API turns it on, off or
 * changes it with `hosting.configure` (on welcome and after every change), its
 * handlers sit on the runner's RPC registry, and it reports `hosting.state`.
 *
 * With Docker on the machine, Traefik (proxy.ts) listens on `listen` and
 * routes app hosts to their containers; the runner serves its own pages on the
 * `yard-proxy` network's gateway address only: `yard.<domain>`, the built-in
 * `hello.<domain>`, the "no app here" catch-all, the forward-auth check for
 * `team` hosts, the edge-signature check for proxy mode, and
 * `/.well-known/yard-runner` (a proxy-mode origin proving it is this runner).
 *
 * Free names on the public edge come in through the tunnel (tunnel.ts) or, in
 * proxy mode, from the edge with its signature. The edge runner itself runs
 * the edge server (edge.ts) and no apps.
 *
 * Turning hosting off stops the app containers and removes the proxy; the
 * volumes stay until the apps are reset.
 */
import {
	directProofMessage,
	EDGE_SIGNATURE_HEADER,
	edgeSignature,
	type HostingSettings,
	type HostingState,
	type HostedInstanceStatus,
	hostedNames,
	type DbCredentials,
	fillSealed,
	type HostedAppRequest,
	type SealedValue,
} from "@yard/shared/protocol";
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { connect as tlsConnect } from "node:tls";
import { join } from "node:path";
import type { HostingLocal } from "../config.ts";
import type { DeviceIdentity } from "../device.ts";
import { log } from "../log.ts";
import { type ApiChannel, type MethodHandler, RpcError, type RpcRegistry } from "../rpc.ts";
import { writeFileAtomic } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";
import { Apps, type Probe } from "./apps.ts";
import { ForwardAuth } from "./auth.ts";
import { DbBrowser } from "./db.ts";
import { type Docker, dockerAvailable, dockerCli, networkGateway } from "./docker.ts";
import { EdgeServer } from "./edge.ts";
import { AppLogs } from "./logs.ts";
import { preflight } from "./preflight.ts";
import { domainOf, type HostingProxy, ownDomains, Proxy, PROXY_NETWORK, type ProxySettings } from "./proxy.ts";
import { TunnelClient } from "./tunnel.ts";

export const DEFAULT_MAX_APPS = 20;

/** What `hosting.json` in the hosting directory holds: the last settings and state, for the CLI. */
export interface HostingSnapshot {
	at: string;
	settings: HostingSettings | null;
	state: HostingState;
	tunnelError: string | null;
}
export const snapshotFile = (dataDir: string) => join(dataDir, "hosting.json");

export function readSnapshot(dataDir: string): HostingSnapshot | null {
	try {
		return JSON.parse(readFileSync(snapshotFile(dataDir), "utf8")) as HostingSnapshot;
	} catch {
		return null;
	}
}
/** Where the runner's own pages listen behind the proxy, on the proxy network's gateway. */
const DEFAULT_INTERNAL_PORT = 7480;
/** Where the edge server listens behind the proxy (the edge runner only). */
const DEFAULT_EDGE_PORT = 7482;
/** `hosting.configure` answers within this long; slower work (pulling Traefik) goes on and is reported by `hosting.state`. */
const CONFIGURE_ANSWER_MS = 20_000;
/** How far apart the edge's clock and this one may be for a signature to count. */
const EDGE_SKEW_S = 300;

export interface HostingOptions {
	/** `<runner data>/hosting`: app state, sources, logs and the proxy's files. */
	dataDir: string;
	local: HostingLocal;
	api: () => ApiChannel;
	runnerId: () => string | null;
	device: () => DeviceIdentity | null;
	/** The API's ticket keys (`welcome.directKeys`), for tunnel tickets on the edge. */
	keys: () => { kid: string; publicKey: string }[];
	/** Opens a secret sealed to an org vault this runner holds (decision 22); app env and database credentials come sealed. */
	open?: (value: SealedValue) => Promise<string>;
	/** Tests: a stand-in Docker, proxy, health probe and source fetcher, and ports. */
	docker?: Docker;
	proxy?: (dir: string, docker: Docker) => HostingProxy;
	probe?: Probe;
	fetcher?: typeof fetch;
	pollMs?: number;
	internalPort?: number;
	edgePort?: number;
	tunnelBackoffMs?: number;
	edgeUsageMs?: number;
}


const page = (title: string, body: string) =>
	`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:22px">${title}</h1><p>${body}</p></main>`;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isLocalName = (d: string) => d === "localhost" || d.endsWith(".localhost") || d.endsWith(".test");

export class Hosting {
	private settings: HostingSettings | null = null;
	private readonly docker: Docker;
	private hasDocker: boolean | null = null;
	private proxy: HostingProxy | null = null;
	private apps: Apps | null = null;
	private db: DbBrowser | null = null;
	private auth: ForwardAuth | null = null;
	private server: ReturnType<typeof Bun.serve> | null = null;
	private serverHost: string | null = null;
	private edge: EdgeServer | null = null;
	private tunnel: TunnelClient | null = null;
	private readonly logs: AppLogs;
	private chain: Promise<unknown> = Promise.resolve();
	private current: HostingState;
	/** The forward-auth paths: unguessable, so a visitor cannot reach them through the catch-all. */
	private readonly authPath = `/__yard_forward_auth/${crypto.randomUUID()}`;
	private readonly edgeAuthPath = `/__yard_edge_auth/${crypto.randomUUID()}`;

	constructor(private readonly o: HostingOptions) {
		this.docker = o.docker ?? dockerCli();
		this.logs = new AppLogs(join(o.dataDir, "logs"), (instanceId, lines) => this.emit("app.log", { instanceId, lines }));
		this.current = { enabled: false, docker: false, proxy: "off", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 0, lastError: null };
	}

	/** The state as it would go out now. */
	get state(): HostingState {
		return { ...this.current, tunnels: this.edge ? this.edge.tunnelCount : null, tunnel: this.tunnel ? (this.tunnel.connected ? "connected" : this.current.tunnel) : "off" };
	}

	/** Where the runner's own pages listen (tests reach them directly), or null. */
	get internalPort(): number | null {
		return this.server?.port ?? null;
	}

	/** The paths Traefik's middlewares call, for tests. */
	get checkPaths(): { auth: string; edge: string } {
		return { auth: this.authPath, edge: this.edgeAuthPath };
	}

	/** The edge server's port (tests reach it directly), or null. */
	get edgePort(): number | null {
		return this.edge?.port ?? null;
	}

	/** Why the tunnel last failed, for the doctor. */
	get tunnelError(): string | null {
		return this.tunnel?.lastError ?? null;
	}

	private emit(name: "app.log" | "app.status" | "hosting.state", payload: unknown): void {
		try {
			this.o.api().emit(name as never, payload as never);
		} catch {
			// Not connected: the next welcome sends the settings again, and `app.status` is read back then.
		}
	}

	private update(patch: Partial<HostingState>): void {
		this.current = { ...this.current, ...patch };
		this.emit("hosting.state", this.state);
		// For `yard runner hosting status | doctor`, which run in another process: the settings (never the edge key) and the state.
		try {
			mkdirSync(this.o.dataDir, { recursive: true, mode: 0o700 });
			const s = this.settings;
			const snapshot: HostingSnapshot = { at: new Date().toISOString(), settings: s ? { ...s, public: s.public ? { ...s.public, edgeKey: null } : null } : null, state: { ...this.state, originCertificate: null }, tunnelError: this.tunnelError };
			writeFileAtomic(snapshotFile(this.o.dataDir), `${JSON.stringify(snapshot, null, 2)}\n`, 0o600);
		} catch {
			// A read-only or full disk only costs the CLI its view.
		}
	}

	/** What this machine offers for hosting, for the hello (`capabilities.hosting`). */
	async capabilities(): Promise<{ docker: boolean; maxApps: number }> {
		this.hasDocker = await dockerAvailable(this.docker);
		return { docker: this.hasDocker, maxApps: this.hasDocker ? (this.settings?.maxApps ?? DEFAULT_MAX_APPS) : 0 };
	}

	// ---- configure ----

	/** `hosting.configure`: applied in order; answers once done, or after a while with the state so far (and reports the rest). */
	async configure(settings: HostingSettings): Promise<HostingState> {
		const run = this.chain.catch(() => {}).then(() => this.apply(settings));
		this.chain = run;
		await Promise.race([run.catch(() => {}), Bun.sleep(CONFIGURE_ANSWER_MS)]);
		return this.state;
	}

	private async apply(s: HostingSettings): Promise<void> {
		const before = this.settings;
		this.settings = s;
		try {
			if (!s.enabled) {
				if (before?.enabled || this.proxy || this.edge) await this.disable();
				this.update({ enabled: false, proxy: "off", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", lastError: null, maxApps: 0 });
				return;
			}
			const docker = await dockerAvailable(this.docker);
			this.hasDocker = docker;
			this.update({ enabled: true, docker, maxApps: docker && !s.edge ? (s.maxApps ?? DEFAULT_MAX_APPS) : 0, lastError: null });
			if (!docker) {
				// Without Docker no app runs; an edge still forwards, serving `listen` itself (development, tests).
				await this.stopProxyParts();
				if (s.edge) this.startEdge(s, this.listenHost(), this.listenPort(), false);
				else this.stopEdge();
				this.stopTunnel();
				this.update({ proxy: "off", ports: s.edge && this.edge ? [`${this.listenHost()}:${this.edge.port}`] : [], certificate: s.edge && this.o.local.cert ? "manual" : "none", lastError: s.edge ? null : "Docker is not available on this machine: apps cannot run (yard runner hosting doctor)." });
				return;
			}
			this.update({ proxy: "starting" });
			mkdirSync(this.o.dataDir, { recursive: true, mode: 0o700 });
			const proxy = (this.proxy ??= this.o.proxy ? this.o.proxy(join(this.o.dataDir, "proxy"), this.docker) : new Proxy(this.docker, join(this.o.dataDir, "proxy")));
			await proxy.ensureNetwork();
			const gateway = await networkGateway(this.docker, PROXY_NETWORK);
			if (!gateway) throw new Error(`the ${PROXY_NETWORK} network has no gateway address`);
			this.startServer(gateway);
			if (s.edge) this.startEdge(s, gateway, this.o.edgePort ?? DEFAULT_EDGE_PORT, true);
			else this.stopEdge();
			const isEdge = !!s.edge;
			const settings: ProxySettings = {
				domain: isEdge ? null : s.domain,
				domains: isEdge ? [] : (s.domains ?? []),
				listen: this.o.local.listen,
				tls: s.tls,
				cert: this.o.local.cert,
				key: this.o.local.key,
				acmeEmail: this.o.local.acmeEmail,
				dnsTokenFile: this.o.local.dnsTokenFile,
				edge: !isEdge && s.public ? { domain: s.public.edgeDomain, mode: s.public.mode } : null,
				edgeServer: isEdge && this.edge ? { domain: s.edge!.domain, url: `http://${gateway}:${this.edge.port}` } : null,
				tunnelPort: this.o.local.tunnelPort,
				daemonUrl: `http://${gateway}:${this.server!.port}`,
				authPath: this.authPath,
				edgeAuthPath: this.edgeAuthPath,
			};
			this.auth = new ForwardAuth({
				check: (ticket, host) => this.o.api().call("auth.check", { ticket, host }),
				webUrl: this.o.local.webUrl ?? s.webUrl,
				// Edge names are https at the edge, whatever this runner serves.
				secure: (host) => (s.public && host.endsWith(`.${s.public.edgeDomain}`) ? !isLocalName(s.public.edgeDomain) : s.tls !== "off"),
				scheme: (host) => {
					if (s.public && host.endsWith(`.${s.public.edgeDomain}`)) return isLocalName(s.public.edgeDomain) ? "http" : "https";
					const own = domainOf(host, { domain: s.domain, domains: s.domains ?? [] }) ?? s.domain;
					return own && (own === "localhost" || own.endsWith(".localhost")) ? "http" : "https";
				},
			});
			await proxy.start(settings);
			if (!isEdge) {
				this.apps ??= new Apps({ docker: this.docker, dir: this.o.dataDir, logs: this.logs, proxy, emitStatus: (st: HostedInstanceStatus) => this.emit("app.status", st), probe: this.o.probe, fetcher: this.o.fetcher, pollMs: this.o.pollMs });
				this.db ??= new DbBrowser(this.docker);
				if (!before?.enabled) await this.apps.reconcile();
			}
			const ports = [this.o.local.listen, ...(s.tls === "http01" ? [`${this.listenHost()}:80`] : []), ...(settings.edge?.mode === "tunnel" ? [`127.0.0.1:${this.o.local.tunnelPort}`] : [])];
			this.update({ proxy: (await proxy.running()) ? "up" : "down", ports, certificate: s.tls === "manual" ? "manual" : s.tls === "off" ? (settings.edge?.mode === "proxy" ? "self-signed" : "none") : "acme" });
			if (settings.edge?.mode === "tunnel") this.startTunnel(proxy);
			else this.stopTunnel();
			// Read in the background: Traefik may take a moment to answer, and the result goes out as `hosting.state`.
			if (settings.edge?.mode === "proxy") void this.readOriginCertificate(proxy, settings.edge.domain, s);
			else this.update({ originCertificate: null, fingerprint: null });
			log.info("hosting_configured", { domain: s.domain, tls: s.tls, edge: isEdge ? s.edge!.domain : null, public: settings.edge, listen: this.o.local.listen });
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			log.error("hosting_configure_failed", { error: message });
			this.update({ proxy: "down", lastError: message.slice(0, 1000) });
		}
	}

	private listenHost(): string {
		const l = this.o.local.listen;
		return l.slice(0, l.lastIndexOf(":")) || "0.0.0.0";
	}

	private listenPort(): number {
		const l = this.o.local.listen;
		return Number(l.slice(l.lastIndexOf(":") + 1));
	}

	/** Proxy mode: the certificate the edge must see at this origin is the proxy's own, read from it as the edge would. */
	private async readOriginCertificate(proxy: HostingProxy, edgeDomain: string, s: HostingSettings): Promise<void> {
		const address = proxy.originAddress();
		if (!address) return;
		const [host, port] = [address.slice(0, address.lastIndexOf(":")), Number(address.slice(address.lastIndexOf(":") + 1))];
		for (let attempt = 0; attempt < 20; attempt++) {
			const got = await new Promise<{ pem: string; fingerprint: string } | null>((resolve) => {
				const socket = tlsConnect({ host, port, servername: `origin-check.${edgeDomain}`, rejectUnauthorized: false }, () => {
					const cert = socket.getPeerCertificate(true);
					socket.end();
					if (!cert?.raw) return resolve(null);
					const b64 = cert.raw.toString("base64").replace(/(.{64})/g, "$1\n");
					resolve({ pem: `-----BEGIN CERTIFICATE-----\n${b64}${b64.endsWith("\n") ? "" : "\n"}-----END CERTIFICATE-----\n`, fingerprint: cert.fingerprint256 });
				});
				socket.setTimeout(3000, () => {
					socket.destroy();
					resolve(null);
				});
				socket.on("error", () => resolve(null));
			});
			if (this.settings !== s) return;
			if (got) return this.update({ certificate: "self-signed", originCertificate: got.pem, fingerprint: got.fingerprint });
			await Bun.sleep(500);
		}
		if (this.settings !== s) return;
		this.update({ lastError: `The proxy does not answer https on ${address}: the edge cannot reach this runner in proxy mode.` });
	}

	private startServer(hostname: string): void {
		if (this.server && this.serverHost === hostname) return;
		this.server?.stop(true);
		this.serverHost = hostname;
		this.server = Bun.serve({ hostname, port: this.o.internalPort ?? DEFAULT_INTERNAL_PORT, fetch: (req) => this.serve(req) });
	}

	private startEdge(s: HostingSettings, hostname: string, port: number, behindProxy: boolean): void {
		const edge = s.edge!;
		if (this.edge) {
			this.edge.setLimits(edge.limits);
			return;
		}
		const tls = !behindProxy && s.tls === "manual" && this.o.local.cert && this.o.local.key && existsSync(this.o.local.cert) ? { cert: readFileSync(this.o.local.cert, "utf8"), key: readFileSync(this.o.local.key, "utf8") } : null;
		this.edge = new EdgeServer({ domain: edge.domain, limits: edge.limits, api: this.o.api, keys: this.o.keys, hostname, port, tls, behindProxy, usageEveryMs: this.o.edgeUsageMs });
		log.info("hosting_edge_listening", { domain: edge.domain, at: `${hostname}:${this.edge.port}` });
	}

	private stopEdge(): void {
		this.edge?.stop();
		this.edge = null;
	}

	private startTunnel(proxy: HostingProxy): void {
		if (this.tunnel) return this.tunnel.restart();
		this.tunnel = new TunnelClient({
			ticket: () => this.o.api().call("hosting.edgeTicket", {}),
			entrypoint: () => proxy.tunnelEntrypoint(),
			onState: (tunnel) => this.update({ tunnel }),
			backoffMinMs: this.o.tunnelBackoffMs,
		});
		this.tunnel.start();
	}

	private stopTunnel(): void {
		this.tunnel?.stop();
		this.tunnel = null;
	}

	private async stopProxyParts(): Promise<void> {
		await this.proxy?.stop().catch(() => {});
		this.server?.stop(true);
		this.server = null;
		this.serverHost = null;
	}

	/** Hosting off: app containers stop, the proxy goes; volumes, images and route files stay. */
	private async disable(): Promise<void> {
		this.stopTunnel();
		this.stopEdge();
		if (this.apps) {
			for (const id of this.apps.known()) await this.apps.stop(id).catch((err) => log.warn("hosting_stop_failed", { instanceId: id, error: String(err) }));
		}
		await this.stopProxyParts();
		log.info("hosting_disabled", { note: "app containers stopped and the proxy removed; volumes are kept until the apps are reset" });
	}

	/** The runner stops (not hosting turned off): servers and the tunnel go, containers keep running. */
	stop(): void {
		this.stopTunnel();
		this.stopEdge();
		this.apps?.close();
		this.logs.stop();
		this.server?.stop(true);
		this.server = null;
	}

	// ---- the runner's own pages ----

	/** Proxy mode: a request from the edge carries its signature over time, host, method and path. */
	private async edgeSigned(req: Request): Promise<boolean> {
		const key = this.settings?.public?.edgeKey;
		const given = req.headers.get(EDGE_SIGNATURE_HEADER) ?? "";
		const t = Number(given.split(".")[0]);
		if (!key || !Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > EDGE_SKEW_S) return false;
		const host = (req.headers.get("x-forwarded-host") ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");
		const method = req.headers.get("x-forwarded-method") ?? "GET";
		const uri = req.headers.get("x-forwarded-uri") ?? "/";
		const expected = Buffer.from(await edgeSignature(key, t, host, method, uri));
		const got = Buffer.from(given);
		return expected.length === got.length && timingSafeEqual(expected, got);
	}

	private async serve(req: Request): Promise<Response> {
		const url = new URL(req.url);
		if (url.pathname === this.authPath) return this.auth ? this.auth.handle(req) : new Response(null, { status: 503 });
		if (url.pathname === this.edgeAuthPath) return (await this.edgeSigned(req)) ? new Response(null, { status: 200 }) : new Response("not from the edge", { status: 403 });
		if (url.pathname === "/.well-known/yard-runner") {
			const nonce = url.searchParams.get("nonce") ?? "";
			const device = this.o.device();
			if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !device?.signMessage) return new Response("no", { status: 400 });
			return Response.json({ runnerId: this.o.runnerId(), signature: await device.signMessage(directProofMessage(nonce)) });
		}
		const name = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
		// The runner's own pages answer under each of its verified domains.
		const domain = this.settings ? (ownDomains({ domain: this.settings.domain, domains: this.settings.domains ?? [] }).find((d) => name === d || name.endsWith(`.${d}`)) ?? this.settings.domain?.toLowerCase() ?? null) : null;
		const headers = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
		if (domain && (name === `yard.${domain}` || name === domain)) {
			if (url.pathname === "/healthz") return Response.json({ hosting: "yard", version: RUNNER_VERSION, connected: this.o.runnerId() !== null, docker: this.hasDocker });
			return new Response(page("Yard hosting", `This runner serves apps under <code>*.${escapeHtml(domain)}</code>. ${this.o.runnerId() ? "It is connected." : "It is not connected to Yard right now."}`), { headers });
		}
		if (domain && name === `hello.${domain}`) return new Response(page("It works", `<code>${escapeHtml(name)}</code> reached this runner: the wildcard DNS record, the certificate and the routing are right.`), { headers });
		return new Response(page("No app here", `Nothing is published at <code>${escapeHtml(name || "this address")}</code>.`), { status: 404, headers });
	}

	// ---- the app methods ----

	private needApps(): Apps {
		if (this.settings?.edge) throw new RpcError("edge_runs_no_apps", "this runner is the public edge: it forwards traffic and runs no apps");
		if (!this.settings?.enabled) throw new RpcError("hosting_off", "hosting is off on this runner: turn it on in the runner's settings");
		if (!this.hasDocker || !this.apps) throw new RpcError("no_docker", "this runner cannot run apps: Docker is not available on its machine (yard runner hosting doctor)");
		return this.apps;
	}

	private async openSealed(value: SealedValue): Promise<string> {
		if (!this.o.open) throw new RpcError("vault_missing", "This runner has no vault access.");
		return this.o.open(value);
	}

	/** An app request with its sealed secrets opened, here, just before the app starts: env tokens filled, credentials in `db`. */
	private async unseal(req: HostedAppRequest): Promise<HostedAppRequest> {
		const keys = Object.keys(req.sealed ?? {});
		if (!keys.length && !req.sealedDb) return req;
		const opened = new Map<string, string>();
		for (const k of keys) opened.set(k, await this.openSealed(req.sealed[k]!));
		const env = Object.fromEntries(Object.entries(req.env).map(([name, value]) => [name, fillSealed(value, opened)]));
		const db = req.sealedDb ? (JSON.parse(await this.openSealed(req.sealedDb)) as DbCredentials) : req.db;
		return { ...req, env, db, sealed: {}, sealedDb: null };
	}

	private async dbTarget(p: { instanceId: string; engine: "postgres" | "mysql" | "redis"; db: DbCredentials | null; sealedDb?: SealedValue | null }) {
		const a = this.needApps();
		const known = a.kindOf(p.instanceId);
		if (known.kind && (known.kind !== "database" || (known.engine && known.engine !== p.engine))) throw new RpcError("not_a_database", "this app is not that database");
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(p.instanceId)) throw new RpcError("invalid_params", "an instance id");
		const db = p.sealedDb ? (JSON.parse(await this.openSealed(p.sealedDb)) as DbCredentials) : p.db;
		return { container: hostedNames.container(p.instanceId), engine: p.engine, db };
	}

	/** Registers `hosting.configure`, `edge.labels` and the app methods on the runner's registry. */
	register(r: RpcRegistry): void {
		r.method("hosting.configure", (p) => this.configure(p));
		r.method("edge.labels", (p) => {
			if (!this.edge) throw new RpcError("not_the_edge", "this runner is not the public edge");
			this.edge.setLabels(p.full, p.set, p.remove);
			return { ok: true as const };
		});
		const handlers: { [M in "app.start" | "app.restart" | "app.stop" | "app.reset" | "app.network.remove" | "app.status" | "app.logs" | "app.preflight" | "app.db.tables" | "app.db.rows" | "app.db.query"]: MethodHandler<M> } = {
			"app.start": async (p) => this.needApps().start(await this.unseal(p)),
			"app.restart": async (p) => this.needApps().start(await this.unseal(p)),
			"app.stop": async (p) => {
				await this.needApps().stop(p.instanceId);
				return { ok: true as const };
			},
			"app.reset": async (p) => {
				await this.needApps().reset(p.instanceId, p.volumes, p.keepData);
				return { ok: true as const };
			},
			"app.network.remove": async (p) => {
				await this.needApps().removeNetwork(p.network);
				return { ok: true as const };
			},
			"app.status": async (p) => ({ instances: await this.needApps().status(p.instanceIds) }),
			"app.logs": async (p) => {
				this.needApps();
				return { lines: this.logs.lines(p.instanceId, p.since, p.tail) };
			},
			"app.preflight": async (p) => {
				this.needApps();
				return preflight(this.o.dataDir, p.source, p.apps, this.o.fetcher);
			},
			"app.db.tables": async (p) => {
				const target = await this.dbTarget(p);
				return { tables: await this.db!.tables(target) };
			},
			"app.db.rows": async (p) => {
				const target = await this.dbTarget(p);
				return this.db!.rows(target, p.table, p.offset, p.limit);
			},
			"app.db.query": async (p) => {
				const target = await this.dbTarget(p);
				return this.db!.query(target, p.sql, p.limit);
			},
		};
		for (const [name, handler] of Object.entries(handlers)) r.method(name as never, handler as never);
	}
}

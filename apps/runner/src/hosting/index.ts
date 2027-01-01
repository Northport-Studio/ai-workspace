/**
 * Hosting: the runner feature that runs a project's apps behind its own proxy
 * (docs/hosting.md). It has no link of its own: the API turns it on, off or
 * changes it with `hosting.configure` (on welcome and after every change), its
 * handlers sit on the runner's RPC registry, and it reports `hosting.state`.
 *
 * With Docker on the machine, Traefik (proxy.ts) listens on `listen` and
 * routes app hosts to their containers; the runner serves its own pages on the
 * `yard-proxy` network's gateway address only (a runner that is itself a
 * container joins that network and is reached by its container name
 * instead): `yard.<domain>`, the built-in
 * `hello.<domain>`, the "no app here" catch-all, the forward-auth check for
 * `team` hosts, the edge-signature check for proxy mode, and
 * `/.well-known/yard-runner` (a proxy-mode origin proving it is this runner).
 *
 * Free names on the public edge come in through the tunnel (tunnel.ts) or, in
 * proxy mode, from the edge with its signature. The edge runner itself runs
 * the edge server (edge.ts) and no apps.
 *
 * A configure that ends without Docker or with the proxy down is tried again
 * by itself (30 s, doubling up to 5 min), and a start that finds no apps
 * probes Docker again and waits for a configure that is still running, so a
 * daemon that came up late or a freed port needs no restart. What a start is
 * refused with names the cause: `no_docker` with the probe's reason, or
 * `proxy_down` with the proxy's error.
 *
 * Turning hosting off stops the app containers and removes the proxy; the
 * volumes stay until the apps are reset.
 */
import {
	directProofMessage,
	EDGE_SIGNATURE_HEADER,
	edgeSignature,
	type HostingBehindProxy,
	type HostingProblem,
	type HostingSettings,
	type HostingState,
	type HostedInstanceStatus,
	hostedNames,
	type DbCredentials,
	fillSealed,
	type HostedAppRequest,
	type SealedValue,
} from "@yard/shared/protocol";
import { escapeHtml } from "@yard/shared";
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { connect as tlsConnect } from "node:tls";
import { join } from "node:path";
import { hostingListen, type HostingLocal } from "../config.ts";
import { inContainer, readOwnContainerId } from "../data-dir-mount.ts";
import type { DeviceIdentity } from "../device.ts";
import { log } from "../log.ts";
import { type ApiChannel, type MethodHandler, RpcError, type RpcRegistry } from "../rpc.ts";
import { writeFileAtomic } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";
import { Apps, type Probe } from "./apps.ts";
import { ForwardAuth } from "./auth.ts";
import { DbBrowser } from "./db.ts";
import { AppTerminal } from "./terminal.ts";
import { connectNetwork, containerName, type Docker, dockerAvailable, dockerCli, inspectContainer, hostProcessOn, networkGateway, portHolder, portOwner, portTakenMessage } from "./docker.ts";
import { applyProposal, StaleProposalError } from "./doctor-apply.ts";
import { canWriteDir, probeRoute, readFirewall } from "./doctor-env.ts";
import { type DoctorEnv, runDoctor } from "./doctor.ts";
import { EdgeServer } from "./edge.ts";
import { AccessLogTail } from "./access-log.ts";
import { AppLogs } from "./logs.ts";
import { VolumeMover } from "./volumes.ts";
import { BEHIND_PROXY_PORT, bindHostBehind, firstFreePort, readChosenListen, suggestionFor, writeChosenListen } from "./listen.ts";
import { preflight } from "./preflight.ts";
import { readRunnerId } from "./identity.ts";
import { domainOf, type HostingProxy, ownDomains, Proxy, type ProxySettings } from "./proxy.ts";
import { type BoxPorts, PublishedPorts } from "./published.ts";
import { TunnelClient } from "./tunnel.ts";

export const DEFAULT_MAX_APPS = 20;
;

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
/** A configure that ended without Docker or with the proxy down is tried again after this long, doubling up to the maximum. */
const RETRY_MIN_MS = 30_000;
const RETRY_MAX_MS = 300_000;
/** How long a start waits for a configure that is still running before it is refused. */
const START_WAIT_MS = 30_000;
/** How far apart the edge's clock and this one may be for a signature to count. */
const EDGE_SKEW_S = 300;

export interface HostingOptions {
	/** The org's quota ledger; app starts are checked against it. */
	quota?: import("../quota.ts").QuotaLedger;
	/** The org this hosting serves in a process with several: its app containers carry `yard.org=<id>`. */
	org?: string;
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
	/**
	 * Whether this process is itself a Docker container, and its id there (null: not found). Left out: read from
	 * `/.dockerenv` and `/proc/self/mountinfo`. Tests set it.
	 */
	container?: () => { id: string | null } | null;
	/** Tests: the first retry delay after a failed configure, and how long a start waits for a running one. */
	retryMs?: number;
	startWaitMs?: number;
	/** How often the running proxy is looked at (default: the first retry delay, 30 s). */
	healthMs?: number;
	/** Tests: names the host process that listens on `host:port` (default: `ss`). */
	hostProcess?: (host: string, port: number) => Promise<string | null>;
	/** Saves a listen address as this machine's own (config.json), for the doctor's Apply. Left out: Apply cannot change it. */
	persistListen?: (listen: string) => void;
	/** Tests: the doctor's route probe and firewall read, and which directories the runner can write. */
	doctor?: Partial<Pick<DoctorEnv, "probe" | "firewall" | "canWrite">>;
	/** How published ports reach the runner's boxes (docs/previews.md, Publishing a port); left out: none can be published. */
	boxes?: BoxPorts;
	/** Tests: how often published ports are checked for a process that ended. */
	publishedSweepMs?: number;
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
	private readonly proxyLogs: AppLogs;
	/** The proxy's request log, read into each app's log as `proxy` lines. */
	private accessTail: AccessLogTail | null = null;
	private volumes: VolumeMover | null = null;
	/** Ports of this runner's boxes published at hosts of their own. */
	readonly published: PublishedPorts;
	private chain: Promise<unknown> = Promise.resolve();
	/** Configures (and retries) queued or running on `chain`. */
	private pending = 0;
	private retry: ReturnType<typeof setTimeout> | null = null;
	/** The periodic check of the running proxy: a proxy that was removed or replaced is set up again, networks re-joined. */
	private health: ReturnType<typeof setInterval> | null = null;
	/** Problems with a concrete fix, as the last apply and health check found them. */
	private problems: HostingProblem[] = [];
	private retryDelay: number;
	/** This runner's own container, when it is one: joined to the proxy's and the projects' networks. */
	private self: { id: string; name: string } | null = null;
	private current: HostingState;
	/** Where the proxy listens: the machine's own address, else the one Yard sent (`hostingListen`). */
	private listen: string;
	/** The forward-auth paths: unguessable, so a visitor cannot reach them through the catch-all. */
	private readonly authPath = `/__yard_forward_auth/${crypto.randomUUID()}`;
	private readonly edgeAuthPath = `/__yard_edge_auth/${crypto.randomUUID()}`;

	constructor(private readonly o: HostingOptions) {
		this.docker = o.docker ?? dockerCli();
		this.logs = new AppLogs(join(o.dataDir, "logs"), (instanceId, lines) => this.emit("app.log", { instanceId, lines }));
		// The proxy's access lines per app (A72): read with `app.logs` `stream: "proxy"`, never sent as events.
		this.proxyLogs = new AppLogs(join(o.dataDir, "logs", "proxy"), () => {});
		this.retryDelay = o.retryMs ?? RETRY_MIN_MS;
		this.published = new PublishedPorts({ dataDir: o.dataDir, proxy: () => this.proxy, boxes: o.boxes ?? null, emit: (id, reason) => this.emit("preview.unpublished", { id, reason }), sweepMs: o.publishedSweepMs });
		const chosen = hostingListen(o.local, null);
		this.listen = chosen.listen;
		this.current = { enabled: false, docker: false, dockerReason: null, proxy: "off", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 0, lastError: null, listen: chosen.listen, listenFrom: chosen.from };
	}

	/** The state as it would go out now. */
	get state(): HostingState {
		return { ...this.current, tunnels: this.edge ? this.edge.tunnelCount : null, tunnel: this.tunnel ? (this.tunnel.connected ? "connected" : this.current.tunnel) : "off" };
	}

	/** Where the runner's own pages listen (tests reach them directly), or null. */
	/** The proxy container's owner, for the sessions of other orgs that share it. Null until the proxy is set up (or a stand-in). */
	sharedProxy(): Proxy | null {
		return this.proxy instanceof Proxy ? this.proxy : null;
	}

	get internalPort(): number | null {
		return this.server?.port ?? null;
	}

	/** The address the runner's own pages are bound to, or null. */
	get internalHost(): string | null {
		return this.server ? this.serverHost : null;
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

	private emit(name: "app.log" | "app.status" | "hosting.state" | "preview.unpublished", payload: unknown): void {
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
	async capabilities(): Promise<{ docker: boolean; maxApps: number; release: boolean; volumes: boolean; proxyLog: boolean }> {
		const was = this.hasDocker;
		this.hasDocker = (await dockerAvailable(this.docker)).ok;
		// Docker came back since the last configure found none: set hosting up now instead of at the next retry.
		if (was === false && this.hasDocker && this.settings?.enabled && this.pending === 0) void this.reapply();
		return { docker: this.hasDocker, maxApps: this.hasDocker ? (this.settings?.maxApps ?? DEFAULT_MAX_APPS) : 0, release: true, volumes: this.hasDocker, proxyLog: true };
	}

	// ---- configure ----

	/** `hosting.configure`: applied in order; answers once done, or after a while with the state so far (and reports the rest). */
	async configure(settings: HostingSettings): Promise<HostingState> {
		this.clearRetry();
		const run = this.enqueue(() => this.apply(settings));
		await Promise.race([run.catch(() => {}), Bun.sleep(CONFIGURE_ANSWER_MS)]);
		return this.state;
	}

	/** Runs after whatever is configuring now; `pending` says a start should wait for it. */
	private enqueue(work: () => Promise<void>): Promise<void> {
		this.pending++;
		const run = this.chain
			.catch(() => {})
			.then(work)
			.finally(() => {
				this.pending--;
			});
		this.chain = run;
		return run;
	}

	/** Applies the current settings again (a retry, or Docker answering after all). */
	private reapply(): Promise<void> {
		const s = this.settings;
		if (!s?.enabled) return Promise.resolve();
		// A configure that ran in between has its own outcome.
		return this.enqueue(async () => {
			if (this.settings === s) await this.apply(s);
		});
	}

	private clearRetry(): void {
		if (this.retry) clearTimeout(this.retry);
		this.retry = null;
		this.retryDelay = this.o.retryMs ?? RETRY_MIN_MS;
	}

	/** After a configure that left apps unable to run: the same settings again, later each time. */
	private scheduleRetry(s: HostingSettings): void {
		if (this.retry) clearTimeout(this.retry);
		const delay = this.retryDelay;
		this.retryDelay = Math.min(delay * 2, Math.max(RETRY_MAX_MS, delay));
		this.retry = setTimeout(() => {
			this.retry = null;
			if (this.settings === s) void this.reapply();
		}, delay);
		this.retry.unref?.();
	}

	/** This runner's own container (null on a runner that runs on the host). Throws when it is one and cannot say which. */
	private async ownContainer(): Promise<{ id: string; name: string } | null> {
		// A stand-in Docker (tests) knows no container of this process unless the test names one.
		const found = this.o.container ? this.o.container() : !this.o.docker && inContainer() ? { id: readOwnContainerId() } : null;
		if (!found) return null;
		if (!found.id) throw new Error("the computer runs in a container but cannot find its own id: /proc/self/mountinfo names no container and HOSTNAME is not set");
		const name = await containerName(this.docker, found.id);
		if (!name) throw new Error(`the computer runs in a container but cannot find its own id: Docker knows no container ${found.id.slice(0, 12)} (is the mounted socket this machine's Docker?)`);
		return { id: found.id, name };
	}

	/**
	 * Who holds `host:port`, other than this runner's own proxy (null: nobody). Our own container's published port
	 * shows up in `ss` as `docker-proxy`, so a port the proxy container publishes is never "taken" by that.
	 */
	private async holderOf(host: string, port: number): Promise<{ name: string; kind: "container" | "process" | "unknown" } | null> {
		const own = this.proxy?.names?.container ?? "";
		if (own && (await portHolder(this.docker, host, port, "")) === own) return null;
		return portOwner(this.docker, host, port, own, this.o.hostProcess ?? hostProcessOn);
	}

	/** The next free port on loopback from `start`, or null when the next 50 are all taken. */
	private async nextFreePort(start: number, host = "127.0.0.1"): Promise<number | null> {
		return firstFreePort(start, async (port) => !!(await this.holderOf(host, port)));
	}

	/** Another container or process already holds a port the proxy wants: said by name, with the next free port, before `docker run` fails on it. */
	private async checkPorts(s: HostingSettings): Promise<void> {
		const ports = [this.listenPort(), ...(s.tls === "http01" ? [80] : [])];
		for (const port of ports) {
			if (!port) continue;
			const holder = await this.holderOf(this.listenHost(), port);
			if (!holder) continue;
			const named = holder.kind === "unknown" && holder.name === "unknown process" ? "another process" : holder.name;
			const { host, start } = suggestionFor(this.listen);
			const free = await this.nextFreePort(start);
			const suggestion = free ? `${host}:${free}` : null;
			if (port === this.listenPort()) this.update({ listenSuggestion: suggestion });
			throw new Error(portTakenMessage(port, named, suggestion));
		}
	}

	/**
	 * Another party already holds the port the proxy wants (a container, or a process of the host): the runner goes
	 * behind it on its own. Only where the operator did not choose the listen address. Null: nothing to do.
	 *
	 * The port is chosen once (the first free one from 8443) and written down. After that it is never moved: the
	 * route in the other proxy points at it, so a port that is taken at a later start is an error, not a new port.
	 */
	private async detectBehind(s: HostingSettings): Promise<HostingBehindProxy | null> {
		const wanted = [this.listenPort(), ...(s.tls === "http01" ? [80] : [])].filter(Boolean);
		for (const port of wanted) {
			const owner = await this.holderOf(this.listenHost(), port);
			if (!owner) continue;
			const gateway = await networkGateway(this.docker, "bridge");
			// Something in a container (the front proxy) has to reach this runner: the bridge gateway, not loopback.
			const bindHost = bindHostBehind(owner, gateway);
			let upstream = readChosenListen(this.o.dataDir);
			// An earlier version chose loopback, which a containerised front proxy cannot reach (502): same port, bridge address.
			if (upstream && upstream.startsWith("127.") && bindHost !== "127.0.0.1") {
				upstream = `${bindHost}${upstream.slice(upstream.lastIndexOf(":"))}`;
				writeChosenListen(this.o.dataDir, upstream, "auto: moved from loopback to the Docker bridge, which the front proxy container reaches");
			}
			if (upstream) {
				const taken = await this.holderOf(upstream.slice(0, upstream.lastIndexOf(":")), Number(upstream.slice(upstream.lastIndexOf(":") + 1)));
				if (taken) {
					const takenPort = Number(upstream.slice(upstream.lastIndexOf(":") + 1));
					const { host, start } = suggestionFor(upstream);
					const free = await this.nextFreePort(start, host);
					const suggestion = free ? `${host}:${free}` : null;
					this.update({ listen: upstream, listenSuggestion: suggestion });
					throw new Error(`${portTakenMessage(takenPort, taken.name, suggestion)} (this computer chose ${upstream} earlier, and the route in your proxy points at it, so it does not move by itself)`);
				}
			} else {
				const free = await this.nextFreePort(BEHIND_PROXY_PORT, bindHost);
				if (!free) throw new Error(`no free port from ${BEHIND_PROXY_PORT} to ${BEHIND_PROXY_PORT + 49} on ${bindHost}: set a listen address in the computer's Hosting settings`);
				upstream = `${bindHost}:${free}`;
				writeChosenListen(this.o.dataDir, upstream, `auto: ${owner.name} holds :${port}`);
			}
			const named = owner.kind === "unknown" && owner.name === "unknown process" ? "another process" : owner.name;
			return {
				owner: named,
				ownerKind: owner.kind,
				upstream,
				bridgeUpstream: gateway ? `${gateway}:${upstream.slice(upstream.lastIndexOf(":") + 1)}` : null,
				reason: `Port ${port} is held by ${named}, so this computer listens on ${upstream} and your proxy forwards to it.${upstream.startsWith("127.") && owner.kind === "container" ? " That is loopback: a proxy in a container cannot reach it." : ""}`,
			};
		}
		return null;
	}

	private async apply(requested: HostingSettings): Promise<void> {
		const before = this.settings;
		let s = requested;
		this.settings = requested;
		const chosen = hostingListen(this.o.local, s.listen);
		this.listen = chosen.listen;
		this.update({ listen: chosen.listen, listenFrom: chosen.from, behindProxy: null, listenSuggestion: null });
		try {
			if (!s.enabled) {
				if (before?.enabled || this.proxy || this.edge) await this.disable();
				this.update({ enabled: false, dockerReason: null, proxy: "off", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", lastError: null, maxApps: 0 });
				return;
			}
			const probe = await dockerAvailable(this.docker);
			const docker = probe.ok;
			this.hasDocker = docker;
			this.update({ enabled: true, docker, dockerReason: probe.reason, maxApps: docker && !s.edge ? (s.maxApps ?? DEFAULT_MAX_APPS) : 0, lastError: null });
			if (!docker) {
				// Without Docker no app runs; an edge still forwards, serving `listen` itself (development, tests).
				await this.stopProxyParts();
				if (s.edge) this.startEdge(s, this.listenHost(), this.listenPort(), false);
				else this.stopEdge();
				this.stopTunnel();
				this.update({ proxy: "off", ports: s.edge && this.edge ? [`${this.listenHost()}:${this.edge.port}`] : [], certificate: s.edge && this.o.local.cert ? "manual" : "none", lastError: s.edge ? null : `Docker is not available on this machine (${probe.reason}): apps cannot run (yard runner hosting doctor).` });
				// The daemon may only be late (a reboot, a busy host).
				if (!s.edge) this.scheduleRetry(requested);
				return;
			}
			mkdirSync(this.o.dataDir, { recursive: true, mode: 0o700 });
			// The proxy's names first: which container is ours decides which port holders are "someone else". A `yard-proxy`
			// of an earlier version that this data directory started is taken over here (and so frees its port).
			const proxy = (this.proxy ??= this.o.proxy ? this.o.proxy(join(this.o.dataDir, "proxy"), this.docker) : new Proxy(this.docker, join(this.o.dataDir, "proxy"), { id: readRunnerId(this.o.dataDir), backoffMs: Math.max(1, (this.o.retryMs ?? RETRY_MIN_MS) / 2) }));
			await proxy.prepare?.();
			this.reportProxy(proxy);
			// Ports held by someone else, and no listen address chosen: go behind that proxy (on an address it can reach, TLS off, no :80).
			if (!s.edge && chosen.from === "default") {
				const behind = await this.detectBehind(s);
				if (behind) {
					this.listen = behind.upstream;
					s = { ...s, tls: "off" };
					this.update({ listen: behind.upstream, listenFrom: "auto", behindProxy: behind });
					log.info("hosting_behind_proxy", { owner: behind.owner, kind: behind.ownerKind, upstream: behind.upstream });
				}
			}
			this.update({ proxy: "starting" });
			await proxy.ensureNetwork();
			const proxyNetwork = proxy.names?.network ?? "yard-proxy";
			// Where the runner's own pages bind, and the name the proxy reaches them by. A runner on the host has the
			// network's gateway address. A runner in a container does not (that address is the host's): it joins the
			// network, listens on all of its own addresses and is reached by its container name.
			let bind: string;
			let reach: string;
			this.self = await this.ownContainer();
			if (this.self) {
				await connectNetwork(this.docker, proxyNetwork, this.self.id);
				bind = "0.0.0.0";
				reach = this.self.name;
			} else {
				const gateway = await networkGateway(this.docker, proxyNetwork);
				if (!gateway) throw new Error(`the ${proxyNetwork} network has no gateway address`);
				bind = reach = gateway;
			}
			this.startServer(bind);
			if (s.edge) this.startEdge(s, bind, this.o.edgePort ?? DEFAULT_EDGE_PORT, true);
			else this.stopEdge();
			const isEdge = !!s.edge;
			const settings: ProxySettings = {
				domain: isEdge ? null : s.domain,
				domains: isEdge ? [] : (s.domains ?? []),
				listen: this.listen,
				behind: !!this.current.behindProxy,
				tls: s.tls,
				cert: this.o.local.cert,
				key: this.o.local.key,
				acmeEmail: this.o.local.acmeEmail,
				dnsTokenFile: this.o.local.dnsTokenFile,
				edge: !isEdge && s.public ? { domain: s.public.edgeDomain, mode: s.public.mode } : null,
				edgeServer: isEdge && this.edge ? { domain: s.edge!.domain, url: `http://${reach}:${this.edge.port}` } : null,
				tunnelPort: this.o.local.tunnelPort,
				daemonUrl: `http://${reach}:${this.server!.port}`,
				onNetwork: !!this.self,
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
			await this.checkPorts(s);
			await proxy.start(settings);
			if (proxy instanceof Proxy && !this.accessTail) {
				this.accessTail = new AccessLogTail({ file: proxy.accessLogFile, instances: () => this.logs.ids(), push: (id, text) => this.proxyLogs.push(id, "system", text) });
				this.accessTail.start();
			}
			// Published ports point at the runner's server, which may have moved with this configure.
			this.published.attach(isEdge ? null : { daemonUrl: settings.daemonUrl });
			if (!isEdge) {
				// Also after a retry: the first configure may have failed before there were apps to reconcile.
				const first = !this.apps;
				this.apps ??= new Apps({
					docker: this.docker,
					dir: this.o.dataDir,
					logs: this.logs,
					proxy,
					quota: this.o.quota,
					org: this.o.org,
					networkLabels: proxy.names ? { "yard.runner": proxy.names.id, ...(this.o.org ? { "yard.org": this.o.org } : {}) } : undefined,
					limits: this.o.local.appLimits,
					emitStatus: (st: HostedInstanceStatus) => this.emit("app.status", st),
					probe: this.o.probe,
					fetcher: this.o.fetcher,
					pollMs: this.o.pollMs,
					runnerNetwork: {
						join: async (network) => {
							if (this.self) await connectNetwork(this.docker, network, this.self.id);
						},
						leave: async (network) => {
							if (this.self) await this.docker.run(["network", "disconnect", "-f", network, this.self.id]);
						},
					},
				});
				this.db ??= new DbBrowser(this.docker);
				if (first || !before?.enabled) {
					await this.apps.reconcile();
					// Networks left by apps that stopped, or by a reset while this runner was offline, free their subnets.
					await this.apps.sweepNetworks().catch((err) => log.warn("hosting_network_sweep_failed", { error: String(err) }));
				}
				// The proxy is new, recreated or adopted, or the runner restarted: every running app's network is joined again.
				await this.checkJoins();
			}
			const ports = [this.listen, ...(s.tls === "http01" ? [`${this.listenHost()}:80`] : []), ...(settings.edge?.mode === "tunnel" ? [`127.0.0.1:${this.o.local.tunnelPort}`] : [])];
			this.update({ proxy: (await proxy.running()) ? "up" : "down", ports, certificate: s.tls === "manual" ? "manual" : s.tls === "off" ? (settings.edge?.mode === "proxy" ? "self-signed" : "none") : "acme" });
			if (!isEdge) this.startHealth();
			else this.stopHealth();
			if (settings.edge?.mode === "tunnel") this.startTunnel(proxy);
			else this.stopTunnel();
			// Read in the background: Traefik may take a moment to answer, and the result goes out as `hosting.state`.
			if (settings.edge?.mode === "proxy") void this.readOriginCertificate(proxy, settings.edge.domain, s);
			else this.update({ originCertificate: null, fingerprint: null });
			this.clearRetry();
			log.info("hosting_configured", { domain: s.domain, tls: s.tls, edge: isEdge ? s.edge!.domain : null, public: settings.edge, listen: this.listen, listenFrom: chosen.from });
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			log.error("hosting_configure_failed", { error: message });
			this.update({ proxy: "down", lastError: message.slice(0, 1000) });
			// A port that frees or an image that pulls after all: tried again without a restart.
			if (this.settings === requested) this.scheduleRetry(requested);
		}
	}

	/** The proxy's names and what it sits on, for the state; a name another runner holds is a problem with its fix. */
	private reportProxy(proxy: HostingProxy): void {
		const d = proxy.describe?.() ?? null;
		this.update({ proxyInfo: d ? { id: d.id, name: d.name, network: d.network, image: d.image, dataDir: d.dataDir, adoptedLegacy: d.adoptedLegacy } : null });
		this.setProblems(d?.nameConflict ? [{ kind: "name_conflict", message: `${d.nameConflict}, so this computer's proxy is ${d.name}.`, fix: `Nothing to do if that is right. To use the plain name, remove the other container (docker rm -f yard-proxy-${d.id}) or give this computer another id (RUNNER_HOSTING_PROXY_NAME).` }] : [], "name_conflict");
	}

	/** Replaces the problems of one kind (or all of them, with no kind). */
	private setProblems(next: HostingProblem[], only?: HostingProblem["kind"][] | HostingProblem["kind"]): void {
		const kinds = only === undefined ? null : Array.isArray(only) ? only : [only];
		this.problems = [...this.problems.filter((p) => kinds !== null && !kinds.includes(p.kind)), ...next];
		this.update({ problems: this.problems });
	}

	/** Joins the proxy to the networks of running apps and reports a join that failed with its fix. */
	private async checkJoins(): Promise<void> {
		const proxy = this.proxy;
		if (!proxy || !this.apps) return;
		const names = proxy.names;
		const { failed } = await this.apps.rejoin();
		const problems: HostingProblem[] = failed.map((f) => ({
			kind: "join_failed",
			network: f.network,
			message: `The proxy could not join ${f.network}, so apps on it answer 502: ${f.error.slice(0, 200)}`,
			fix: `docker network connect ${f.network} ${names?.container ?? "yard-proxy"}`,
		}));
		const behind = this.current.behindProxy;
		if (behind?.ownerKind === "container" && behind.upstream.startsWith("127.")) {
			problems.push({ kind: "published_on_loopback", message: `The proxy is published on ${behind.upstream} (loopback). ${behind.owner} runs in a container and cannot reach it: it answers 502.`, fix: behind.bridgeUpstream ? `Set RUNNER_HOSTING_LISTEN=${behind.bridgeUpstream} (and under environment: in compose), restart the runner, and use ${behind.bridgeUpstream} as the upstream.` : "Set RUNNER_HOSTING_LISTEN to the Docker bridge address (docker network inspect bridge), and restart the runner." });
		}
		this.setProblems(problems, ["join_failed", "published_on_loopback"]);
	}

	private startHealth(): void {
		if (this.health) return;
		this.health = setInterval(() => void this.healthTick(), this.o.healthMs ?? this.o.retryMs ?? RETRY_MIN_MS);
		this.health.unref?.();
	}

	private stopHealth(): void {
		if (this.health) clearInterval(this.health);
		this.health = null;
	}

	/**
	 * The periodic look at the running proxy. Removed (`docker rm -f`), stopped, replaced by another container or
	 * published somewhere else than resolved: the settings are applied again, which recreates it and joins the app
	 * networks. Otherwise the networks are checked: one that was left (a network recreated, a proxy restarted).
	 */
	private async healthTick(): Promise<void> {
		const s = this.settings;
		const proxy = this.proxy;
		if (!s?.enabled || !proxy || this.pending > 0 || !this.hasDocker) return;
		let state: "ok" | "gone" = "ok";
		if (proxy.check) state = (await proxy.check()) === "ok" ? "ok" : "gone";
		else if (!(await proxy.running())) state = "gone";
		if (state === "gone") {
			log.warn("hosting_proxy_replaced", { proxy: proxy.names?.container ?? null });
			this.update({ proxy: "down", lastError: `The proxy ${proxy.names?.container ?? ""} is gone or changed: setting it up again.` });
			await this.reapply().catch(() => {});
			return;
		}
		await this.checkJoins();
		await this.apps?.sweepNetworks().catch((err) => log.warn("hosting_network_sweep_failed", { error: String(err) }));
	}

	private listenHost(): string {
		const l = this.listen;
		return l.slice(0, l.lastIndexOf(":")) || "0.0.0.0";
	}

	private listenPort(): number {
		const l = this.listen;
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
		this.update({ lastError: `The proxy does not answer https on ${address}: the edge cannot reach this computer in proxy mode.` });
	}

	private startServer(hostname: string): void {
		if (this.server && this.serverHost === hostname) return;
		this.server?.stop(true);
		this.serverHost = hostname;
		this.server = Bun.serve({ hostname, port: this.o.internalPort ?? DEFAULT_INTERNAL_PORT, fetch: (req, server) => this.serve(req, server as never), websocket: this.published.websocket as never });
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
		this.clearRetry();
		this.stopHealth();
		this.stopTunnel();
		this.stopEdge();
		this.published.clear("hosting_off");
		if (this.apps) {
			for (const id of this.apps.known()) await this.apps.stop(id).catch((err) => log.warn("hosting_stop_failed", { instanceId: id, error: String(err) }));
		}
		await this.stopProxyParts();
		log.info("hosting_disabled", { note: "app containers stopped and the proxy removed; volumes are kept until the apps are reset" });
	}

	/** The runner stops (not hosting turned off): servers and the tunnel go, containers keep running. */
	stop(): void {
		this.clearRetry();
		this.stopHealth();
		this.stopTunnel();
		this.stopEdge();
		this.apps?.close();
		this.published.stop();
		this.accessTail?.stop();
		this.accessTail = null;
		this.logs.stop();
		this.proxyLogs.stop();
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

	private async serve(req: Request, server: Parameters<PublishedPorts["relay"]>[2]): Promise<Response | undefined> {
		const url = new URL(req.url);
		if (url.pathname === this.authPath) return this.auth ? this.auth.handle(req) : new Response(null, { status: 503 });
		if (url.pathname === this.edgeAuthPath) return (await this.edgeSigned(req)) ? new Response(null, { status: 200 }) : new Response("not from the edge", { status: 403 });
		if (url.pathname === "/.well-known/yard-runner") {
			const nonce = url.searchParams.get("nonce") ?? "";
			// No nonce: a plain "this is a Yard runner", for the doctor and "Test route" to tell it from another site.
			if (!nonce) return Response.json({ yard: "runner" });
			const device = this.o.device();
			if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !device?.signMessage) return new Response("no", { status: 400 });
			return Response.json({ runnerId: this.o.runnerId(), signature: await device.signMessage(directProofMessage(nonce)) });
		}
		const name = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
		// A port of a box published at this host: the proxy checked the sign-in (team) or the edge's signature already.
		const published = this.settings?.enabled ? this.published.byHost(name) : null;
		if (published) return this.published.relay(published, req, server);
		// The runner's own pages answer under each of its verified domains.
		const domain = this.settings ? (ownDomains({ domain: this.settings.domain, domains: this.settings.domains ?? [] }).find((d) => name === d || name.endsWith(`.${d}`)) ?? this.settings.domain?.toLowerCase() ?? null) : null;
		const headers = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
		if (domain && (name === `yard.${domain}` || name === domain)) {
			if (url.pathname === "/healthz") return Response.json({ hosting: "yard", version: RUNNER_VERSION, connected: this.o.runnerId() !== null, docker: this.hasDocker });
			return new Response(page("Yard hosting", `This computer serves apps under <code>*.${escapeHtml(domain)}</code>. ${this.o.runnerId() ? "It is connected." : "It is not connected to Yard right now."}`), { headers });
		}
		if (domain && name === `hello.${domain}`) return new Response(page("It works", `<code>${escapeHtml(name)}</code> reached this computer: the wildcard DNS record, the certificate and the routing are right.`), { headers });
		return new Response(page("No app here", `Nothing is published at <code>${escapeHtml(name || "this address")}</code>.`), { status: 404, headers });
	}

	// ---- the app methods ----

	/**
	 * The apps of this runner, or the refusal that names why there are none: hosting off, no Docker (with the probe's
	 * reason), or a proxy that did not start (with its error). Docker is probed again here and a running configure is
	 * waited for, so one slow probe at start-up does not keep apps off.
	 */
	private async needApps(): Promise<Apps> {
		if (this.settings?.edge) throw new RpcError("edge_runs_no_apps", "this computer is the public edge: it forwards traffic and runs no apps");
		if (!this.settings?.enabled) throw new RpcError("hosting_off", "hosting is off on this computer: turn it on in the computer's settings");
		if (this.hasDocker && this.apps) return this.apps;
		const wait = this.o.startWaitMs ?? START_WAIT_MS;
		if (this.pending > 0) await Promise.race([this.chain.catch(() => {}), Bun.sleep(wait)]);
		if (this.hasDocker && this.apps) return this.apps;
		const probe = await dockerAvailable(this.docker);
		if (!probe.ok) {
			this.hasDocker = false;
			throw new RpcError("no_docker", `this computer cannot run apps: Docker is not available on its machine: ${probe.reason} (yard runner hosting doctor)`);
		}
		if (!this.hasDocker) {
			// The last configure saw no Docker and it answers now: what that configure could not do is done here.
			await Promise.race([this.reapply().catch(() => {}), Bun.sleep(wait)]);
			if (this.hasDocker && this.apps) return this.apps;
		}
		if (this.pending > 0) throw new RpcError("proxy_down", "hosting is still starting on this computer: try again in a moment (yard runner hosting doctor)");
		throw new RpcError("proxy_down", `hosting could not start its proxy on this computer: ${this.current.lastError ?? "the proxy did not come up"} (yard runner hosting doctor)`);
	}

	private async openSealed(value: SealedValue): Promise<string> {
		if (!this.o.open) throw new RpcError("vault_missing", "This computer has no vault access.");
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
		const a = await this.needApps();
		const known = a.kindOf(p.instanceId);
		if (known.kind && (known.kind !== "database" || (known.engine && known.engine !== p.engine))) throw new RpcError("not_a_database", "this app is not that database");
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(p.instanceId)) throw new RpcError("invalid_params", "an instance id");
		const db = p.sealedDb ? (JSON.parse(await this.openSealed(p.sealedDb)) as DbCredentials) : p.db;
		return { container: hostedNames.container(p.instanceId), engine: p.engine, db };
	}

	/** A shell in a running app's container, for `pty.open`. Refused when the app is not running here. */
	async appTerminal(instanceId: string, cols: number, rows: number): Promise<AppTerminal> {
		await this.needApps();
		const info = await inspectContainer(this.docker, hostedNames.container(instanceId));
		if (!info?.running) throw new RpcError("app_not_running", "This app is not running: start it first.");
		const terminal = new AppTerminal(instanceId);
		terminal.start(cols, rows);
		return terminal;
	}

	// ---- doctor ----

	/** What the doctor reads: this runner's Docker, listen address and settings, as they are now. */
	private doctorEnv(): DoctorEnv {
		const s = this.settings;
		return {
			docker: this.docker,
			dockerProbe: () => dockerAvailable(this.docker),
			inContainer: () => (this.o.container ? this.o.container() : !this.o.docker && inContainer() ? { id: readOwnContainerId() } : null),
			hostProcess: this.o.hostProcess ?? hostProcessOn,
			canWrite: this.o.doctor?.canWrite ?? canWriteDir,
			firewall: this.o.doctor?.firewall ?? readFirewall,
			probe: this.o.doctor?.probe ?? ((host) => probeRoute(host, this.o.fetcher)),
			hosting: () => ({ enabled: !!s?.enabled, domain: s?.domain ?? null, tls: s?.tls ?? "off", listen: this.listen, listenFrom: this.current.listenFrom === "auto" ? "default" : (this.current.listenFrom ?? "default"), ownProxy: this.current.proxyInfo?.name ?? "yard-proxy" }),
		};
	}

	/** `hosting.doctor`: read only. */
	async doctor() {
		return (await runDoctor(this.doctorEnv())).report;
	}

	/** `hosting.doctor.apply`: only what the proposal with this id listed. */
	async doctorApply(proposalId: string) {
		try {
			return await applyProposal(this.doctorEnv(), proposalId, {
				setListen: async (listen) => {
					if (!this.o.persistListen) throw new RpcError("listen_not_saved", "this computer cannot save its listen address; set it in the Hosting settings");
					this.o.persistListen(listen);
					this.o.local.listen = listen;
					this.o.local.listenFrom = "machine";
					await this.reapply();
				},
			});
		} catch (err) {
			if (err instanceof StaleProposalError) throw new RpcError("stale_proposal", err.message);
			throw err;
		}
	}

	/** A box of this runner stopped: ports published until it (or their process) stops go. */
	boxStopped(workspaceId: string, container: string | null): void {
		this.published.boxStopped(workspaceId, container);
	}

	/** Published ports need hosting on (not the edge) and a way into the boxes. */
	private needPublishing(): PublishedPorts {
		if (this.settings?.edge) throw new RpcError("edge_runs_no_apps", "this computer is the public edge: it serves no ports");
		if (!this.settings?.enabled) throw new RpcError("hosting_off", "hosting is off on this computer: turn it on in the computer's settings");
		if (!this.o.boxes) throw new RpcError("no_boxes", "this computer cannot reach its boxes' ports");
		return this.published;
	}

	private mover(): VolumeMover {
		this.volumes ??= new VolumeMover({ docker: this.docker, dir: this.o.dataDir, fetcher: this.o.fetcher });
		return this.volumes;
	}

	/** Registers `hosting.configure`, `edge.labels`, the app methods and the published ports' on the runner's registry. */
	register(r: RpcRegistry): void {
		r.method("preview.publish", (p) => {
			this.needPublishing().publish(p);
			return { ok: true as const };
		});
		r.method("preview.unpublish", (p) => {
			this.published.unpublish(p.id);
			return { ok: true as const };
		});
		r.method("preview.published", (p) => {
			this.needPublishing().replace(p.routes);
			return { ok: true as const };
		});
		r.method("hosting.configure", (p) => this.configure(p));
		r.method("hosting.doctor", () => this.doctor());
		r.method("hosting.doctor.apply", (p) => this.doctorApply(p.proposalId));
		r.method("edge.labels", (p) => {
			if (!this.edge) throw new RpcError("not_the_edge", "this computer is not the public edge");
			this.edge.setLabels(p.full, p.set, p.remove);
			return { ok: true as const };
		});
		const handlers: {
			[M in "app.start" | "app.restart" | "app.stop" | "app.reset" | "app.network.remove" | "app.status" | "app.logs" | "app.preflight" | "app.db.tables" | "app.db.rows" | "app.db.query" | "app.volume.export" | "app.volume.import"]: MethodHandler<M>;
		} = {
			"app.volume.export": async (p) => {
				await this.needApps();
				return this.mover().export(p.volume, p.url);
			},
			"app.volume.import": async (p) => {
				await this.needApps();
				return this.mover().import(p.volume, p.url, p.replace);
			},
			"app.start": async (p) => (await this.needApps()).start(await this.unseal(p)),
			"app.restart": async (p) => (await this.needApps()).start(await this.unseal(p)),
			"app.stop": async (p) => {
				await (await this.needApps()).stop(p.instanceId);
				return { ok: true as const };
			},
			"app.reset": async (p) => {
				await (await this.needApps()).reset(p.instanceId, p.volumes, p.keepData);
				return { ok: true as const };
			},
			"app.network.remove": async (p) => {
				await (await this.needApps()).removeNetwork(p.network);
				return { ok: true as const };
			},
			"app.status": async (p) => ({ instances: await (await this.needApps()).status(p.instanceIds) }),
			"app.logs": async (p) => {
				await this.needApps();
				return { lines: (p.stream === "proxy" ? this.proxyLogs : this.logs).lines(p.instanceId, p.since, p.tail) };
			},
			"app.preflight": async (p) => {
				await this.needApps();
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

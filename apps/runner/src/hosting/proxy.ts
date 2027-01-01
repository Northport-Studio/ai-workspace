/**
 * The reverse proxy: Traefik v3 in a container (`yard-proxy`) listening on
 * hosting's `listen` address. The runner writes its configuration:
 *
 * - a static `traefik.yml`: the `web` entrypoint on `listen` (read, write
 *   and idle timeouts off, so WebSockets and dev servers are not cut), `http`
 *   on :80 for an http-01 challenge and the redirect to https, `tunnel` on
 *   127.0.0.1 for the edge tunnel, the ACME resolver, and the file provider
 *   watching `dynamic/`;
 * - `dynamic/hosting.yml`: the runner's own names (`yard.`, `hello.`, the bare
 *   domain), `/.well-known/yard-runner` (a proxy-mode origin proves who it
 *   is), the catch-all (lowest priority) to the runner's 404 page, the
 *   forward-auth middleware for `team` hosts, the edge-signature check, and
 *   the one that strips those headers before an app sees them; on the edge,
 *   `*.<edge domain>` and `edge.<edge domain>` go to the edge server;
 * - `dynamic/app-<instance>.yml` per running instance: one router per host,
 *   each with its own `Host()` rule and its own port, written only once the
 *   instance passed its health check, so a route never points at an app
 *   that is not up.
 *
 * A host gets a router only when it is under the domain the API verified, or
 * a name on the edge: so certificates (http-01, dns-01) are only ever asked
 * for those. Edge names come in through the tunnel entrypoint (tunnel mode)
 * or on `web` with a valid edge signature (proxy mode), never otherwise.
 *
 * Routes are files, not Docker labels: the proxy then needs no Docker
 * socket (it faces the internet), and the health gate is ours. Files are
 * JSON, which YAML reads as is, so no value needs YAML escaping.
 */
import type { HostedAppRequest, HostingTls } from "@yard/shared/protocol";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolve } from "node:path";
import { ACCESS_LOG_MOUNT, accessLogConfig } from "./access-log.ts";
import { connectNetwork, type ContainerInfo, type Docker, ensureNetwork, imageExists, inspectContainer, removeContainer } from "./docker.ts";
import { LEGACY_PROXY, type ProxyNames, proxyNames } from "./identity.ts";

export { memberPrefix };
export const PROXY_IMAGE = "traefik:v3.4";
/** Where the proxy's dynamic directory is mounted inside its container: how a container is recognised as this runner's. */
const DYNAMIC_MOUNT = "/etc/traefik/dynamic";
/** How many other names (`yard-proxy-<id>-2`, …) are tried when the plain one belongs to another runner. */
const NAME_TRIES = 10;
/** Ports Traefik listens on inside its container: `listen`, :80 (http-01), the tunnel's. */
const WEB_PORT = 8000;
const HTTP_PORT = 8080;
const TUNNEL_PORT = 8001;
const AUTH_MW = "yard-team-auth";
const EDGE_MW = "yard-edge-auth";
const STRIP_MW = "yard-strip-headers";
const RESOLVER = "yard-acme";

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
/** Files of an org sharing the proxy are named `o-<org>--<instance>`: the namespace of its routes. */
const memberPrefix = (org: string) => `o-${org.toLowerCase().replace(/[^a-z0-9-]/g, "-")}--`;
const MEMBER_STEM = /^o-.+--/;
const routerId = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "-");
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface ProxySettings {
	/** The verified domain apps are served under by default; null: none. */
	domain: string | null;
	/** Every verified domain of this runner (the default among them): an app's host may be under any of them. */
	domains?: string[];
	listen: string;
	/** Behind another proxy: hosts outside the verified domains are refused here, before any routing. */
	behind?: boolean;
	tls: HostingTls;
	cert?: string | null;
	key?: string | null;
	acmeEmail?: string | null;
	dnsTokenFile?: string | null;
	/** Free names on the edge reach this runner: through the tunnel, or as the edge's proxy origin. */
	edge: { domain: string; mode: "proxy" | "tunnel" } | null;
	/** This runner is the edge: `*.<domain>` goes to the edge server at `edgeServerUrl`. */
	edgeServer: { domain: string; url: string } | null;
	/** Host port on 127.0.0.1 for the tunnel entrypoint. */
	tunnelPort: number;
	/** Where Traefik reaches the runner's own pages (`http://<gateway>:<port>`; `http://<runner container>:<port>` when the runner is a container). */
	daemonUrl: string;
	/** The runner is a container on the proxy's network: it reaches the proxy by name there, not on the host's 127.0.0.1. */
	onNetwork?: boolean;
	/** The forward-auth paths on the runner, with their unguessable part. */
	authPath: string;
	edgeAuthPath: string;
}

/** What the doctor and the state say about the proxy this runner runs (`HostingState.proxyInfo`). */
export interface ProxyDescription {
	id: string;
	name: string;
	network: string;
	image: string;
	dataDir: string;
	/** A `yard-proxy` of an earlier version was taken over at the last start. */
	adoptedLegacy: boolean;
	/** The name `yard-proxy-<id>` belongs to another runner, so this one uses another. */
	nameConflict: string | null;
}

export interface Route {
	router: string;
	host: string;
	port: number;
	team: boolean;
	/** A name on the edge. */
	edge: boolean;
	/** `http://<container>:<port>` on the project network. */
	url: string;
	/** The org of a session sharing this proxy: its team routes use that org's own auth middleware. */
	org?: string;
	/** A same-origin path on the host: only requests under it go to `url`, with the prefix stripped. */
	pathPrefix?: string;
}

/** One route per host the API asked for: each host its own rule and its own port. */
export function appRoutes(request: Pick<HostedAppRequest, "instanceId" | "hosts" | "app"> & { forwards?: HostedAppRequest["forwards"] }, container: string): Route[] {
	const routes: Route[] = [];
	for (const h of request.hosts) {
		const port = request.app.ports.find((p) => p.name === h.port);
		const host = h.host.toLowerCase();
		if (!port || !port.public || port.protocol === "tcp" || !HOST.test(host)) continue;
		const edge = h.edge ?? false;
		routes.push({ router: `yard-${routerId(request.instanceId)}-${routerId(h.port)}${edge ? "-edge" : ""}`, host, port: port.port, team: h.visibility === "team", edge, url: `http://${container}:${port.port}` });
		(request.forwards ?? []).filter((f) => f.port === h.port).forEach((f, i) => {
			routes.push({ router: `yard-${routerId(request.instanceId)}-${routerId(h.port)}${edge ? "-edge" : ""}-fwd${i}`, host, port: port.port, team: h.visibility === "team", edge, url: f.url, pathPrefix: f.path });
		});
	}
	return routes;
}

/** The runner's verified domains, lower case, the default first. */
export function ownDomains(s: Pick<ProxySettings, "domain" | "domains">): string[] {
	return [...new Set([s.domain, ...(s.domains ?? [])].filter((d): d is string => !!d).map((d) => d.toLowerCase()))];
}

/** The verified domain a host is under: the longest one that matches, or null. */
export function domainOf(host: string, s: Pick<ProxySettings, "domain" | "domains">): string | null {
	return ownDomains(s).filter((d) => host.endsWith(`.${d}`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** A host this proxy may route under these settings: under one of the verified domains, or a name on the edge. */
export function allowedHost(route: Pick<Route, "host" | "edge">, s: Pick<ProxySettings, "domain" | "domains" | "edge">): boolean {
	if (route.edge) return !!s.edge && route.host.endsWith(`.${s.edge.domain}`) && !route.host.slice(0, -s.edge.domain.length - 1).includes(".");
	return domainOf(route.host, s) !== null;
}

/** How a router under one of the runner's own domains gets its certificate: with dns-01, that domain's wildcard. */
function domainTls(s: Pick<ProxySettings, "tls">, domain: string | null): object | undefined {
	if (s.tls === "off") return undefined;
	if (s.tls === "manual") return {};
	if (s.tls === "dns01" && domain) return { certResolver: RESOLVER, domains: [{ main: domain, sans: [`*.${domain}`] }] };
	return { certResolver: RESOLVER };
}

/** A middleware or router name of an org sharing this proxy; the primary's own keep their plain names. */
const memberName = (name: string, org?: string) => (org ? `${name}-${routerId(org)}` : name);

/** What an org that shares this proxy brings: where its own pages are and the domains it verified. */
export interface ProxyMember {
	domains: string[];
	daemonUrl: string;
	authPath: string;
	edgeAuthPath: string;
}

/** The dynamic file with one member org's middlewares, its own pages and its service. */
export function memberConfig(org: string, m: ProxyMember, s: Pick<ProxySettings, "tls">): object {
	const service = memberName("yard-hosting", org);
	const routers: Record<string, object> = {};
	m.domains.forEach((d, i) => {
		const tls = domainTls(s, d);
		routers[`${service}-${i}`] = { rule: `Host(\`yard.${d}\`) || Host(\`hello.${d}\`) || Host(\`${d}\`)`, entryPoints: ["web"], service, priority: 1000, ...(tls ? { tls } : {}) };
	});
	return {
		http: {
			routers,
			services: { [service]: { loadBalancer: { servers: [{ url: m.daemonUrl }], passHostHeader: true } } },
			middlewares: {
				[memberName(AUTH_MW, org)]: { forwardAuth: { address: `${m.daemonUrl}${m.authPath}`, trustForwardHeader: false, forwardBody: false, authRequestHeaders: ["Cookie", "X-Yard-Ticket"] } },
				[memberName(EDGE_MW, org)]: { forwardAuth: { address: `${m.daemonUrl}${m.edgeAuthPath}`, trustForwardHeader: false, forwardBody: false, authRequestHeaders: ["X-Yard-Edge"] } },
			},
		},
	};
}

/** The dynamic file for one instance's routes, under the current settings. */
export function appRouteConfig(routes: Route[], s: Pick<ProxySettings, "tls" | "domain" | "domains" | "edge">): object {
	const routers: Record<string, object> = {};
	const services: Record<string, object> = {};
	const middlewares: Record<string, object> = {};
	for (const r of routes) {
		if (!allowedHost(r, s)) continue;
		const team = r.team ? [`${memberName(AUTH_MW, r.org)}@file`] : [];
		services[r.router] = { loadBalancer: { servers: [{ url: r.url }], passHostHeader: true } };
		if (r.pathPrefix) {
			// Longer rule, so it wins over the host's own router; the sign-in of the host still applies.
			const strip = `${r.router}-strip`;
			middlewares[strip] = { stripPrefix: { prefixes: [r.pathPrefix] } };
			const rule = `Host(\`${r.host}\`) && (Path(\`${r.pathPrefix}\`) || PathPrefix(\`${r.pathPrefix}/\`))`;
			const mw = [...team, strip, `${STRIP_MW}@file`];
			if (!r.edge) {
				const tls = domainTls(s, domainOf(r.host, s));
				routers[r.router] = { rule, entryPoints: ["web"], service: r.router, priority: 1000, middlewares: mw, ...(tls ? { tls } : {}) };
			} else if (s.edge?.mode === "tunnel") {
				routers[r.router] = { rule, entryPoints: ["tunnel"], service: r.router, priority: 1000, middlewares: mw };
			} else {
				routers[r.router] = { rule, entryPoints: ["web"], service: r.router, priority: 1000, middlewares: [`${EDGE_MW}@file`, ...mw], tls: {} };
			}
			continue;
		}
		if (!r.edge) {
			const tls = domainTls(s, domainOf(r.host, s));
			routers[r.router] = { rule: `Host(\`${r.host}\`)`, entryPoints: ["web"], service: r.router, middlewares: [...team, `${STRIP_MW}@file`], ...(tls ? { tls } : {}) };
		} else if (s.edge?.mode === "tunnel") {
			// Only the tunnel client reaches this entrypoint (127.0.0.1): what arrives there came through the edge.
			routers[r.router] = { rule: `Host(\`${r.host}\`)`, entryPoints: ["tunnel"], service: r.router, middlewares: [...team, `${STRIP_MW}@file`] };
		} else {
			// Proxy mode: the edge's https to this origin, with the proxy's own certificate, which the edge pins; nothing without its signature.
			routers[r.router] = { rule: `Host(\`${r.host}\`)`, entryPoints: ["web"], service: r.router, middlewares: [`${memberName(EDGE_MW, r.org)}@file`, ...team, `${STRIP_MW}@file`], tls: {} };
		}
	}
	return { http: { routers, services, ...(Object.keys(middlewares).length ? { middlewares } : {}) } };
}

/** The domains whose wildcard the entrypoint asks for with dns-01: each verified one, or the edge's on the edge. */
const wildcards = (s: ProxySettings): string[] => (ownDomains(s).length ? ownDomains(s) : s.edgeServer ? [s.edgeServer.domain] : []);

export function staticConfig(s: ProxySettings): object {
	const acme = s.tls === "http01" || s.tls === "dns01";
	return {
		global: { checkNewVersion: false, sendAnonymousUsage: false },
		log: { level: "INFO" },
		// One line per request, for each app's Proxy log (`access-log.ts`): a few fields, no headers.
		accessLog: accessLogConfig(),
		entryPoints: {
			web: {
				address: `:${WEB_PORT}`,
				transport: { respondingTimeouts: { readTimeout: "0s", writeTimeout: "0s", idleTimeout: "0s" } },
				// dns-01: the wildcard is asked for once, on the entrypoint, not per host.
				...(s.tls === "dns01" && wildcards(s).length ? { http: { tls: { certResolver: RESOLVER, domains: wildcards(s).map((d) => ({ main: d, sans: [`*.${d}`] })) } } } : {}),
			},
			...(s.tls === "http01" ? { http: { address: `:${HTTP_PORT}`, http: { redirections: { entryPoint: { to: "web", scheme: "https", permanent: true } } } } } : {}),
			...(s.edge?.mode === "tunnel" ? { tunnel: { address: `:${TUNNEL_PORT}`, transport: { respondingTimeouts: { readTimeout: "0s", writeTimeout: "0s", idleTimeout: "0s" } } } } : {}),
		},
		...(acme
			? {
					certificatesResolvers: {
						[RESOLVER]: {
							acme: {
								...(s.acmeEmail ? { email: s.acmeEmail } : {}),
								storage: "/acme/acme.json",
								...(s.tls === "http01" ? { httpChallenge: { entryPoint: "http" } } : { dnsChallenge: { provider: "cloudflare" } }),
							},
						},
					},
				}
			: {}),
		providers: { file: { directory: "/etc/traefik/dynamic", watch: true } },
	};
}

/** The runner's own routes: its pages, the origin proof, the catch-all, the middlewares, the edge server. */
export function hostingConfig(s: ProxySettings): object {
	const daemon = "yard-hosting";
	// Behind another proxy the catch-all takes the verified domains only: any other Host never reaches the runner's pages.
	const domains = ownDomains(s);
	const catchAll = s.behind && domains.length > 0 ? `HostRegexp(\`^(?:[a-z0-9-]+\\.)*(?:${domains.map(escapeRegex).join("|")})$\`)` : "HostRegexp(`^.+$`)";
	const routers: Record<string, object> = {
		// A proxy-mode origin proves it is this runner (the API checks it like a direct address), over https and plain.
		"yard-proof": { rule: "PathPrefix(`/.well-known/yard-runner`)", entryPoints: ["web"], service: daemon, priority: 2000, tls: {} },
		"yard-proof-plain": { rule: "PathPrefix(`/.well-known/yard-runner`)", entryPoints: ["web"], service: daemon, priority: 2000 },
		"yard-catchall": { rule: catchAll, entryPoints: ["web"], service: daemon, priority: 1 },
		"yard-catchall-tls": { rule: catchAll, entryPoints: ["web"], service: daemon, priority: 1, tls: {} },
	};
	// The runner's own names under each verified domain; the default keeps the router name it always had.
	ownDomains(s).forEach((d, i) => {
		const tls = domainTls(s, d);
		routers[i === 0 ? "yard-hosting" : `yard-hosting-${i}`] = { rule: `Host(\`yard.${d}\`) || Host(\`hello.${d}\`) || Host(\`${d}\`)`, entryPoints: ["web"], service: daemon, priority: 1000, ...(tls ? { tls } : {}) };
	});
	if (s.edge?.mode === "tunnel") routers["yard-catchall-tunnel"] = { rule: "HostRegexp(`^.+$`)", entryPoints: ["tunnel"], service: daemon, priority: 1 };
	const services: Record<string, object> = { [daemon]: { loadBalancer: { servers: [{ url: s.daemonUrl }], passHostHeader: true } } };
	if (s.edgeServer) {
		const e = s.edgeServer.domain.toLowerCase();
		const edgeTls = s.tls === "off" ? undefined : s.tls === "manual" ? {} : { certResolver: RESOLVER, domains: [{ main: e, sans: [`*.${e}`] }] };
		services["yard-edge"] = { loadBalancer: { servers: [{ url: s.edgeServer.url }], passHostHeader: true } };
		routers["yard-edge"] = { rule: `HostRegexp(\`^[a-z0-9-]{1,63}\\.${escapeRegex(e)}$\`) || Host(\`${e}\`)`, entryPoints: ["web"], service: "yard-edge", priority: 500, ...(edgeTls ? { tls: edgeTls } : {}) };
	}
	return {
		http: {
			routers,
			services,
			middlewares: {
				[AUTH_MW]: { forwardAuth: { address: `${s.daemonUrl}${s.authPath}`, trustForwardHeader: false, forwardBody: false, authRequestHeaders: ["Cookie", "X-Yard-Ticket"] } },
				[EDGE_MW]: { forwardAuth: { address: `${s.daemonUrl}${s.edgeAuthPath}`, trustForwardHeader: false, forwardBody: false, authRequestHeaders: ["X-Yard-Edge"] } },
				// An empty value removes the header: the app never sees the ticket or the edge's signature.
				[STRIP_MW]: { headers: { customRequestHeaders: { "X-Yard-Ticket": "", "X-Yard-Edge": "" } } },
				// The name route files written before hosting was part of the runner still use.
				"yard-strip-ticket": { headers: { customRequestHeaders: { "X-Yard-Ticket": "" } } },
			},
		},
		...(s.tls === "manual"
			? { tls: { certificates: [{ certFile: "/etc/traefik/certs/cert.pem", keyFile: "/etc/traefik/certs/key.pem" }], stores: { default: { defaultCertificate: { certFile: "/etc/traefik/certs/cert.pem", keyFile: "/etc/traefik/certs/key.pem" } } } } }
			: {}),
	};
}

const writeJson = (file: string, value: object) => {
	writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o644 });
	renameSync(`${file}.tmp`, file);
};

/** What hosting needs from a proxy: Traefik in production, an in-process stand-in in tests. */
export interface HostingProxy {
	/** The container and network names; set by `prepare` (stand-ins without Docker have none). */
	readonly names?: ProxyNames;
	/**
	 * Settles the proxy's names and takes over a `yard-proxy` of an earlier version that this runner's data directory
	 * started. Before anything asks who holds the proxy's ports.
	 */
	prepare?(): Promise<void>;
	/** The container as Docker reports it (null: there is none). */
	inspect?(): Promise<ContainerInfo | null>;
	/** Whether the running container is what the last `start` made: `ok`, or why not (missing, replaced, drifted). */
	check?(): Promise<"ok" | "missing" | "replaced" | "drifted">;
	/** The networks the running proxy is on; null when it is not running. */
	networks?(): Promise<string[] | null>;
	describe?(): ProxyDescription | null;
	/** The network the runner's own pages are reached on; created before they bind its gateway address. */
	ensureNetwork(): Promise<void>;
	/** Writes the configuration and (re)creates the proxy when it is missing, stopped or configured differently. */
	start(s: ProxySettings): Promise<void>;
	/** Removes the proxy (hosting turned off). Route files stay, for when it comes back. */
	stop(): Promise<void>;
	running(): Promise<boolean>;
	join(network: string): Promise<void>;
	leave(network: string): Promise<void>;
	publish(instanceId: string, routes: Route[]): void;
	unpublish(instanceId: string): void;
	/** Instance ids with routes (after a runner restart). */
	published(): string[];
	/** Where the tunnel client sends what comes through the tunnel (`127.0.0.1:<port>`, or the proxy by name from a runner container), or null. */
	tunnelEntrypoint(): string | null;
	/** Where to read the certificate a proxy-mode origin shows (`host:port` of `listen`). */
	originAddress(): string | null;
}

const anyAddress = (h: string) => h === "" || h === "0.0.0.0" || h === "::" || h === "[::]";
const sameHost = (a: string, b: string) => (anyAddress(a) && anyAddress(b)) || a.replace(/^\[|\]$/g, "") === b.replace(/^\[|\]$/g, "");

export interface ProxyOptions {
	/** The per-runner id (`identity.ts`). */
	id: string;
	/** An identical `docker run` that failed is not repeated within this long. */
	backoffMs?: number;
}

export class Proxy implements HostingProxy {
	readonly dynamicDir: string;
	private readonly routesDir: string;
	private settings: ProxySettings | null = null;
	private current: ProxyNames;
	private adopted = false;
	private prepared = false;
	private conflict: string | null = null;
	/** What the last successful `start` ran with. */
	private started: { hash: string } | null = null;
	/** The last `docker run` that failed: not repeated unchanged before `backoffMs` has passed. */
	private failed: { sig: string; error: string; at: number } | null = null;

	constructor(
		private readonly docker: Docker,
		private readonly dir: string,
		private readonly o: ProxyOptions,
	) {
		this.dynamicDir = join(dir, "dynamic");
		this.routesDir = join(dir, "routes");
		this.current = proxyNames(o.id);
	}

	/** The proxy's request log on this machine (`access-log.ts` reads it). */
	get accessLogFile(): string {
		return join(this.dir, "access", "access.log");
	}

	get names(): ProxyNames {
		return this.current;
	}

	describe(): ProxyDescription {
		return { id: this.o.id, name: this.current.container, network: this.current.network, image: PROXY_IMAGE, dataDir: this.dir, adoptedLegacy: this.adopted, nameConflict: this.conflict };
	}

	/** A container that is not this runner's own: another runner's label, or another data directory behind the same id. */
	private foreign(info: ContainerInfo): boolean {
		const owner = info.labels["yard.runner"];
		if (owner !== undefined && owner !== this.o.id) return true;
		const dynamic = info.mounts.find((m) => m.destination === DYNAMIC_MOUNT);
		return owner !== undefined && !!dynamic && resolve(dynamic.source) !== resolve(this.dynamicDir);
	}

	/**
	 * Settles the names. `yard-proxy-<id>` is this runner's unless a container of that name belongs to another runner
	 * (never removed): then the next free `yard-proxy-<id>-<n>`. And a `yard-proxy` of an earlier version that this
	 * runner's data directory started (its dynamic mount is ours, it has no runner label) is taken over: removed here,
	 * so its port is free, and created again under the new name, labels and network by `start`. One that belongs to
	 * another data directory is left alone.
	 */
	async prepare(): Promise<void> {
		this.prepared = true;
		this.conflict = null;
		for (let n = 0; n < NAME_TRIES; n++) {
			const names = proxyNames(this.o.id, n);
			const info = await inspectContainer(this.docker, names.container);
			if (info && this.foreign(info)) {
				this.conflict = `a container named ${names.container} belongs to another runner (label yard.runner=${info.labels["yard.runner"]})`;
				continue;
			}
			this.current = names;
			break;
		}
		if (this.conflict && this.current.container === proxyNames(this.o.id, NAME_TRIES - 1).container) throw new Error(`${this.conflict}: no free proxy name left`);
		const legacy = await inspectContainer(this.docker, LEGACY_PROXY);
		if (legacy && legacy.labels["yard.hosting"] === "1" && legacy.labels["yard.runner"] === undefined) {
			const dynamic = legacy.mounts.find((m) => m.destination === DYNAMIC_MOUNT);
			if (dynamic && resolve(dynamic.source) === resolve(this.dynamicDir)) {
				await removeContainer(this.docker, LEGACY_PROXY);
				this.adopted = true;
			}
		}
	}

	async check(): Promise<"ok" | "missing" | "replaced" | "drifted"> {
		const info = await this.inspect();
		if (!info?.running) return "missing";
		if (info.labels["yard.runner"] !== this.o.id || (this.started && info.labels["yard.proxy.config"] !== this.started.hash)) return "replaced";
		if (this.settings && !this.publishesWanted(info, this.settings)) return "drifted";
		return "ok";
	}

	async inspect(): Promise<ContainerInfo | null> {
		return inspectContainer(this.docker, this.current.container);
	}

	async networks(): Promise<string[] | null> {
		const info = await this.inspect();
		return info?.running ? Object.keys(info.ips) : null;
	}

	/** The host addresses the settings want published, as `{ host, port, containerPort }`. */
	private wantedPorts(s: ProxySettings): { host: string; port: number; containerPort: number }[] {
		const host = s.listen.slice(0, s.listen.lastIndexOf(":")) || "0.0.0.0";
		return [
			{ host, port: Number(s.listen.slice(s.listen.lastIndexOf(":") + 1)), containerPort: WEB_PORT },
			...(s.tls === "http01" ? [{ host, port: 80, containerPort: HTTP_PORT }] : []),
			...(s.edge?.mode === "tunnel" ? [{ host: "127.0.0.1", port: s.tunnelPort, containerPort: TUNNEL_PORT }] : []),
		];
	}

	/** Whether the container publishes what the settings want. Unknown (Docker told no ports) counts as a match: the config hash decides then. */
	private publishesWanted(info: ContainerInfo, s: ProxySettings): boolean {
		if (info.published.length === 0) return true;
		return this.wantedPorts(s).every((w) => info.published.some((p) => p.containerPort === w.containerPort && p.port === w.port && sameHost(p.host, w.host)));
	}

	/** Orgs of other sessions in this process that share this proxy, by org id. */
	private readonly members = new Map<string, ProxyMember>();
	/** The settings `start` was given, before the members' domains are added. */
	private base: ProxySettings | null = null;

	/** The base settings with every member's verified domains added, so their hosts are allowed and certified. */
	private effective(base: ProxySettings): ProxySettings {
		const extra = [...this.members.values()].flatMap((m) => m.domains);
		return extra.length ? { ...base, domains: [...new Set([...(base.domains ?? []), ...extra])] } : base;
	}

	/** Another org's session shares this proxy: its domains are allowed, its pages and auth are routed to it. */
	async attach(org: string, member: ProxyMember): Promise<void> {
		this.members.set(org, member);
		if (this.base) await this.start(this.base);
	}

	async detach(org: string): Promise<void> {
		if (!this.members.delete(org)) return;
		rmSync(join(this.dynamicDir, `hosting-${routerId(org)}.yml`), { force: true });
		for (const f of existsSync(this.dynamicDir) ? readdirSync(this.dynamicDir) : []) if (f.startsWith(`app-${memberPrefix(org)}`)) rmSync(join(this.dynamicDir, f), { force: true });
		if (this.base) await this.start(this.base);
	}

	async start(given: ProxySettings): Promise<void> {
		this.base = given;
		const s = this.effective(given);
		this.settings = s;
		if (!this.prepared) await this.prepare();
		const { container } = this.current;
		mkdirSync(this.dynamicDir, { recursive: true, mode: 0o755 });
		mkdirSync(this.routesDir, { recursive: true, mode: 0o700 });
		const acmeDir = join(this.dir, "acme");
		mkdirSync(acmeDir, { recursive: true, mode: 0o700 });
		const staticFile = join(this.dir, "traefik.yml");
		const statics = staticConfig(s);
		writeJson(staticFile, statics);
		// From before hosting was part of the runner: the old name of the runner's own routes.
		rmSync(join(this.dynamicDir, "hoster.yml"), { force: true });
		writeJson(join(this.dynamicDir, "hosting.yml"), hostingConfig(s));
		for (const [org, m] of this.members) writeJson(join(this.dynamicDir, `hosting-${routerId(org)}.yml`), memberConfig(org, m, s));
		// The settings decide which hosts may have routes: every instance's file is written again.
		for (const instance of this.published()) this.write(instance);
		// Traefik reads its static file once: a change needs the container recreated.
		const hashFor = (n: ProxyNames) => createHash("sha256").update(JSON.stringify([statics, s.listen, s.cert, s.key, s.dnsTokenFile, s.tunnelPort, this.dir, PROXY_IMAGE, n.container, n.network, n.id])).digest("hex").slice(0, 16);
		const hash = hashFor(this.current);
		const existing = await inspectContainer(this.docker, container);
		// Running as configured, and publishing what the settings want: nothing to do. A drifted address, a stopped,
		// created-only or differently configured container is replaced.
		if (existing?.running && existing.labels["yard.proxy.config"] === hash && this.publishesWanted(existing, s)) {
			this.failed = null;
			this.started = { hash };
			return;
		}
		if (!(await imageExists(this.docker, PROXY_IMAGE))) {
			const pulled = await this.docker.run(["pull", PROXY_IMAGE], { timeoutMs: 600_000 });
			if (pulled.code !== 0) throw new Error(`docker pull ${PROXY_IMAGE}: ${pulled.stderr.trim()}`);
		}
		const certs = s.tls === "manual" && s.cert && s.key ? ["-v", `${s.cert}:/etc/traefik/certs/cert.pem:ro`, "-v", `${s.key}:/etc/traefik/certs/key.pem:ro`] : [];
		const ports = this.wantedPorts(s).flatMap((w) => ["-p", `${w.host}:${w.port}:${w.containerPort}`]);
		// The DNS provider's token stays a file: Traefik reads it through `CF_DNS_API_TOKEN_FILE`, never from the environment.
		const dns = s.tls === "dns01" && s.dnsTokenFile ? ["-v", `${s.dnsTokenFile}:/run/secrets/cf_token:ro`, "-e", "CF_DNS_API_TOKEN_FILE=/run/secrets/cf_token"] : [];
		const acmeFile = join(acmeDir, "acme.json");
		if (!existsSync(acmeFile)) writeFileSync(acmeFile, "", { mode: 0o600 });
		chmodSync(acmeFile, 0o600);
		const accessDir = join(this.dir, "access");
		mkdirSync(accessDir, { recursive: true, mode: 0o755 });
		if (!existsSync(this.accessLogFile)) writeFileSync(this.accessLogFile, "", { mode: 0o644 });
		const argv = (n: ProxyNames) => [
			"run", "-d", "--name", n.container, "--restart", "unless-stopped",
			"--network", n.network,
			...ports,
			"--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
			"--label", "yard.hosting=1", "--label", `yard.runner=${n.id}`, "--label", `yard.proxy.config=${hashFor(n)}`, "--label", `yard.proxy.listen=${s.listen}`,
			"-v", `${staticFile}:/etc/traefik/traefik.yml:ro`,
			"-v", `${this.dynamicDir}:${DYNAMIC_MOUNT}:ro`,
			"-v", `${acmeDir}:/acme`,
			"-v", `${accessDir}:${ACCESS_LOG_MOUNT}`,
			...certs,
			...dns,
			PROXY_IMAGE,
		];
		let args = argv(this.current);
		const sig = args.join("\0");
		const backoff = this.o.backoffMs ?? 15_000;
		// The same command failed a moment ago and nothing about it changed: say why, do not run it again.
		if (this.failed?.sig === sig && Date.now() - this.failed.at < backoff) throw new Error(`${this.failed.error} (the same docker run failed ${Math.round((Date.now() - this.failed.at) / 1000)} s ago; it is not repeated before the next retry)`);
		// Whatever is left under the name (stopped, created only, wrong ports) goes first; another runner's never does.
		if (existing && !this.foreign(existing)) await removeContainer(this.docker, container);
		let r = await this.docker.run(args, { timeoutMs: 120_000 });
		if (r.code !== 0 && /already in use|container name .* is already|Conflict/i.test(r.stderr)) {
			// The name is held by something the inspect above did not show as ours: look again and change something.
			const holder = await inspectContainer(this.docker, container);
			if (holder && this.foreign(holder)) {
				await this.prepare();
				args = argv(this.current);
			} else await removeContainer(this.docker, container);
			await ensureNetwork(this.docker, this.current.network, { "yard.runner": this.current.id });
			r = await this.docker.run(args, { timeoutMs: 120_000 });
		}
		if (r.code !== 0) {
			const error = `starting the proxy ${this.current.container}: ${r.stderr.trim()}`;
			this.failed = { sig: args.join("\0"), error, at: Date.now() };
			throw new Error(error);
		}
		this.failed = null;
		this.started = { hash: hashFor(this.current) };
	}

	async stop(): Promise<void> {
		await removeContainer(this.docker, this.current.container);
	}

	async running(): Promise<boolean> {
		return (await inspectContainer(this.docker, this.current.container))?.running ?? false;
	}

	async ensureNetwork(): Promise<void> {
		await ensureNetwork(this.docker, this.current.network, { "yard.runner": this.o.id });
	}

	/** Lets the proxy reach the apps of a project network. */
	async join(network: string): Promise<void> {
		await connectNetwork(this.docker, network, this.current.container);
	}

	async leave(network: string): Promise<void> {
		await this.docker.run(["network", "disconnect", "-f", network, this.current.container]);
	}

	private file(instanceId: string): string {
		return join(this.dynamicDir, `app-${routerId(instanceId)}.yml`);
	}

	private routesFile(instanceId: string): string {
		return join(this.routesDir, `${routerId(instanceId)}.json`);
	}

	/** An instance's dynamic file from its kept routes, under the current settings. */
	private write(instanceId: string): void {
		const file = this.routesFile(instanceId);
		if (!existsSync(file) || !this.settings) return;
		const routes = JSON.parse(readFileSync(file, "utf8")) as Route[];
		writeJson(this.file(instanceId), appRouteConfig(routes.map((r) => ({ ...r, edge: r.edge ?? false })), this.settings));
	}

	/** Puts an instance's routes live (the ones its hosts may have under the current settings). */
	publish(instanceId: string, routes: Route[]): void {
		if (routes.length === 0) return this.unpublish(instanceId);
		mkdirSync(this.dynamicDir, { recursive: true, mode: 0o755 });
		mkdirSync(this.routesDir, { recursive: true, mode: 0o700 });
		writeJson(this.routesFile(instanceId), routes);
		this.write(instanceId);
	}

	unpublish(instanceId: string): void {
		rmSync(this.file(instanceId), { force: true });
		rmSync(this.routesFile(instanceId), { force: true });
	}

	published(): string[] {
		const ids = new Set<string>();
		if (existsSync(this.routesDir)) for (const f of readdirSync(this.routesDir)) if (f.endsWith(".json")) ids.add(f.slice(0, -5));
		if (existsSync(this.dynamicDir)) for (const f of readdirSync(this.dynamicDir)) if (f.startsWith("app-") && f.endsWith(".yml")) ids.add(f.slice(4, -4));
		return [...ids].filter((id) => !MEMBER_STEM.test(id));
	}

	/** The instance ids a member org has routes for (as the org knows them). */
	publishedFor(org: string): string[] {
		const prefix = memberPrefix(org);
		const ids = new Set<string>();
		if (existsSync(this.routesDir)) for (const f of readdirSync(this.routesDir)) if (f.endsWith(".json") && f.startsWith(prefix)) ids.add(f.slice(prefix.length, -5));
		return [...ids];
	}

	tunnelEntrypoint(): string | null {
		if (this.settings?.edge?.mode !== "tunnel") return null;
		return this.settings.onNetwork ? `${this.current.container}:${TUNNEL_PORT}` : `127.0.0.1:${this.settings.tunnelPort}`;
	}

	originAddress(): string | null {
		if (!this.settings) return null;
		if (this.settings.onNetwork) return `${this.current.container}:${WEB_PORT}`;
		const l = this.settings.listen;
		const host = l.slice(0, l.lastIndexOf(":"));
		return `${!host || host === "0.0.0.0" || host === "::" || host === "[::]" ? "127.0.0.1" : host}:${l.slice(l.lastIndexOf(":") + 1)}`;
	}
}

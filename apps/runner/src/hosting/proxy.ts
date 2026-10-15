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
import { connectNetwork, type Docker, ensureNetwork, imageExists, inspectContainer, removeContainer } from "./docker.ts";

export const PROXY_IMAGE = "traefik:v3.4";
export const PROXY_CONTAINER = "yard-proxy";
export const PROXY_NETWORK = "yard-proxy";
/** Ports Traefik listens on inside its container: `listen`, :80 (http-01), the tunnel's. */
const WEB_PORT = 8000;
const HTTP_PORT = 8080;
const TUNNEL_PORT = 8001;
const AUTH_MW = "yard-team-auth";
const EDGE_MW = "yard-edge-auth";
const STRIP_MW = "yard-strip-headers";
const RESOLVER = "yard-acme";

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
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

export interface Route {
	router: string;
	host: string;
	port: number;
	team: boolean;
	/** A name on the edge. */
	edge: boolean;
	/** `http://<container>:<port>` on the project network. */
	url: string;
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

/** The dynamic file for one instance's routes, under the current settings. */
export function appRouteConfig(routes: Route[], s: Pick<ProxySettings, "tls" | "domain" | "domains" | "edge">): object {
	const routers: Record<string, object> = {};
	const services: Record<string, object> = {};
	const middlewares: Record<string, object> = {};
	for (const r of routes) {
		if (!allowedHost(r, s)) continue;
		const team = r.team ? [`${AUTH_MW}@file`] : [];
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
			routers[r.router] = { rule: `Host(\`${r.host}\`)`, entryPoints: ["web"], service: r.router, middlewares: [`${EDGE_MW}@file`, ...team, `${STRIP_MW}@file`], tls: {} };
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

export class Proxy implements HostingProxy {
	readonly dynamicDir: string;
	private readonly routesDir: string;
	private settings: ProxySettings | null = null;

	constructor(
		private readonly docker: Docker,
		private readonly dir: string,
	) {
		this.dynamicDir = join(dir, "dynamic");
		this.routesDir = join(dir, "routes");
	}

	async start(s: ProxySettings): Promise<void> {
		this.settings = s;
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
		// The settings decide which hosts may have routes: every instance's file is written again.
		for (const id of this.published()) this.write(id);
		// Traefik reads its static file once: a change needs the container recreated.
		const hash = createHash("sha256").update(JSON.stringify([statics, s.listen, s.cert, s.key, s.dnsTokenFile, s.tunnelPort, this.dir, PROXY_IMAGE])).digest("hex").slice(0, 16);
		const current = await inspectContainer(this.docker, PROXY_CONTAINER);
		// The mapping Docker holds is what decides where the proxy listens: a container made with another address is recreated even when the hash matches.
		const at = s.listen.lastIndexOf(":");
		const wantHost = s.listen.slice(0, at) || "0.0.0.0";
		const wantPort = s.listen.slice(at + 1);
		const published = current?.ports ?? [];
		const mapped = published.length === 0 || published.some((p) => String(p.port) === wantPort && (p.host === wantHost || (wantHost === "0.0.0.0" && p.host === "::")));
		if (current?.running && current.labels["yard.proxy.config"] === hash && mapped) return;
		await removeContainer(this.docker, PROXY_CONTAINER);
		if (!(await imageExists(this.docker, PROXY_IMAGE))) {
			const pulled = await this.docker.run(["pull", PROXY_IMAGE], { timeoutMs: 600_000 });
			if (pulled.code !== 0) throw new Error(`docker pull ${PROXY_IMAGE}: ${pulled.stderr.trim()}`);
		}
		const certs = s.tls === "manual" && s.cert && s.key ? ["-v", `${s.cert}:/etc/traefik/certs/cert.pem:ro`, "-v", `${s.key}:/etc/traefik/certs/key.pem:ro`] : [];
		const listenHost = s.listen.slice(0, s.listen.lastIndexOf(":")) || "0.0.0.0";
		const ports = [
			"-p", `${s.listen}:${WEB_PORT}`,
			...(s.tls === "http01" ? ["-p", `${listenHost}:80:${HTTP_PORT}`] : []),
			...(s.edge?.mode === "tunnel" ? ["-p", `127.0.0.1:${s.tunnelPort}:${TUNNEL_PORT}`] : []),
		];
		// The DNS provider's token stays a file: Traefik reads it through `CF_DNS_API_TOKEN_FILE`, never from the environment.
		const dns = s.tls === "dns01" && s.dnsTokenFile ? ["-v", `${s.dnsTokenFile}:/run/secrets/cf_token:ro`, "-e", "CF_DNS_API_TOKEN_FILE=/run/secrets/cf_token"] : [];
		const acmeFile = join(acmeDir, "acme.json");
		if (!existsSync(acmeFile)) writeFileSync(acmeFile, "", { mode: 0o600 });
		chmodSync(acmeFile, 0o600);
		const r = await this.docker.run([
			"run", "-d", "--name", PROXY_CONTAINER, "--restart", "unless-stopped",
			"--network", PROXY_NETWORK,
			...ports,
			"--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
			"--label", "yard.hosting=1", "--label", `yard.proxy.config=${hash}`, "--label", `yard.proxy.listen=${s.listen}`,
			"-v", `${staticFile}:/etc/traefik/traefik.yml:ro`,
			"-v", `${this.dynamicDir}:/etc/traefik/dynamic:ro`,
			"-v", `${acmeDir}:/acme`,
			...certs,
			...dns,
			PROXY_IMAGE,
		], { timeoutMs: 120_000 });
		if (r.code !== 0) throw new Error(`starting the proxy: ${r.stderr.trim()}`);
	}

	async stop(): Promise<void> {
		await removeContainer(this.docker, PROXY_CONTAINER);
	}

	async running(): Promise<boolean> {
		return (await inspectContainer(this.docker, PROXY_CONTAINER))?.running ?? false;
	}

	async ensureNetwork(): Promise<void> {
		await ensureNetwork(this.docker, PROXY_NETWORK);
	}

	/** Lets the proxy reach the apps of a project network. */
	async join(network: string): Promise<void> {
		await connectNetwork(this.docker, network, PROXY_CONTAINER);
	}

	async leave(network: string): Promise<void> {
		await this.docker.run(["network", "disconnect", "-f", network, PROXY_CONTAINER]);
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
		return [...ids];
	}

	tunnelEntrypoint(): string | null {
		if (this.settings?.edge?.mode !== "tunnel") return null;
		return this.settings.onNetwork ? `${PROXY_CONTAINER}:${TUNNEL_PORT}` : `127.0.0.1:${this.settings.tunnelPort}`;
	}

	originAddress(): string | null {
		if (!this.settings) return null;
		if (this.settings.onNetwork) return `${PROXY_CONTAINER}:${WEB_PORT}`;
		const l = this.settings.listen;
		const host = l.slice(0, l.lastIndexOf(":"));
		return `${!host || host === "0.0.0.0" || host === "::" || host === "[::]" ? "127.0.0.1" : host}:${l.slice(l.lastIndexOf(":") + 1)}`;
	}
}

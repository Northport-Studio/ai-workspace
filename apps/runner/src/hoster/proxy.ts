/**
 * The reverse proxy: Traefik v3 in a container (`yard-proxy`) listening on
 * the hoster's `listen` address. The hoster writes its configuration:
 *
 * - a static `traefik.yml`: one entrypoint with read, write and idle
 *   timeouts off (WebSockets and dev servers are not cut), and the file
 *   provider watching `dynamic/`;
 * - `dynamic/hoster.yml`: the hoster's own names (`yard.`, `hello.`, the
 *   bare domain), the catch-all (Traefik v3 form `HostRegexp(`^.+$`)`,
 *   lowest priority) to the daemon's 404 page, the forward-auth middleware
 *   for `team` hosts and the one that strips the ticket header;
 * - `dynamic/app-<instance>.yml` per running instance: one router per host,
 *   each with its own `Host()` rule and its own port, written only once the
 *   instance passed its health check, so a route never points at an app
 *   that is not up.
 *
 * Routes are files, not Docker labels: the proxy then needs no Docker
 * socket (it faces the internet), and the health gate is ours. Files are
 * JSON, which YAML reads as is, so no value needs YAML escaping.
 *
 * The daemon itself listens on the `yard-proxy` network's gateway address,
 * reachable from containers but not from outside the machine.
 */
import type { HosterAppRequest } from "@yard/shared/protocol";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Docker, ensureNetwork, imageExists, inspectContainer, removeContainer } from "./docker.ts";

export const PROXY_IMAGE = "traefik:v3.4";
export const PROXY_CONTAINER = "yard-proxy";
export const PROXY_NETWORK = "yard-proxy";
/** The port Traefik listens on inside its container; the host's `listen` maps to it. */
const PROXY_PORT = 8000;
const AUTH_MW = "yard-team-auth";
const STRIP_MW = "yard-strip-ticket";

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
const routerId = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "-");

export interface ProxySettings {
	domain: string;
	listen: string;
	tls: "off" | "manual";
	cert?: string;
	key?: string;
	/** Where Traefik reaches the daemon (`http://<gateway>:<port>`). */
	daemonUrl: string;
	/** The forward-auth path on the daemon, with its unguessable part. */
	authPath: string;
}

export interface Route {
	router: string;
	host: string;
	port: number;
	team: boolean;
	/** `http://<container>:<port>` on the project network. */
	url: string;
}

/** One route per host the API asked for: each host its own rule and its own port. */
export function appRoutes(request: Pick<HosterAppRequest, "instanceId" | "hosts" | "app">, container: string): Route[] {
	const routes: Route[] = [];
	for (const h of request.hosts) {
		const port = request.app.ports.find((p) => p.name === h.port);
		const host = h.host.toLowerCase();
		if (!port || !port.public || port.protocol === "tcp" || !HOST.test(host)) continue;
		routes.push({ router: `yard-${routerId(request.instanceId)}-${routerId(h.port)}`, host, port: port.port, team: h.visibility === "team", url: `http://${container}:${port.port}` });
	}
	return routes;
}

/** The dynamic file for one instance's routes. */
export function appRouteConfig(routes: Route[]): object {
	const routers: Record<string, object> = {};
	const services: Record<string, object> = {};
	for (const r of routes) {
		routers[r.router] = { rule: `Host(\`${r.host}\`)`, entryPoints: ["web"], service: r.router, ...(r.team ? { middlewares: [`${AUTH_MW}@file`, `${STRIP_MW}@file`] } : {}) };
		services[r.router] = { loadBalancer: { servers: [{ url: r.url }], passHostHeader: true } };
	}
	return { http: { routers, services } };
}

export function staticConfig(s: ProxySettings): object {
	return {
		global: { checkNewVersion: false, sendAnonymousUsage: false },
		log: { level: "INFO" },
		entryPoints: {
			web: {
				address: `:${PROXY_PORT}`,
				transport: { respondingTimeouts: { readTimeout: "0s", writeTimeout: "0s", idleTimeout: "0s" } },
				...(s.tls === "manual" ? { http: { tls: {} } } : {}),
			},
		},
		providers: { file: { directory: "/etc/traefik/dynamic", watch: true } },
	};
}

export function hosterConfig(s: ProxySettings): object {
	const d = s.domain.toLowerCase();
	return {
		http: {
			routers: {
				"yard-hoster": { rule: `Host(\`yard.${d}\`) || Host(\`hello.${d}\`) || Host(\`${d}\`)`, entryPoints: ["web"], service: "yard-hoster", priority: 1000 },
				"yard-catchall": { rule: "HostRegexp(`^.+$`)", entryPoints: ["web"], service: "yard-hoster", priority: 1 },
			},
			services: { "yard-hoster": { loadBalancer: { servers: [{ url: s.daemonUrl }], passHostHeader: true } } },
			middlewares: {
				[AUTH_MW]: { forwardAuth: { address: `${s.daemonUrl}${s.authPath}`, trustForwardHeader: false, forwardBody: false, authRequestHeaders: ["Cookie", "X-Yard-Ticket"] } },
				// An empty value removes the header: the app never sees the ticket.
				[STRIP_MW]: { headers: { customRequestHeaders: { "X-Yard-Ticket": "" } } },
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

export class Proxy {
	readonly dynamicDir: string;

	constructor(
		private readonly docker: Docker,
		private readonly dir: string,
	) {
		this.dynamicDir = join(dir, "dynamic");
	}

	/** Writes the configuration and (re)creates the proxy container when it is missing, stopped or configured differently. */
	async start(s: ProxySettings): Promise<void> {
		mkdirSync(this.dynamicDir, { recursive: true, mode: 0o755 });
		const staticFile = join(this.dir, "traefik.yml");
		const statics = staticConfig(s);
		writeJson(staticFile, statics);
		writeJson(join(this.dynamicDir, "hoster.yml"), hosterConfig(s));
		// Traefik reads its static file once: a change needs the container recreated.
		const hash = createHash("sha256").update(JSON.stringify([statics, s.listen, s.cert, s.key, PROXY_IMAGE])).digest("hex").slice(0, 16);
		const current = await inspectContainer(this.docker, PROXY_CONTAINER);
		if (current?.running && current.labels["yard.proxy.config"] === hash) return;
		await removeContainer(this.docker, PROXY_CONTAINER);
		if (!(await imageExists(this.docker, PROXY_IMAGE))) {
			const pulled = await this.docker.run(["pull", PROXY_IMAGE], { timeoutMs: 600_000 });
			if (pulled.code !== 0) throw new Error(`docker pull ${PROXY_IMAGE}: ${pulled.stderr.trim()}`);
		}
		const certs = s.tls === "manual" && s.cert && s.key ? ["-v", `${s.cert}:/etc/traefik/certs/cert.pem:ro`, "-v", `${s.key}:/etc/traefik/certs/key.pem:ro`] : [];
		const r = await this.docker.run([
			"run", "-d", "--name", PROXY_CONTAINER, "--restart", "unless-stopped",
			"--network", PROXY_NETWORK,
			"-p", `${s.listen}:${PROXY_PORT}`,
			"--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
			"--label", "yard.hoster=1", "--label", `yard.proxy.config=${hash}`,
			"-v", `${staticFile}:/etc/traefik/traefik.yml:ro`,
			"-v", `${this.dynamicDir}:/etc/traefik/dynamic:ro`,
			...certs,
			PROXY_IMAGE,
		], { timeoutMs: 120_000 });
		if (r.code !== 0) throw new Error(`starting the proxy: ${r.stderr.trim()}`);
	}

	/** The network the daemon is reached on; created before the daemon binds its gateway address. */
	async ensureNetwork(): Promise<void> {
		await ensureNetwork(this.docker, PROXY_NETWORK);
	}

	/** Lets the proxy reach the apps of a project network. */
	async join(network: string): Promise<void> {
		const r = await this.docker.run(["network", "connect", network, PROXY_CONTAINER]);
		if (r.code !== 0 && !/already exists|already attached|endpoint with name/i.test(r.stderr)) throw new Error(`connecting the proxy to ${network}: ${r.stderr.trim()}`);
	}

	async leave(network: string): Promise<void> {
		await this.docker.run(["network", "disconnect", "-f", network, PROXY_CONTAINER]);
	}

	private file(instanceId: string): string {
		return join(this.dynamicDir, `app-${routerId(instanceId)}.yml`);
	}

	/** Puts an instance's routes live. */
	publish(instanceId: string, routes: Route[]): void {
		if (!existsSync(this.dynamicDir)) mkdirSync(this.dynamicDir, { recursive: true, mode: 0o755 });
		if (routes.length === 0) return this.unpublish(instanceId);
		writeJson(this.file(instanceId), appRouteConfig(routes));
	}

	unpublish(instanceId: string): void {
		rmSync(this.file(instanceId), { force: true });
	}

	/** Instance ids with routes on disk (after a hoster restart). */
	published(): string[] {
		if (!existsSync(this.dynamicDir)) return [];
		return readdirSync(this.dynamicDir)
			.filter((f) => f.startsWith("app-") && f.endsWith(".yml"))
			.map((f) => f.slice(4, -4));
	}
}

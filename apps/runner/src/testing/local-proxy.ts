/**
 * A stand-in for Traefik in hosting's full-stack tests (there is no Docker
 * here): it routes the way the configuration `proxy.ts` writes says, in
 * process. Hosts only under the verified domain or as one edge label; edge
 * names through the tunnel entrypoint (tunnel mode) or on the https origin
 * with the edge's signature checked by the runner (proxy mode); `team` hosts
 * through the runner's forward-auth; `/.well-known/yard-runner` and the
 * catch-all to the runner's own pages. App containers' URLs
 * (`http://yard-app-…:<port>`) are mapped to local servers by `resolve`.
 */
import type { Server } from "bun";
import { readFileSync } from "node:fs";
import { allowedHost, type HostingProxy, type ProxySettings, type Route } from "../hosting/proxy.ts";

export interface LocalProxyOptions {
	/** Where an app container's URL really is (a server the test started). */
	resolve: (url: string) => string;
	/** Proxy mode: the https origin's port and certificate files. */
	origin?: { port: number; cert: string; key: string };
}

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer"]);

export class LocalProxy implements HostingProxy {
	private settings: ProxySettings | null = null;
	private readonly routes = new Map<string, Route[]>();
	private tunnel: Server<unknown> | null = null;
	private web: Server<unknown> | null = null;
	/** Requests that reached an app, with the entrypoint they came in on. */
	readonly seen: { host: string; entrypoint: "tunnel" | "web"; path: string }[] = [];

	constructor(private readonly o: LocalProxyOptions) {}

	async ensureNetwork(): Promise<void> {}

	async start(s: ProxySettings): Promise<void> {
		this.settings = s;
		if (s.edge?.mode === "tunnel" && !this.tunnel) this.tunnel = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => this.route(req, "tunnel") });
		if (s.edge?.mode !== "tunnel" && this.tunnel) {
			void this.tunnel.stop(true);
			this.tunnel = null;
		}
		if (this.o.origin && !this.web) {
			this.web = Bun.serve({ hostname: "127.0.0.1", port: this.o.origin.port, tls: { cert: readFileSync(this.o.origin.cert, "utf8"), key: readFileSync(this.o.origin.key, "utf8") }, fetch: (req) => this.route(req, "web") });
		}
	}

	async stop(): Promise<void> {
		void this.tunnel?.stop(true);
		void this.web?.stop(true);
		this.tunnel = null;
		this.web = null;
	}

	async running(): Promise<boolean> {
		return true;
	}

	async join(): Promise<void> {}
	async leave(): Promise<void> {}

	publish(instanceId: string, routes: Route[]): void {
		this.routes.set(instanceId, routes);
	}

	unpublish(instanceId: string): void {
		this.routes.delete(instanceId);
	}

	published(): string[] {
		return [...this.routes.keys()];
	}

	tunnelEntrypoint(): string | null {
		return this.tunnel ? `127.0.0.1:${this.tunnel.port}` : null;
	}

	originAddress(): string | null {
		return this.o.origin ? `127.0.0.1:${this.o.origin.port}` : null;
	}

	/** A forward-auth call as Traefik makes it; null when it lets the request through, else its answer. */
	private async forwardAuth(path: string, req: Request, host: string, uri: string, headers: string[]): Promise<Response | null> {
		const s = this.settings!;
		const h = new Headers({ "x-forwarded-host": host, "x-forwarded-uri": uri, "x-forwarded-method": req.method, "x-forwarded-for": "127.0.0.1" });
		for (const name of headers) {
			const value = req.headers.get(name);
			if (value) h.set(name, value);
		}
		const res = await fetch(`${s.daemonUrl}${path}`, { headers: h, redirect: "manual" });
		return res.status >= 200 && res.status < 300 ? null : new Response(res.body, { status: res.status, headers: res.headers });
	}

	private async route(req: Request, entrypoint: "tunnel" | "web"): Promise<Response> {
		const s = this.settings!;
		const url = new URL(req.url);
		const host = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
		const uri = `${url.pathname}${url.search}`;
		const daemon = () => fetch(`${s.daemonUrl}${uri}`, { method: req.method, headers: req.headers, redirect: "manual" });
		if (url.pathname.startsWith("/.well-known/yard-runner")) return daemon();
		const route = [...this.routes.values()].flat().find((r) => r.host === host && allowedHost(r, s));
		if (!route) return daemon();
		if (route.edge && s.edge?.mode === "tunnel" && entrypoint !== "tunnel") return daemon();
		if (route.edge && s.edge?.mode === "proxy") {
			if (entrypoint !== "web") return daemon();
			const refused = await this.forwardAuth(s.edgeAuthPath, req, host, uri, ["x-yard-edge"]);
			if (refused) return refused;
		}
		if (!route.edge && entrypoint === "tunnel") return daemon();
		if (route.team) {
			const refused = await this.forwardAuth(s.authPath, req, host, uri, ["cookie", "x-yard-ticket"]);
			if (refused) return refused;
		}
		const headers = new Headers();
		req.headers.forEach((v, k) => {
			if (!HOP.has(k) && k !== "x-yard-ticket" && k !== "x-yard-edge") headers.set(k, v);
		});
		this.seen.push({ host, entrypoint, path: uri });
		const target = this.o.resolve(route.url);
		const res = await fetch(`${target}${uri}`, { method: req.method, headers, body: req.body, redirect: "manual", decompress: false, duplex: "half" } as RequestInit);
		return new Response(res.body, { status: res.status, headers: res.headers });
	}
}

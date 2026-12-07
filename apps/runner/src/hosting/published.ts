/**
 * Ports of this runner's boxes published at a host of their own (docs/previews.md, Publishing a port).
 *
 * The API sends `preview.publish` with the host, who may open it and until when. The proxy routes the host to the
 * runner's own hosting server (`daemonUrl`), like its other pages: a `team` host behind forward-auth, an edge name on
 * the tunnel entrypoint or behind the edge's signature, exactly as an app's. `Hosting.serve` hands such a request to
 * `relay` here, which reaches the port through the box's loopback bridge (`BoxPortProxy`): the same relay a private
 * preview uses, without the API in between.
 *
 * What is published is kept in `published.json` in hosting's data directory, so a runner restart serves it again; the
 * API sends the whole list on every welcome (`preview.published`) and that list wins. A port published "until the
 * process stops" is dropped once nothing with its pid listens on it any more (read every few seconds while any is
 * published), and one "until the box stops" when the box stops; each drop is told to the API (`preview.unpublished`).
 */
import type { Server, ServerWebSocket } from "bun";
import type { BoxPort } from "@yard/shared/contract";
import { HOSTED_COOKIE, HOSTED_TICKET_HEADER, type PublishedRoute, type UnpublishReason } from "@yard/shared/protocol";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { boxRequestHeaders, boxResponseHeaders } from "../box/port-proxy.ts";
import { log } from "../log.ts";
import { writeFileAtomic } from "../persist.ts";
import type { HostingProxy, Route } from "./proxy.ts";

/** Route files of published ports are `port-<id>`: apps' reconcile leaves them alone. */
export const PUBLISHED_PREFIX = "port-";
/** How often listening ports are read while a port is published until its process stops. */
const SWEEP_MS = 5_000;
const RESPONSE_TIMEOUT_MS = 60_000;
/** Cookies of Yard's own that never reach the server in the box. */
const YARD_COOKIES = new Set([HOSTED_COOKIE, "yard_session", "__yard_preview"]);

/** How hosting reaches the ports of this runner's boxes (the runner wires its box driver and `BoxPortProxy` in). */
export interface BoxPorts {
	/**
	 * The loopback address a box's port is reached at from this process, holding the box from the idle sweeper until
	 * `release`; null when the box is not running.
	 */
	open(route: Pick<PublishedRoute, "workspaceId" | "container" | "port">): Promise<{ address: string; release: () => void } | null>;
	/** What listens in a running box; null when it is stopped. */
	listening(route: Pick<PublishedRoute, "workspaceId" | "container">): Promise<BoxPort[] | null>;
}

/** Where routes point and whether edge names are served, from the proxy settings of the last configure. */
export interface RouteTarget {
	daemonUrl: string;
}

interface SocketData {
	upstream: WebSocket | null;
	pending: (string | Buffer)[];
	release: () => void;
}

const boxKey = (r: Pick<PublishedRoute, "workspaceId" | "container">) => `${r.workspaceId}/${r.container}`;

/** The routes of one published port: one router for its host, to the runner's own server. */
export function publishedRoutes(route: PublishedRoute, target: RouteTarget): Route[] {
	const host = route.host.toLowerCase();
	return [{ router: `yard-port-${route.id.toLowerCase().replace(/[^a-z0-9-]/g, "-")}${route.edge ? "-edge" : ""}`, host, port: route.port, team: route.visibility === "team", edge: route.edge, url: target.daemonUrl }];
}

const page = (status: number, title: string, text: string) =>
	new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:20px">${title}</h1><p>${text}</p></main>`, {
		status,
		headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" },
	});

function withoutYardCookies(cookie: string | null): string | null {
	if (!cookie) return null;
	const kept = cookie
		.split(";")
		.map((p) => p.trim())
		.filter((p) => p && !YARD_COOKIES.has(p.split("=")[0]!.trim()));
	return kept.length ? kept.join("; ") : null;
}

/** The visitor's request headers without Yard's cookies, its ticket and the edge's signature. */
function visitorHeaders(req: Request): [string, string][] {
	const out: [string, string][] = [];
	req.headers.forEach((value, name) => {
		const n = name.toLowerCase();
		if (n === HOSTED_TICKET_HEADER || n === "x-yard-edge") return;
		if (n === "cookie") {
			const kept = withoutYardCookies(value);
			if (kept) out.push([name, kept]);
			return;
		}
		out.push([name, value]);
	});
	return out;
}

export class PublishedPorts {
	private readonly routes = new Map<string, PublishedRoute>();
	private readonly file: string;
	private target: RouteTarget | null = null;
	private sweeper: ReturnType<typeof setInterval> | null = null;
	private sweeping = false;

	constructor(
		private readonly o: {
			dataDir: string;
			proxy: () => HostingProxy | null;
			boxes: BoxPorts | null;
			emit: (id: string, reason: UnpublishReason) => void;
			sweepMs?: number;
		},
	) {
		this.file = join(o.dataDir, "published.json");
		try {
			if (existsSync(this.file)) for (const r of JSON.parse(readFileSync(this.file, "utf8")) as PublishedRoute[]) this.routes.set(r.id, r);
		} catch (err) {
			log.warn("published_ports_unreadable", { error: String(err) });
		}
	}

	/** The published port of a host, or null. */
	byHost(host: string): PublishedRoute | null {
		const name = host.toLowerCase().replace(/:\d+$/, "");
		for (const r of this.routes.values()) if (r.host === name) return r;
		return null;
	}

	list(): PublishedRoute[] {
		return [...this.routes.values()];
	}

	/** The proxy is (re)configured: routes point at the runner's server there; every published port is routed again. */
	attach(target: RouteTarget | null): void {
		this.target = target;
		const proxy = this.o.proxy();
		if (!proxy || !target) return;
		const known = new Set(proxy.published().filter((id) => id.startsWith(PUBLISHED_PREFIX)));
		for (const r of this.routes.values()) {
			proxy.publish(`${PUBLISHED_PREFIX}${r.id}`, publishedRoutes(r, target));
			known.delete(`${PUBLISHED_PREFIX}${r.id}`);
		}
		for (const stale of known) proxy.unpublish(stale);
		this.arm();
	}

	publish(route: PublishedRoute): void {
		if (!this.o.boxes) throw new Error("this computer cannot reach its boxes' ports");
		this.routes.set(route.id, { ...route, host: route.host.toLowerCase() });
		this.save();
		const proxy = this.o.proxy();
		if (proxy && this.target) proxy.publish(`${PUBLISHED_PREFIX}${route.id}`, publishedRoutes(route, this.target));
		this.arm();
		log.info("port_published", { id: route.id, host: route.host, visibility: route.visibility, until: route.until });
	}

	unpublish(id: string): void {
		const had = this.routes.delete(id);
		this.o.proxy()?.unpublish(`${PUBLISHED_PREFIX}${id}`);
		if (had) {
			this.save();
			log.info("port_unpublished", { id });
		}
		this.arm();
	}

	/** The whole list from the API: what is not in it goes. */
	replace(routes: PublishedRoute[]): void {
		const wanted = new Set(routes.map((r) => r.id));
		for (const id of [...this.routes.keys()]) if (!wanted.has(id)) this.unpublish(id);
		for (const r of routes) this.publish(r);
	}

	/** Hosting went off: every route goes, and the API hears it. */
	clear(reason: UnpublishReason): void {
		for (const id of [...this.routes.keys()]) {
			this.unpublish(id);
			this.o.emit(id, reason);
		}
	}

	/** A box stopped: its ports published until the process or the box stops go; `manual` ones answer 502 until it is back. */
	boxStopped(workspaceId: string, container: string | null): void {
		if (!container) return;
		for (const r of [...this.routes.values()]) {
			if (r.workspaceId !== workspaceId || r.container !== container || r.until === "manual") continue;
			this.drop(r, "box_stopped");
		}
	}

	stop(): void {
		if (this.sweeper) clearInterval(this.sweeper);
		this.sweeper = null;
	}

	private drop(r: PublishedRoute, reason: UnpublishReason): void {
		this.unpublish(r.id);
		this.o.emit(r.id, reason);
	}

	private save(): void {
		try {
			writeFileAtomic(this.file, `${JSON.stringify(this.list(), null, 2)}\n`, 0o600);
		} catch (err) {
			log.warn("published_ports_not_saved", { error: String(err) });
		}
	}

	/** Reads the ports every few seconds while a port is published until its process stops. */
	private arm(): void {
		const needed = [...this.routes.values()].some((r) => r.until === "process");
		if (needed && !this.sweeper) {
			this.sweeper = setInterval(() => void this.sweep(), this.o.sweepMs ?? SWEEP_MS);
			this.sweeper.unref?.();
		} else if (!needed) this.stop();
	}

	/** Drops ports published until their process stops whose process no longer listens there. */
	async sweep(): Promise<void> {
		if (this.sweeping || !this.o.boxes) return;
		this.sweeping = true;
		try {
			const byBox = new Map<string, PublishedRoute[]>();
			for (const r of this.routes.values()) if (r.until === "process") byBox.set(boxKey(r), [...(byBox.get(boxKey(r)) ?? []), r]);
			for (const routes of byBox.values()) {
				let ports: BoxPort[] | null;
				try {
					ports = await this.o.boxes.listening(routes[0]!);
				} catch {
					continue;
				}
				for (const r of routes) {
					// A stopped box: its process is gone too.
					const still = ports?.find((p) => p.port === r.port);
					if (!still || (r.pid !== null && still.pid !== r.pid && !still.ancestors.includes(r.pid))) this.drop(r, ports ? "process_ended" : "box_stopped");
				}
			}
		} finally {
			this.sweeping = false;
		}
	}

	// ---- the relay ----

	/** A request for a published host: relayed into the box, or a WebSocket upgraded and piped there. */
	async relay(route: PublishedRoute, req: Request, server: Server<SocketData>): Promise<Response | undefined> {
		if (!this.o.boxes) return page(502, "Not reachable", "This computer cannot reach its boxes' ports.");
		const box = await this.o.boxes.open(route);
		if (!box) return page(502, "Not running", "This project's box is not running, so nothing listens in it. It comes back when the box starts again.");
		let released = false;
		const opened = {
			address: box.address,
			release: () => {
				if (released) return;
				released = true;
				box.release();
			},
		};
		const url = new URL(req.url);
		const forwardedProto = req.headers.get("x-forwarded-proto") === "http" ? "http" : "https";
		const remote = (req.headers.get("x-forwarded-for") ?? server.requestIP(req)?.address ?? "").split(",")[0]!.trim();
		const headers = boxRequestHeaders(visitorHeaders(req), route.host, remote, route.port, forwardedProto);
		const path = `${url.pathname}${url.search}`;
		if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
			const protocols = (req.headers.get("sec-websocket-protocol") ?? "")
				.split(",")
				.map((p) => p.trim())
				.filter(Boolean);
			const upstreamHeaders: Record<string, string> = {};
			headers.forEach((value, name) => {
				if (!["sec-websocket-protocol", "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions"].includes(name)) upstreamHeaders[name] = value;
			});
			const data: SocketData = { upstream: null, pending: [], release: opened.release };
			const upstream = new WebSocket(`ws://${opened.address}${path}`, { headers: upstreamHeaders, protocols } as never);
			upstream.binaryType = "arraybuffer";
			data.upstream = upstream;
			const ready = await new Promise<boolean>((resolve) => {
				upstream.addEventListener("open", () => resolve(true), { once: true });
				upstream.addEventListener("error", () => resolve(false), { once: true });
				upstream.addEventListener("close", () => resolve(false), { once: true });
			});
			if (!ready) {
				opened.release();
				return page(502, "Not reachable", `Nothing accepts a WebSocket on port ${route.port} in this project's box.`);
			}
			const ok = server.upgrade(req, { data, headers: upstream.protocol ? { "sec-websocket-protocol": upstream.protocol } : undefined });
			if (!ok) {
				upstream.close();
				opened.release();
				return new Response("upgrade failed", { status: 400 });
			}
			return undefined;
		}
		const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
		try {
			const res = await fetch(`http://${opened.address}${path}`, {
				method: req.method,
				headers,
				body: hasBody ? req.body : undefined,
				redirect: "manual",
				signal: AbortSignal.any([req.signal, AbortSignal.timeout(RESPONSE_TIMEOUT_MS)]),
				duplex: "half",
				decompress: false,
				keepalive: true,
			} as RequestInit);
			const out = new Headers();
			for (const [name, value] of boxResponseHeaders(res, route.host, forwardedProto, route.port)) {
				// The server in the box cannot set Yard's own cookies on this host.
				if (name.toLowerCase() === "set-cookie" && YARD_COOKIES.has(value.split("=")[0]!.trim())) continue;
				out.append(name, value);
			}
			out.set("x-robots-tag", "noindex");
			const body = req.method.toUpperCase() === "HEAD" ? null : res.body;
			// The box is held while the answer streams.
			if (!body) {
				opened.release();
				return new Response(null, { status: res.status, headers: out });
			}
			const piped = body.pipeThrough(new TransformStream({ flush: () => opened.release() }));
			req.signal.addEventListener("abort", () => opened.release(), { once: true });
			return new Response(piped, { status: res.status, headers: out });
		} catch (err) {
			opened.release();
			if (req.signal.aborted) return new Response(null, { status: 499 });
			log.info("published_request_failed", { id: route.id, port: route.port, error: String(err).slice(0, 200) });
			return page(502, "Not reachable", `Nothing answers on port ${route.port} in this project's box right now.`);
		}
	}

	/** The WebSocket handlers of the hosting server, for published hosts. */
	readonly websocket = {
		open: (ws: ServerWebSocket<SocketData>) => {
			const upstream = ws.data.upstream!;
			upstream.addEventListener("message", (event) => ws.send(typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer)));
			upstream.addEventListener("close", (event) => ws.close(event.code === 1005 || event.code === 1006 ? 1000 : event.code, event.reason.slice(0, 123)));
			for (const m of ws.data.pending.splice(0)) upstream.send(m);
		},
		message: (ws: ServerWebSocket<SocketData>, message: string | Buffer) => {
			const upstream = ws.data.upstream;
			if (upstream?.readyState === WebSocket.OPEN) upstream.send(message);
			else ws.data.pending.push(message);
		},
		close: (ws: ServerWebSocket<SocketData>, code: number, reason: string) => {
			const upstream = ws.data.upstream;
			if (upstream && upstream.readyState <= WebSocket.OPEN) upstream.close(code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, reason.slice(0, 123));
			ws.data.release();
		},
	};
}


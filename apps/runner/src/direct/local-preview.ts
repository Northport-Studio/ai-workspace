/**
 * Local previews (decision 029, phase 5): in Yard for desktop, a port of a project's box on this computer is served by
 * the runner's loopback listener at `http://<port>-<project id>.localhost:<listener port>`, instead of through the API's
 * preview domain and the link.
 *
 * The way in is the API's: the web app asks for a `preview` ticket (Ed25519, one minute, one use, one project and
 * port) and opens `/__yard/auth?ticket=…&next=…` on the preview's host. Here the ticket is checked (signature,
 * audience, purpose, host), used once with `direct.authorize`, and turned into a random host-only cookie that lasts at
 * most twelve hours. Every request after that needs the cookie, and the API is asked again (`direct.recheck`) at most
 * every half minute, so a person removed from the workspace loses the preview as they would through the relay.
 *
 * The ticket is in the URL here, unlike every other direct ticket: a tab or a frame opens it, and neither sends
 * headers. It is good once, for a minute, for one host, and the answer is a redirect with no Referer to send.
 * Yard's cookies never reach the server in the box, and its answers cannot set them.
 */
import type { DirectTicketPayload } from "@yard/shared/protocol";
import type { Server, ServerWebSocket } from "bun";
import { boxRequestHeaders, boxResponseHeaders } from "../box/port-proxy.ts";
import { log } from "../log.ts";

export const LOCAL_PREVIEW_COOKIE = "__yard_local_preview";
export const LOCAL_PREVIEW_AUTH_PATH = "/__yard/auth";
const SESSION_MS = 12 * 3600_000;
const RECHECK_MS = 30_000;
const RESPONSE_TIMEOUT_MS = 60_000;
const MAX_SESSIONS = 2000;
const YARD_COOKIES = new Set([LOCAL_PREVIEW_COOKIE, "yard_session", "__yard_preview"]);

/** `<port>-<project id without ctr_>.localhost:<listener port>`: the label carries what the ticket must name. */
const LABEL = /^(\d{1,5})-([0-9a-z]{26})\.localhost:(\d{1,5})$/;

export interface PreviewHost {
	port: number;
	project: string;
	host: string;
}

/** Whether a Host header is a local preview's on this listener. */
export function previewHost(hostHeader: string | null, listenerPort: number): PreviewHost | null {
	const host = (hostHeader ?? "").toLowerCase();
	const m = LABEL.exec(host);
	if (!m || Number(m[3]) !== listenerPort) return null;
	const port = Number(m[1]);
	if (port < 1 || port > 65535) return null;
	return { port, project: `ctr_${m[2]}`, host };
}

/** The address of a project's preview on this computer's listener. */
export const localPreviewUrl = (listener: string, project: string, port: number): string => {
	const u = new URL(listener);
	return `http://${port}-${project.replace(/^ctr_/, "")}.localhost:${u.port}`;
};

export interface LocalPreviewDeps {
	/** Checks a ticket's signature, audience, expiry and purpose (`readTicket`). */
	readTicket(raw: string): Promise<DirectTicketPayload | null>;
	/** `direct.authorize`: the ticket's one use. */
	authorize(ticket: DirectTicketPayload): Promise<boolean>;
	/** `direct.recheck`: whether the ticket's person may still see the project. */
	recheck(ticketId: string): Promise<boolean>;
	/** The loopback address of a port in a project's box, holding the box while it is used; null when it is not running. */
	open(route: { workspaceId: string; container: string; port: number }): Promise<{ address: string; release: () => void } | null>;
	now?: () => number;
}

interface Session {
	ticket: DirectTicketPayload;
	host: string;
	until: number;
	checkedAt: number;
}

export interface PreviewSocket {
	kind: "preview";
	upstream: WebSocket | null;
	pending: (string | Buffer)[];
	release: () => void;
}

const page = (title: string, text: string, status: number) =>
	new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:20px">${title}</h1><p>${text}</p></main>`, {
		status,
		headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" },
	});

const cookieValue = (header: string | null, name: string): string | null => {
	for (const part of (header ?? "").split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === name) return v.join("=");
	}
	return null;
};

function withoutYardCookies(cookie: string | null): string | null {
	if (!cookie) return null;
	const kept = cookie
		.split(";")
		.map((p) => p.trim())
		.filter((p) => p && !YARD_COOKIES.has(p.split("=")[0]!.trim()));
	return kept.length ? kept.join("; ") : null;
}

/** A path on the same host: anything else (another host, `//evil`) lands on `/`. */
const sameHostPath = (next: string | null): string => (next && /^\/(?![/\\])/.test(next) ? next : "/");

export class LocalPreviews {
	private readonly sessions = new Map<string, Session>();
	private readonly now: () => number;

	constructor(private readonly deps: LocalPreviewDeps) {
		this.now = deps.now ?? Date.now;
	}

	/** A request whose Host is a local preview's. Undefined when it became a WebSocket. */
	async fetch(req: Request, target: PreviewHost, server: Pick<Server<PreviewSocket>, "upgrade" | "timeout">): Promise<Response | undefined> {
		// Dev servers hold requests open (event streams, long polls): the listener's idle timeout must not cut them.
		server.timeout(req, 0);
		const url = new URL(req.url);
		if (url.pathname === LOCAL_PREVIEW_AUTH_PATH) return this.signIn(url, target);

		const token = cookieValue(req.headers.get("cookie"), LOCAL_PREVIEW_COOKIE);
		const session = token ? await this.session(token, target) : null;
		if (!session) {
			if (req.headers.get("sec-fetch-dest") === "iframe") return page("Open this preview in a tab", "This browser did not keep the preview's sign-in inside the frame. Use “Open in a new tab” in Yard.", 401);
			return page("Open the preview from Yard", "This preview is only for people Yard let in. Open it again from the project in Yard.", 401);
		}
		const box = await this.deps.open({ workspaceId: session.ticket.ws, container: session.ticket.ctr!, port: target.port });
		if (!box) return page("Not running", "This project's box is not running, so nothing listens in it.", 502);
		return this.relay(req, url, target, box, server);
	}

	/** The ticket, once, for a cookie of this host only. */
	private async signIn(url: URL, target: PreviewHost): Promise<Response> {
		const ticket = await this.deps.readTicket(url.searchParams.get("ticket") ?? "");
		if (!ticket || ticket.project !== target.project || ticket.port !== target.port || !ticket.ctr || !(await this.deps.authorize(ticket))) return page("This link has expired", "Open the preview again from Yard.", 403);
		const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
		if (this.sessions.size >= MAX_SESSIONS) this.sweep();
		const now = this.now();
		this.sessions.set(token, { ticket, host: target.host, until: now + SESSION_MS, checkedAt: now });
		log.info("direct_opened", { purpose: "preview", workspaceId: ticket.ws, port: target.port, local: true });
		// Host-only (no Domain): another preview's cookie opens nothing here. SameSite=None and Partitioned so Yard's page
		// can show it in a frame; `*.localhost` is a secure context, so Secure holds on http.
		const cookie = `${LOCAL_PREVIEW_COOKIE}=${token}; Path=/; Max-Age=${Math.floor(SESSION_MS / 1000)}; HttpOnly; Secure; SameSite=None; Partitioned`;
		return new Response(null, { status: 302, headers: { location: sameHostPath(url.searchParams.get("next")), "set-cookie": cookie, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } });
	}

	private async session(token: string, target: PreviewHost): Promise<Session | null> {
		const s = this.sessions.get(token);
		const now = this.now();
		if (!s || s.host !== target.host || s.until < now) {
			if (s && s.until < now) this.sessions.delete(token);
			return null;
		}
		if (now - s.checkedAt > RECHECK_MS) {
			if (!(await this.deps.recheck(s.ticket.tid))) {
				this.sessions.delete(token);
				return null;
			}
			s.checkedAt = now;
		}
		return s;
	}

	private sweep(): void {
		const now = this.now();
		for (const [k, s] of this.sessions) if (s.until < now) this.sessions.delete(k);
		// Still full: the oldest go.
		for (const k of this.sessions.keys()) {
			if (this.sessions.size < MAX_SESSIONS) break;
			this.sessions.delete(k);
		}
	}

	/** Every cookie, gone (the runner signs out or stops). */
	clear(): void {
		this.sessions.clear();
	}

	private async relay(req: Request, url: URL, target: PreviewHost, box: { address: string; release: () => void }, server: Pick<Server<PreviewSocket>, "upgrade">): Promise<Response | undefined> {
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			box.release();
		};
		const pairs: [string, string][] = [];
		req.headers.forEach((value, name) => {
			if (name.toLowerCase() !== "cookie") return void pairs.push([name, value]);
			const kept = withoutYardCookies(value);
			if (kept) pairs.push([name, kept]);
		});
		const headers = boxRequestHeaders(pairs, target.host, "127.0.0.1", target.port, "http");
		const path = `${url.pathname}${url.search}`;
		if (req.headers.get("upgrade")?.toLowerCase() === "websocket") return this.socket(req, headers, path, target, box.address, release, server);
		const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
		try {
			const res = await fetch(`http://${box.address}${path}`, {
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
			for (const [name, value] of boxResponseHeaders(res, target.host, "http", target.port)) {
				if (name.toLowerCase() === "set-cookie" && YARD_COOKIES.has(value.split("=")[0]!.trim())) continue;
				out.append(name, value);
			}
			out.set("x-robots-tag", "noindex");
			const body = req.method.toUpperCase() === "HEAD" ? null : res.body;
			if (!body) {
				release();
				return new Response(null, { status: res.status, headers: out });
			}
			req.signal.addEventListener("abort", release, { once: true });
			return new Response(body.pipeThrough(new TransformStream({ flush: release })), { status: res.status, headers: out });
		} catch {
			release();
			if (req.signal.aborted) return new Response(null, { status: 499 });
			return page("Not reachable", `Nothing answers on port ${target.port} in this project's box right now.`, 502);
		}
	}

	private async socket(req: Request, headers: Headers, path: string, target: PreviewHost, address: string, release: () => void, server: Pick<Server<PreviewSocket>, "upgrade">): Promise<Response | undefined> {
		const protocols = (req.headers.get("sec-websocket-protocol") ?? "")
			.split(",")
			.map((p) => p.trim())
			.filter(Boolean);
		const upstreamHeaders: Record<string, string> = {};
		headers.forEach((value, name) => {
			if (!["sec-websocket-protocol", "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions"].includes(name)) upstreamHeaders[name] = value;
		});
		const upstream = new WebSocket(`ws://${address}${path}`, { headers: upstreamHeaders, protocols } as never);
		upstream.binaryType = "arraybuffer";
		const ready = await new Promise<boolean>((resolve) => {
			upstream.addEventListener("open", () => resolve(true), { once: true });
			upstream.addEventListener("error", () => resolve(false), { once: true });
			upstream.addEventListener("close", () => resolve(false), { once: true });
		});
		if (!ready) {
			release();
			return page("Not reachable", `Nothing accepts a WebSocket on port ${target.port} in this project's box.`, 502);
		}
		const data: PreviewSocket = { kind: "preview", upstream, pending: [], release };
		if (!server.upgrade(req, { data, headers: upstream.protocol ? { "sec-websocket-protocol": upstream.protocol } : undefined })) {
			upstream.close();
			release();
			return new Response("upgrade failed", { status: 400 });
		}
		return undefined;
	}


	/** WebSocket handlers for upgraded preview sockets. */
	readonly websocket = {
		open: (ws: ServerWebSocket<PreviewSocket>) => {
			const upstream = ws.data.upstream!;
			upstream.addEventListener("message", (event) => ws.send(typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer)));
			upstream.addEventListener("close", (event) => ws.close(event.code === 1005 || event.code === 1006 ? 1000 : event.code, event.reason.slice(0, 123)));
			for (const m of ws.data.pending.splice(0)) upstream.send(m);
		},
		message: (ws: ServerWebSocket<PreviewSocket>, message: string | Buffer) => {
			const upstream = ws.data.upstream;
			if (upstream?.readyState === WebSocket.OPEN) upstream.send(message);
			else ws.data.pending.push(message);
		},
		close: (ws: ServerWebSocket<PreviewSocket>, code: number, reason: string) => {
			const upstream = ws.data.upstream;
			if (upstream && upstream.readyState <= WebSocket.OPEN) upstream.close(code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, reason.slice(0, 123));
			ws.data.release();
		},
	};
}

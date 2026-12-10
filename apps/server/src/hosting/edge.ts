/**
 * The public edge (docs/hosting.md, Free subdomains), on the official runner
 * with `hostingEdge` set. It forwards only: it runs no app, holds no source
 * or database, and keeps no response bodies. Its work is the label lookup,
 * rate limits, and forwarding each `<label>.<edge domain>` request to the
 * customer runner that serves it:
 *
 * - through that runner's tunnel (`/__yard/tunnel` on `edge.<edge domain>`,
 *   opened with a ticket the API signed: the edge checks the signature with
 *   the API's keys from `welcome`, then asks the API once with
 *   `tunnel.authorize`); or
 * - in proxy mode, over https to its origin, trusting only the certificate
 *   the runner reported (pinned), each request signed with `x-yard-edge`
 *   so the origin refuses anything that did not come through here.
 *
 * Labels arrive from the API (`edge.labels`): a stopped or suspended app's
 * label is removed and answers the same neutral "not found" as one that never
 * existed. Over a limit the answer is 429 with `Retry-After`. Byte and
 * request counts go to the API every minute (`edge.usage`).
 */
import {
	EDGE_SIGNATURE_HEADER,
	type EdgeLabel,
	type EdgeLimits,
	EdgeTicketPayload,
	edgeSignature,
	HOP_HEADERS,
	HOSTED_TICKET_HEADER,
	TUNNEL_PATH,
	TUNNEL_PROTOCOL,
	TUNNEL_WS_MESSAGE_BYTES,
	type TunnelFrame,
} from "@yard/shared/protocol";
import type { Server, ServerWebSocket } from "bun";
import { connect as tlsConnect } from "node:tls";
import { log } from "../log.ts";
import type { ApiChannel } from "../rpc.ts";
import { BodyTooLarge, headerPairs, InBody, OutBody, parseFrame } from "@yard/shared/tunnel-mux";

/** Yard's own session cookie: it never reaches a customer's app, nor is set from one. */
const YARD_COOKIES = new Set(["yard_session"]);
const RESPONSE_TIMEOUT_MS = 60_000;

export interface EdgeOptions {
	domain: string;
	limits: EdgeLimits;
	api: () => ApiChannel;
	/** The API's ticket keys (`welcome.directKeys`). */
	keys: () => { kid: string; publicKey: string }[];
	/** Where to listen: the proxy network's gateway behind Traefik, or `listen` itself without Docker. */
	hostname: string;
	port: number;
	tls?: { cert: string; key: string } | null;
	/** Traefik is in front: the client's address is the last `X-Forwarded-For` hop it added. */
	behindProxy: boolean;
	now?: () => number;
	usageEveryMs?: number;
}

/** A token bucket per key: `rate` per minute, bursting to `rate`. */
class Buckets {
	private readonly buckets = new Map<string, { tokens: number; at: number }>();
	constructor(
		private rate: number,
		private readonly now: () => number,
	) {}

	setRate(rate: number): void {
		this.rate = rate;
	}

	/** Takes one token; null when there was one, else how many seconds until there is. */
	take(key: string): number | null {
		const now = this.now();
		const b = this.buckets.get(key) ?? { tokens: this.rate, at: now };
		b.tokens = Math.min(this.rate, b.tokens + ((now - b.at) / 60_000) * this.rate);
		b.at = now;
		if (this.buckets.size > 100_000) this.buckets.clear();
		if (b.tokens >= 1) {
			b.tokens -= 1;
			this.buckets.set(key, b);
			return null;
		}
		this.buckets.set(key, b);
		return Math.max(1, Math.ceil(((1 - b.tokens) / this.rate) * 60));
	}
}

type SocketData =
	| { kind: "tunnel"; tunnel: EdgeTunnel | null; allowed: { runnerId: string; labels: string[] } }
	| { kind: "visitor"; label: string; tunnel: EdgeTunnel | null; stream: number; origin: WebSocket | null; pending: (string | Buffer)[] };

/** One customer runner's tunnel, from the edge's side. */
class EdgeTunnel {
	private next = 1;
	readonly streams = new Map<number, { response: (frame: Extract<TunnelFrame, { type: "response" | "ws.open" }>) => void; body: InBody | null; out: OutBody | null; visitor: ServerWebSocket<SocketData> | null; fail: (reason: string) => void }>();
	labels: Set<string>;

	constructor(
		readonly runnerId: string,
		labels: string[],
		private readonly ws: ServerWebSocket<SocketData>,
		private readonly maxStreams: number,
		readonly count: (label: string, bytes: number) => void,
	) {
		this.labels = new Set(labels);
	}

	send = (frame: TunnelFrame) => {
		this.ws.send(JSON.stringify(frame));
	};

	close(reason: string): void {
		this.ws.close(1000, reason);
	}

	full(): boolean {
		return this.streams.size >= this.maxStreams;
	}

	private id(): number {
		const id = this.next;
		this.next = this.next >= 2 ** 31 - 2 ? 1 : this.next + 2;
		return id;
	}

	/** A visitor's HTTP request, through the tunnel, streamed both ways. */
	async request(req: Request, label: string, host: string, path: string, headers: [string, string][], remoteAddr: string, maxBody: number): Promise<Response> {
		const stream = this.id();
		const out = new OutBody(this.send, stream);
		const answer = new Promise<Extract<TunnelFrame, { type: "response" | "ws.open" }>>((resolve, reject) => {
			this.streams.set(stream, { response: resolve, body: null, out, visitor: null, fail: (reason) => reject(new Error(reason)) });
		});
		this.send({ type: "open", stream, host, method: req.method, path, headers, remoteAddr });
		const sending = out.pump(req.body, maxBody).catch((err) => {
			this.send({ type: "reset", stream, reason: err instanceof BodyTooLarge ? "request body too large" : "request body failed" });
			this.streams.get(stream)?.fail(err instanceof BodyTooLarge ? "too_large" : "reset");
		});
		let timer: ReturnType<typeof setTimeout> | null = null;
		try {
			const frame = await Promise.race([answer, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), RESPONSE_TIMEOUT_MS)))]);
			if (frame.type !== "response") throw new Error("unexpected answer");
			const body = new InBody(this.send, stream);
			const entry = this.streams.get(stream);
			if (entry) entry.body = body;
			this.count(label, out.sent);
			const counted = body.readable.pipeThrough(
				new TransformStream<Uint8Array, Uint8Array>({
					transform: (chunk, controller) => {
						this.count(label, chunk.byteLength);
						controller.enqueue(chunk);
					},
				}),
			);
			void sending;
			return new Response(req.method === "HEAD" || [204, 304].includes(frame.status) ? null : counted, { status: frame.status, headers: frame.headers });
		} catch (err) {
			this.streams.delete(stream);
			out.abort();
			const message = err instanceof Error ? err.message : String(err);
			if (message === "too_large") return plain(413, "The request body is too large.");
			if (message === "timeout") this.send({ type: "reset", stream, reason: "timeout" });
			return plain(502, "The app did not answer.");
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	/** A visitor's WebSocket: open it on the runner first; the answer decides the upgrade. */
	async openSocket(label: string, host: string, path: string, headers: [string, string][], remoteAddr: string): Promise<{ stream: number; frame: Extract<TunnelFrame, { type: "response" | "ws.open" }> } | null> {
		const stream = this.id();
		const answer = new Promise<Extract<TunnelFrame, { type: "response" | "ws.open" }>>((resolve, reject) => {
			this.streams.set(stream, { response: resolve, body: null, out: null, visitor: null, fail: (reason) => reject(new Error(reason)) });
		});
		this.send({ type: "open", stream, host, method: "GET", path, headers, remoteAddr, websocket: true });
		try {
			const frame = await Promise.race([answer, Bun.sleep(RESPONSE_TIMEOUT_MS).then(() => Promise.reject(new Error("timeout")))]);
			if (frame.type !== "ws.open") this.streams.delete(stream);
			this.count(label, 0);
			return { stream, frame };
		} catch {
			this.streams.delete(stream);
			return null;
		}
	}

	attachVisitor(stream: number, visitor: ServerWebSocket<SocketData>): boolean {
		const entry = this.streams.get(stream);
		if (!entry) return false;
		entry.visitor = visitor;
		return true;
	}

	onFrame(frame: TunnelFrame): void {
		if (frame.type === "ping") return this.send({ type: "pong", t: frame.t });
		if (!("stream" in frame)) return;
		const entry = this.streams.get(frame.stream);
		if (!entry) return;
		switch (frame.type) {
			case "response":
			case "ws.open":
				entry.response(frame);
				return;
			case "data":
				entry.body?.push(frame.data);
				return;
			case "end":
				entry.body?.end();
				if (entry.body) this.streams.delete(frame.stream);
				return;
			case "window":
				entry.out?.grant(frame.bytes);
				return;
			case "reset":
				entry.body?.error(frame.reason ?? "reset");
				entry.out?.abort();
				entry.fail(frame.reason ?? "reset");
				entry.visitor?.close(1011, "the app went away");
				this.streams.delete(frame.stream);
				return;
			case "ws.frame": {
				if (!entry.visitor) return;
				const data = Buffer.from(frame.data, "base64");
				this.count(entry.visitor.data.kind === "visitor" ? entry.visitor.data.label : "", data.byteLength);
				entry.visitor.send(frame.binary ? data : data.toString("utf8"));
				return;
			}
			case "ws.close":
				entry.visitor?.close(frame.code && (frame.code === 1000 || frame.code >= 3000) ? frame.code : 1000, frame.reason);
				this.streams.delete(frame.stream);
				return;
			default:
				return;
		}
	}

	dropAll(): void {
		for (const entry of this.streams.values()) {
			entry.body?.error("tunnel closed");
			entry.out?.abort();
			entry.fail("tunnel closed");
			entry.visitor?.close(1001, "the app's runner went away");
		}
		this.streams.clear();
	}
}

const page = (title: string, body: string) =>
	`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="font:15px/1.5 system-ui;background:#0b0b0c;color:#e8e8ea;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;padding:24px"><h1 style="font-size:22px">${title}</h1><p>${body}</p></main>`;

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
	return new Response(page(status === 404 ? "Not found" : status === 429 ? "Slow down" : "Unavailable", text), { status, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store", ...extra } });
}

/** Cookies without Yard's own. */
function withoutYardCookies(cookie: string | null): string | null {
	if (!cookie) return null;
	const kept = cookie
		.split(";")
		.map((p) => p.trim())
		.filter((p) => p && !YARD_COOKIES.has(p.split("=")[0]!.trim()));
	return kept.length ? kept.join("; ") : null;
}

/** The sha256 fingerprint of the certificate an origin shows right now. */
function originFingerprint(origin: URL, servername: string): Promise<string | null> {
	return new Promise((resolve) => {
		const socket = tlsConnect({ host: origin.hostname.replace(/^\[|\]$/g, ""), port: Number(origin.port || 443), servername, rejectUnauthorized: false }, () => {
			const fp = socket.getPeerCertificate()?.fingerprint256 ?? null;
			socket.end();
			resolve(fp);
		});
		socket.setTimeout(5000, () => {
			socket.destroy();
			resolve(null);
		});
		socket.on("error", () => resolve(null));
	});
}

export class EdgeServer {
	private readonly labels = new Map<string, EdgeLabel>();
	private readonly tunnels = new Map<string, EdgeTunnel>();
	private readonly ipLimit: Buckets;
	private readonly labelLimit: Buckets;
	private readonly tunnelLimit: Buckets;
	private usage = new Map<string, { bytes: number; requests: number }>();
	private readonly flusher: ReturnType<typeof setInterval>;
	private readonly server: Server<SocketData>;
	private limits: EdgeLimits;
	private readonly now: () => number;

	constructor(private readonly o: EdgeOptions) {
		this.now = o.now ?? Date.now;
		this.limits = o.limits;
		this.ipLimit = new Buckets(o.limits.ipPerMinute, this.now);
		this.labelLimit = new Buckets(o.limits.labelPerMinute, this.now);
		this.tunnelLimit = new Buckets(o.limits.tunnelsPerMinute, this.now);
		this.flusher = setInterval(() => this.flushUsage(), o.usageEveryMs ?? 60_000);
		this.flusher.unref?.();
		this.server = Bun.serve<SocketData>({
			hostname: o.hostname,
			port: o.port,
			...(o.tls ? { tls: { cert: o.tls.cert, key: o.tls.key } } : {}),
			fetch: (req, srv) => this.fetch(req, srv),
			websocket: {
				maxPayloadLength: Math.max(16 * 1024 * 1024, TUNNEL_WS_MESSAGE_BYTES * 2),
				idleTimeout: 120,
				open: (ws) => this.onOpen(ws),
				message: (ws, message) => this.onMessage(ws, message),
				close: (ws) => this.onClose(ws),
			},
		});
	}

	get port(): number {
		return this.server.port ?? this.o.port;
	}

	get tunnelCount(): number {
		return this.tunnels.size;
	}

	/** New limits from `hosting.configure`. */
	setLimits(limits: EdgeLimits): void {
		this.limits = limits;
		this.ipLimit.setRate(limits.ipPerMinute);
		this.labelLimit.setRate(limits.labelPerMinute);
		this.tunnelLimit.setRate(limits.tunnelsPerMinute);
	}

	/** `edge.labels` from the API. A label that goes away stops answering at once, its tunnel's streams included. */
	setLabels(full: boolean, set: EdgeLabel[], remove: string[]): void {
		if (full) this.labels.clear();
		for (const l of remove) this.labels.delete(l);
		for (const l of set) this.labels.set(l.label, l);
	}

	stop(): void {
		clearInterval(this.flusher);
		this.flushUsage();
		for (const t of this.tunnels.values()) {
			t.dropAll();
			t.close("edge stopping");
		}
		this.tunnels.clear();
		void this.server.stop(true);
	}

	private count(label: string, bytes: number, request = false): void {
		if (!label) return;
		const u = this.usage.get(label) ?? { bytes: 0, requests: 0 };
		u.bytes += bytes;
		if (request) u.requests += 1;
		this.usage.set(label, u);
	}

	private flushUsage(): void {
		if (this.usage.size === 0) return;
		const labels = [...this.usage.entries()].map(([label, u]) => ({ label, bytes: Math.round(u.bytes), requests: u.requests }));
		this.usage = new Map();
		try {
			this.o.api().emit("edge.usage", { labels });
		} catch (err) {
			log.warn("edge_usage_failed", { error: String(err) });
		}
	}

	private clientIp(req: Request, srv: Server<SocketData>): string {
		if (this.o.behindProxy) {
			const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
			if (hops.length) return hops[hops.length - 1]!;
		}
		return srv.requestIP(req)?.address ?? "unknown";
	}

	private async fetch(req: Request, srv: Server<SocketData>): Promise<Response | undefined> {
		const url = new URL(req.url);
		const host = (req.headers.get("host") ?? url.host).split(":")[0]!.toLowerCase();
		const domain = this.o.domain.toLowerCase();
		// Tunnels open on `edge.<domain>`, or on the edge's own address when nothing in front names it (development, tests).
		if (url.pathname === TUNNEL_PATH && (host === `edge.${domain}` || !host.endsWith(`.${domain}`))) return this.openTunnel(req, srv);
		if (!host.endsWith(`.${domain}`)) return plain(404, "Nothing is published here.");
		const label = host.slice(0, -domain.length - 1);
		const ip = this.clientIp(req, srv);
		const ipWait = this.ipLimit.take(ip);
		if (ipWait !== null) return plain(429, "Too many requests from your address. Try again shortly.", { "retry-after": String(ipWait) });
		const entry = label.includes(".") ? undefined : this.labels.get(label);
		if (!entry) return plain(404, "Nothing is published here.");
		const labelWait = this.labelLimit.take(label);
		if (labelWait !== null) return plain(429, "This app gets too many requests right now. Try again shortly.", { "retry-after": String(labelWait) });
		if (entry.blocked) return plain(429, "This app's organization used its traffic for this month.", { "retry-after": String(Math.max(1, Math.ceil((entry.blocked.until - this.now()) / 1000))) });
		this.count(label, 0, true);
		const length = Number(req.headers.get("content-length") ?? 0);
		if (length > this.limits.maxBodyBytes) return plain(413, "The request body is too large.");
		const headers = this.forwardHeaders(req);
		const path = `${url.pathname}${url.search}`;
		const websocket = req.headers.get("upgrade")?.toLowerCase() === "websocket";
		let res: Response | undefined;
		if (entry.mode === "tunnel") {
			const tunnel = this.tunnels.get(entry.runnerId);
			// The API says which runner serves each label; a tunnel is that runner's only if its ticket named it.
			if (!tunnel) return plain(502, "This app's runner is not connected right now.");
			if (tunnel.full()) return plain(429, "This app is busy. Try again shortly.", { "retry-after": "1" });
			if (websocket) return this.visitorSocket(req, srv, label, tunnel, host, path, headers, ip);
			res = await tunnel.request(req, label, host, path, headers, ip, this.limits.maxBodyBytes);
		} else {
			if (websocket) return this.originSocket(req, srv, entry, host, path, headers, ip);
			res = await this.viaOrigin(req, entry, host, path, headers, ip);
		}
		return this.cleanResponse(res);
	}

	/** The visitor's headers for the app: without hop-by-hop ones, Yard's session cookie or a ticket header. */
	private forwardHeaders(req: Request): [string, string][] {
		const drop = new Set([...HOP_HEADERS, "host", HOSTED_TICKET_HEADER, EDGE_SIGNATURE_HEADER, "cookie", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip"]);
		const pairs = headerPairs(req.headers, drop);
		const cookie = withoutYardCookies(req.headers.get("cookie"));
		if (cookie) pairs.push(["cookie", cookie]);
		if (req.headers.get("sec-websocket-protocol")) pairs.push(["sec-websocket-protocol", req.headers.get("sec-websocket-protocol")!]);
		return pairs;
	}

	/** What goes back to the visitor: no ticket header, no Yard session cookie, never indexed. */
	private cleanResponse(res: Response): Response {
		const headers = new Headers();
		res.headers.forEach((value, name) => {
			const n = name.toLowerCase();
			if (n === HOSTED_TICKET_HEADER || HOP_HEADERS.has(n)) return;
			if (n === "set-cookie" && YARD_COOKIES.has(value.split("=")[0]!.trim())) return;
			headers.append(name, value);
		});
		headers.set("x-robots-tag", "noindex");
		return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
	}

	// ---- proxy mode ----

	private async viaOrigin(req: Request, entry: EdgeLabel, host: string, path: string, headers: [string, string][], ip: string): Promise<Response> {
		if (!entry.origin || !entry.certificate || !entry.key) return plain(502, "This app's runner is not reachable right now.");
		const h = new Headers(headers);
		h.set("host", host);
		h.set("x-forwarded-for", ip);
		h.set("x-forwarded-proto", "https");
		h.set(EDGE_SIGNATURE_HEADER, await edgeSignature(entry.key, Math.floor(this.now() / 1000), host, req.method, path));
		let sent = 0;
		const limit = this.limits.maxBodyBytes;
		const body = req.body?.pipeThrough(
			new TransformStream<Uint8Array, Uint8Array>({
				transform: (chunk, controller) => {
					sent += chunk.byteLength;
					if (sent > limit) return controller.error(new BodyTooLarge());
					this.count(entry.label, chunk.byteLength);
					controller.enqueue(chunk);
				},
			}),
		);
		try {
			const res = await fetch(`${entry.origin}${path}`, {
				method: req.method,
				headers: h,
				body,
				redirect: "manual",
				decompress: false,
				// Only the certificate the runner reported: the origin's own, self-signed. Its name is not checked, its identity is.
				tls: { ca: entry.certificate, rejectUnauthorized: true, checkServerIdentity: () => undefined },
				// Bun streams a request body with this set.
				duplex: "half",
			} as RequestInit);
			const counted = res.body?.pipeThrough(
				new TransformStream<Uint8Array, Uint8Array>({
					transform: (chunk, controller) => {
						this.count(entry.label, chunk.byteLength);
						controller.enqueue(chunk);
					},
				}),
			);
			return new Response(req.method === "HEAD" || [204, 304].includes(res.status) ? null : (counted ?? null), { status: res.status, headers: res.headers });
		} catch (err) {
			if (sent > limit) return plain(413, "The request body is too large.");
			log.warn("edge_origin_failed", { label: entry.label, error: err instanceof Error ? err.message : String(err) });
			return plain(502, "This app's runner is not reachable right now.");
		}
	}

	private async originSocket(req: Request, srv: Server<SocketData>, entry: EdgeLabel, host: string, path: string, headers: [string, string][], ip: string): Promise<Response | undefined> {
		if (!entry.origin || !entry.fingerprint || !entry.key) return plain(502, "This app's runner is not reachable right now.");
		const origin = new URL(entry.origin);
		// The WebSocket client cannot pin a certificate: the origin's is checked just before, by fingerprint.
		if ((await originFingerprint(origin, host)) !== entry.fingerprint) return plain(502, "This app's runner is not reachable right now.");
		const h: Record<string, string> = {};
		for (const [n, v] of headers) if (n.toLowerCase() !== "sec-websocket-protocol") h[n] = v;
		h.host = host;
		h["x-forwarded-for"] = ip;
		h["x-forwarded-proto"] = "https";
		h[EDGE_SIGNATURE_HEADER] = await edgeSignature(entry.key, Math.floor(this.now() / 1000), host, "GET", path);
		const protocols = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
		const upstream = new WebSocket(`wss://${origin.host}${path}`, { headers: h, protocols, tls: { rejectUnauthorized: false } } as never);
		upstream.binaryType = "arraybuffer";
		const opened = await new Promise<boolean>((resolve) => {
			upstream.addEventListener("open", () => resolve(true), { once: true });
			upstream.addEventListener("error", () => resolve(false), { once: true });
			upstream.addEventListener("close", () => resolve(false), { once: true });
		});
		if (!opened) return plain(502, "The app refused the connection.");
		const data: SocketData = { kind: "visitor", label: entry.label, tunnel: null, stream: 0, origin: upstream, pending: [] };
		if (!srv.upgrade(req, { data, headers: upstream.protocol ? { "Sec-WebSocket-Protocol": upstream.protocol, "X-Robots-Tag": "noindex" } : { "X-Robots-Tag": "noindex" } })) {
			upstream.close();
			return plain(400, "Expected a WebSocket.");
		}
		return undefined;
	}

	// ---- tunnel mode ----

	private async visitorSocket(req: Request, srv: Server<SocketData>, label: string, tunnel: EdgeTunnel, host: string, path: string, headers: [string, string][], ip: string): Promise<Response | undefined> {
		const opened = await tunnel.openSocket(label, host, path, headers, ip);
		if (!opened) return plain(502, "The app did not answer.");
		if (opened.frame.type === "response") return this.cleanResponse(new Response(null, { status: opened.frame.status, headers: opened.frame.headers }));
		const data: SocketData = { kind: "visitor", label, tunnel, stream: opened.stream, origin: null, pending: [] };
		const protocol = opened.frame.protocol;
		if (!srv.upgrade(req, { data, headers: protocol ? { "Sec-WebSocket-Protocol": protocol, "X-Robots-Tag": "noindex" } : { "X-Robots-Tag": "noindex" } })) {
			tunnel.send({ type: "ws.close", stream: opened.stream, code: 1000 });
			return plain(400, "Expected a WebSocket.");
		}
		return undefined;
	}

	/** A customer runner opens its tunnel: the ticket's signature here, then once with the API. */
	private async openTunnel(req: Request, srv: Server<SocketData>): Promise<Response | undefined> {
		const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim());
		const raw = offered.find((p) => p.startsWith(TUNNEL_PROTOCOL))?.slice(TUNNEL_PROTOCOL.length) ?? "";
		const payload = await this.readTicket(raw);
		if (!payload) return new Response("tunnel ticket refused", { status: 403 });
		const wait = this.tunnelLimit.take(payload.sub);
		if (wait !== null) return new Response("too many new tunnels", { status: 429, headers: { "retry-after": String(wait) } });
		let allowed: { runnerId: string; labels: string[] };
		try {
			allowed = await this.o.api().call("tunnel.authorize", { ticket: raw });
		} catch (err) {
			log.warn("edge_tunnel_refused", { runnerId: payload.sub, error: err instanceof Error ? err.message : String(err) });
			return new Response("tunnel refused", { status: 403 });
		}
		if (allowed.runnerId !== payload.sub) return new Response("tunnel refused", { status: 403 });
		const data: SocketData = { kind: "tunnel", tunnel: null, allowed };
		if (!srv.upgrade(req, { data, headers: { "Sec-WebSocket-Protocol": `${TUNNEL_PROTOCOL}${raw}` } })) return new Response("expected a WebSocket", { status: 400 });
		return undefined;
	}

	/** Checks a tunnel ticket's signature, audience and expiry with the API's keys. Null when it does not hold. */
	private async readTicket(raw: string): Promise<EdgeTicketPayload | null> {
		const [body, signature] = raw.split(".");
		if (!body || !signature) return null;
		let payload: EdgeTicketPayload;
		try {
			const parsed = EdgeTicketPayload.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
			if (!parsed.success) return null;
			payload = parsed.data;
		} catch {
			return null;
		}
		const key = this.o.keys().find((k) => k.kid === payload.kid);
		if (!key) return null;
		try {
			const verifyKey = await crypto.subtle.importKey("raw", Buffer.from(key.publicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			if (!(await crypto.subtle.verify({ name: "Ed25519" }, verifyKey, Buffer.from(signature, "base64url"), new TextEncoder().encode(body)))) return null;
		} catch {
			return null;
		}
		return payload.exp * 1000 < this.now() ? null : payload;
	}

	private onOpen(ws: ServerWebSocket<SocketData>): void {
		const data = ws.data;
		if (data.kind === "tunnel") {
			const allowed = data.allowed;
			const tunnel = new EdgeTunnel(allowed.runnerId, allowed.labels, ws, this.limits.streamsPerTunnel, (label, bytes) => this.count(label, bytes));
			data.tunnel = tunnel;
			// A runner keeps one tunnel: a newer one replaces the older.
			const previous = this.tunnels.get(allowed.runnerId);
			this.tunnels.set(allowed.runnerId, tunnel);
			if (previous) {
				previous.dropAll();
				previous.close("replaced by a newer tunnel");
			}
			log.info("edge_tunnel_open", { runnerId: allowed.runnerId, labels: allowed.labels.length });
			return;
		}
		if (data.tunnel) {
			if (!data.tunnel.attachVisitor(data.stream, ws)) ws.close(1011, "the app went away");
		} else if (data.origin) {
			const upstream = data.origin;
			upstream.addEventListener("message", (event) => {
				const bytes = typeof event.data === "string" ? Buffer.byteLength(event.data) : (event.data as ArrayBuffer).byteLength;
				this.count(data.label, bytes);
				ws.send(typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer));
			});
			upstream.addEventListener("close", (event) => ws.close(event.code === 1000 || event.code >= 3000 ? event.code : 1000, event.reason));
		}
	}

	private onMessage(ws: ServerWebSocket<SocketData>, message: string | Buffer): void {
		const data = ws.data;
		if (data.kind === "tunnel") {
			const frame = parseFrame(message);
			if (frame) data.tunnel?.onFrame(frame);
			return;
		}
		const bytes = typeof message === "string" ? Buffer.from(message, "utf8") : message;
		this.count(data.label, bytes.byteLength);
		if (data.origin) return data.origin.send(message);
		if (!data.tunnel) return;
		if (bytes.byteLength > TUNNEL_WS_MESSAGE_BYTES) return ws.close(1009, "message too big");
		data.tunnel.send({ type: "ws.frame", stream: data.stream, binary: typeof message !== "string", data: bytes.toString("base64") });
	}

	private onClose(ws: ServerWebSocket<SocketData>): void {
		const data = ws.data;
		if (data.kind === "tunnel") {
			const tunnel = data.tunnel;
			if (!tunnel) return;
			tunnel.dropAll();
			if (this.tunnels.get(tunnel.runnerId) === tunnel) this.tunnels.delete(tunnel.runnerId);
			log.info("edge_tunnel_closed", { runnerId: tunnel.runnerId });
			return;
		}
		if (data.origin) data.origin.close();
		else data.tunnel?.send({ type: "ws.close", stream: data.stream, code: 1000 });
	}
}

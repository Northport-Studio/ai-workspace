/**
 * The customer runner's end of the edge tunnel (docs/hosting.md, Tunnels):
 * when free subdomains are on in tunnel mode, this runner dials the edge
 * (`hosting.edgeTicket` gives where and a one-minute ticket; the ticket goes
 * in the WebSocket subprotocol, never in the URL) and serves what comes
 * through: each stream is sent to the local proxy's tunnel entrypoint over
 * plain http, with the original `Host` and `X-Forwarded-Proto: https`, and
 * the answer goes back. No inbound port and no domain are needed. It
 * reconnects with backoff.
 */
import { HOP_HEADERS, TUNNEL_PROTOCOL, TUNNEL_WS_MESSAGE_BYTES, type TunnelFrame } from "@yard/shared/protocol";
import { log } from "../log.ts";
import { headerPairs, InBody, OutBody, parseFrame } from "@yard/shared/tunnel-mux";

export interface TunnelClientOptions {
	/** Asks the API for the edge's address and a ticket (`hosting.edgeTicket`). */
	ticket: () => Promise<{ edgeUrl: string; ticket: string }>;
	/** The local proxy's tunnel entrypoint, `127.0.0.1:<port>`. */
	entrypoint: () => string | null;
	onState: (state: "connecting" | "connected" | "error") => void;
	backoffMinMs?: number;
}

interface Exchange {
	request: InBody | null;
	response: OutBody | null;
	socket: WebSocket | null;
	abort: AbortController;
}

const PING_MS = 15_000;

export class TunnelClient {
	private ws: WebSocket | null = null;
	private stopped = false;
	private backoff: number;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private pinger: ReturnType<typeof setInterval> | null = null;
	private readonly exchanges = new Map<number, Exchange>();
	/** For the doctor: the last reason the tunnel could not open. */
	lastError: string | null = null;

	constructor(private readonly o: TunnelClientOptions) {
		this.backoff = o.backoffMinMs ?? 1000;
	}

	get connected(): boolean {
		return this.ws?.readyState === WebSocket.OPEN;
	}

	start(): void {
		this.stopped = false;
		if (!this.ws && !this.timer) void this.dial();
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.ws?.close(1000, "tunnel off");
		this.ws = null;
		this.dropAll();
	}

	/** Dials again now, with a fresh ticket (the labels it may serve changed). */
	restart(): void {
		if (this.stopped) return;
		this.ws?.close(1000, "new ticket");
	}

	private retry(): void {
		if (this.stopped || this.timer) return;
		this.timer = setTimeout(() => {
			this.timer = null;
			void this.dial();
		}, this.backoff);
		this.backoff = Math.min(30_000, this.backoff * 2);
	}

	private send = (frame: TunnelFrame) => {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(frame));
	};

	private async dial(): Promise<void> {
		if (this.stopped) return;
		this.o.onState("connecting");
		let where: { edgeUrl: string; ticket: string };
		try {
			where = await this.o.ticket();
		} catch (err) {
			this.lastError = err instanceof Error ? err.message : String(err);
			this.o.onState("error");
			return this.retry();
		}
		if (this.stopped) return;
		const socket = new WebSocket(where.edgeUrl, [`${TUNNEL_PROTOCOL}${where.ticket}`]);
		this.ws = socket;
		socket.addEventListener("open", () => {
			if (this.ws !== socket) return;
			this.backoff = this.o.backoffMinMs ?? 1000;
			this.lastError = null;
			this.o.onState("connected");
			log.info("hosting_tunnel_open", { edge: where.edgeUrl });
			this.pinger = setInterval(() => this.send({ type: "ping", t: Date.now() }), PING_MS);
		});
		socket.addEventListener("message", (event) => {
			const frame = parseFrame(event.data as string);
			if (frame) void this.onFrame(frame);
		});
		socket.addEventListener("close", (event) => {
			if (this.ws !== socket) return;
			this.ws = null;
			if (this.pinger) clearInterval(this.pinger);
			this.dropAll();
			if (this.stopped) return;
			this.lastError = event.reason || `closed (${event.code})`;
			log.warn("hosting_tunnel_closed", { code: event.code, reason: event.reason, retryInMs: this.backoff });
			this.o.onState(event.code === 1000 && event.reason === "new ticket" ? "connecting" : "error");
			if (event.reason === "new ticket") this.backoff = this.o.backoffMinMs ?? 1000;
			this.retry();
		});
	}

	private dropAll(): void {
		for (const ex of this.exchanges.values()) {
			ex.abort.abort();
			ex.request?.error("tunnel closed");
			ex.response?.abort();
			ex.socket?.close(1001, "tunnel closed");
		}
		this.exchanges.clear();
	}

	private finish(stream: number): void {
		this.exchanges.delete(stream);
	}

	private async onFrame(frame: TunnelFrame): Promise<void> {
		const ex = "stream" in frame ? this.exchanges.get(frame.stream) : undefined;
		switch (frame.type) {
			case "ping":
				return this.send({ type: "pong", t: frame.t });
			case "open":
				return frame.websocket ? this.openSocket(frame) : this.openRequest(frame);
			case "data":
				return ex?.request?.push(frame.data);
			case "end":
				return ex?.request?.end();
			case "window":
				return ex?.response?.grant(frame.bytes);
			case "reset":
				if (!ex) return;
				ex.abort.abort();
				ex.request?.error(frame.reason ?? "reset");
				ex.response?.abort();
				this.finish(frame.stream);
				return;
			case "ws.frame":
				if (ex?.socket?.readyState === WebSocket.OPEN) ex.socket.send(frame.binary ? Buffer.from(frame.data, "base64") : Buffer.from(frame.data, "base64").toString("utf8"));
				return;
			case "ws.close":
				ex?.socket?.close(frame.code && frame.code >= 3000 ? frame.code : 1000, frame.reason);
				this.finish(frame.stream);
				return;
			default:
				return;
		}
	}

	private headersFor(frame: Extract<TunnelFrame, { type: "open" }>): Headers {
		const headers = new Headers();
		for (const [name, value] of frame.headers) if (!HOP_HEADERS.has(name.toLowerCase()) && name.toLowerCase() !== "host") headers.append(name, value);
		headers.set("host", frame.host);
		headers.set("x-forwarded-proto", "https");
		headers.set("x-forwarded-for", frame.remoteAddr);
		return headers;
	}

	/** One HTTP exchange: to the local proxy and back, both bodies streamed. */
	private async openRequest(frame: Extract<TunnelFrame, { type: "open" }>): Promise<void> {
		const entry = this.o.entrypoint();
		const stream = frame.stream;
		if (!entry) return this.send({ type: "response", stream, status: 502, headers: [["content-type", "text/plain"]] }), this.send({ type: "end", stream });
		const request = new InBody(this.send, stream);
		const ex: Exchange = { request, response: null, socket: null, abort: new AbortController() };
		this.exchanges.set(stream, ex);
		const hasBody = !["GET", "HEAD"].includes(frame.method.toUpperCase());
		if (!hasBody) request.end();
		try {
			const res = await fetch(`http://${entry}${frame.path}`, {
				method: frame.method,
				headers: this.headersFor(frame),
				body: hasBody ? request.readable : undefined,
				redirect: "manual",
				signal: ex.abort.signal,
				// Bun streams a request body with this set.
				duplex: "half",
				decompress: false,
			});
			if (!this.exchanges.has(stream)) return void res.body?.cancel();
			this.send({ type: "response", stream, status: res.status, headers: headerPairs(res.headers, HOP_HEADERS) });
			ex.response = new OutBody(this.send, stream);
			await ex.response.pump(res.body);
		} catch (err) {
			if (this.exchanges.has(stream)) this.send({ type: "reset", stream, reason: err instanceof Error ? err.message.slice(0, 200) : "failed" });
		} finally {
			this.finish(stream);
		}
	}

	/** A visitor's WebSocket: opened on the local proxy, then every message both ways. */
	private openSocket(frame: Extract<TunnelFrame, { type: "open" }>): void {
		const entry = this.o.entrypoint();
		const stream = frame.stream;
		if (!entry) return this.send({ type: "response", stream, status: 502, headers: [] }), void this.send({ type: "end", stream });
		const protocols = (frame.headers.find(([n]) => n.toLowerCase() === "sec-websocket-protocol")?.[1] ?? "")
			.split(",")
			.map((p) => p.trim())
			.filter(Boolean);
		const headers: Record<string, string> = {};
		this.headersFor(frame).forEach((value, name) => {
			if (name !== "sec-websocket-protocol") headers[name] = value;
		});
		const socket = new WebSocket(`ws://${entry}${frame.path}`, { headers, protocols } as never);
		socket.binaryType = "arraybuffer";
		const ex: Exchange = { request: null, response: null, socket, abort: new AbortController() };
		this.exchanges.set(stream, ex);
		let opened = false;
		socket.addEventListener("open", () => {
			opened = true;
			this.send({ type: "ws.open", stream, ...(socket.protocol ? { protocol: socket.protocol } : {}) });
		});
		socket.addEventListener("message", (event) => {
			const binary = typeof event.data !== "string";
			const bytes = binary ? Buffer.from(event.data as ArrayBuffer) : Buffer.from(event.data as string, "utf8");
			if (bytes.byteLength > TUNNEL_WS_MESSAGE_BYTES) return socket.close(1009, "message too big for the tunnel");
			this.send({ type: "ws.frame", stream, binary, data: bytes.toString("base64") });
		});
		socket.addEventListener("close", (event) => {
			if (!this.exchanges.has(stream)) return;
			this.finish(stream);
			// Refused before it opened (no app, or a team app without a sign-in): the edge answers the visitor plainly.
			if (!opened) return this.send({ type: "response", stream, status: 502, headers: [["content-type", "text/plain"]] }), void this.send({ type: "end", stream });
			this.send({ type: "ws.close", stream, code: event.code, reason: event.reason.slice(0, 123) });
		});
	}
}

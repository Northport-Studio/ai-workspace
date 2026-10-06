import { z } from "zod";
import { BoxStats, HostStats } from "../protocol/link.ts";
import type { RunnerLoad } from "../runner-load.ts";
import { ClientMessage, decodeBinaryFrame, encodeBinaryFrame, ServerMessage, type ServerEventName } from "../protocol/ws.ts";

export type HubStatus = "connecting" | "open" | "closed";

export interface HubEvent {
	channel: string;
	name: ServerEventName;
	payload: unknown;
}

/** What the API said about one workspace's runner in a pong. */
export interface RunnerHealth {
	/** API ↔ runner round trip in ms; null when the API has no measurement (yet). */
	rttMs: number | null;
	/** How long ago the runner last said anything to the API, in ms. */
	quietMs: number;
	/** How busy the runner's machine is; null when it does not say (an older runner or API). */
	host: HostStats | null;
	/** How close the workspace is to a limit, as the API decided; undefined from an API that does not say. */
	load?: RunnerLoad | null;
	/** The workspace's boxes against its limits; null when the runner does not report them. */
	boxes: BoxStats[] | null;
}

const PongLoad = z.object({ level: z.enum(["normal", "high", "critical"]), reasons: z.array(z.enum(["cpu", "memory", "disk", "cpu-limit", "memory-limit"])), box: z.string().nullable().optional() });

/** One answered ping. */
export interface HubPong {
	/** When the answer arrived (`Date.now()`). */
	at: number;
	/** Browser ↔ API round trip in ms. */
	rttMs: number;
	/** Per subscribed workspace. Empty when the server does not report runners (an older API): unknown, not lag. */
	runners: Record<string, RunnerHealth>;
}

type EventHandler = (event: HubEvent) => void;
export type BinaryHandler = (kind: number, payload: Uint8Array) => void;

interface Subscription {
	handlers: Set<EventHandler>;
	binary: Set<BinaryHandler>;
	/** Called each time the server confirms the subscription (first time and after every reconnect). */
	ready: Set<() => void>;
	error: Set<(code: string) => void>;
	acked: boolean;
	/** The server turned the subscription down (`sub.error`): it holds nothing for this channel until `sub` is sent again. */
	failed: boolean;
}

export interface HubSocketOptions {
	/** `ws://…/ws` */
	url: string;
	/** Extra handshake headers. Browsers cannot set these (the cookie is sent automatically); tests can. */
	headers?: Record<string, string>;
	backoffMinMs?: number;
	backoffMaxMs?: number;
	/** How often the socket pings while nobody asked for a faster beat (`setPingEvery`). */
	pingEveryMs?: number;
}

const DEFAULT_PING_MS = 25_000;

/** Where a document's frames go: the API hub, or (private content mode) a workspace's direct session with its runner. */
export interface DocTransport {
	subscribeDoc(docId: string, handlers: { onBinary: BinaryHandler; onReady: () => void; onError?: (code: string) => void }): () => void;
	sendBinary(kind: number, docId: string, payload: Uint8Array): void;
}

/** Reads the `runners` map of a pong leniently: anything that is not the expected shape is left out. */
function readRunners(value: unknown): Record<string, RunnerHealth> {
	const out: Record<string, RunnerHealth> = {};
	if (!value || typeof value !== "object") return out;
	for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
		const e = entry as { rttMs?: unknown; quietMs?: unknown; host?: unknown; load?: unknown; boxes?: unknown } | null;
		if (!e || typeof e !== "object" || typeof e.quietMs !== "number") continue;
		const host = HostStats.safeParse(e.host);
		const load = PongLoad.safeParse(e.load);
		const boxes = z.array(BoxStats).safeParse(e.boxes);
		out[id] = {
			rttMs: typeof e.rttMs === "number" ? e.rttMs : null,
			quietMs: e.quietMs,
			host: host.success ? host.data : null,
			...(e.load === undefined ? {} : { load: load.success ? load.data : null }),
			boxes: boxes.success ? boxes.data : null,
		};
	}
	return out;
}

/**
 * The one WebSocket a browser tab keeps to the API. Channels are
 * subscribed on demand and re-subscribed after a reconnect; document
 * channels additionally carry binary Yjs frames. Framework-free.
 */
export class HubSocket {
	private ws: WebSocket | null = null;
	private readonly subs = new Map<string, Subscription>();
	private readonly statusListeners = new Set<(status: HubStatus) => void>();
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private readonly pongListeners = new Set<(pong: HubPong) => void>();
	private backoff: number;
	private lastFrameAt = 0;
	/** When the oldest ping that nothing has answered yet was sent; 0 when none is out. */
	private pingOutSince = 0;
	/** Faster beats asked for with `setPingEvery`; the smallest one counts. */
	private readonly beats = new Set<{ ms: number }>();
	private stopped = true;
	status: HubStatus = "closed";
	userId: string | null = null;
	/** The last answered ping on this connection; null until one is answered. */
	lastPong: HubPong | null = null;

	constructor(private readonly options: HubSocketOptions) {
		this.backoff = options.backoffMinMs ?? 500;
	}

	start(): void {
		if (!this.stopped) return;
		this.stopped = false;
		this.connect();
	}

	stop(): void {
		this.stopped = true;
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		if (this.pingTimer) clearInterval(this.pingTimer);
		this.ws?.close(1000, "bye");
		this.ws = null;
		this.setStatus("closed");
	}

	onStatus(listener: (status: HubStatus) => void): () => void {
		this.statusListeners.add(listener);
		return () => this.statusListeners.delete(listener);
	}

	/** Called for every answered ping. Returns the function that stops it. */
	onPong(listener: (pong: HubPong) => void): () => void {
		this.pongListeners.add(listener);
		return () => this.pongListeners.delete(listener);
	}

	/**
	 * Asks for a ping every `ms` for as long as the returned function has not been called (an open workspace wants a
	 * beat every 5 s). Several askers: the fastest wins. A ping goes out at once, so the first numbers do not wait a period.
	 */
	setPingEvery(ms: number): () => void {
		const beat = { ms };
		this.beats.add(beat);
		this.restartPings();
		this.ping();
		return () => {
			if (this.beats.delete(beat)) this.restartPings();
		};
	}

	/** Sends a ping now (e.g. when the tab is shown again). Nothing happens while the socket is not open. */
	ping(): void {
		if (this.ws?.readyState !== WebSocket.OPEN) return;
		const now = Date.now();
		if (!this.pingOutSince) this.pingOutSince = now;
		// `t` comes back in the pong, so the round trip is measured against the ping it answers.
		this.sendJson({ type: "ping", t: now });
	}

	private get pingEvery(): number {
		let every = this.options.pingEveryMs ?? DEFAULT_PING_MS;
		for (const beat of this.beats) every = Math.min(every, beat.ms);
		return every;
	}

	private restartPings(): void {
		if (this.pingTimer) clearInterval(this.pingTimer);
		this.pingTimer = null;
		const ws = this.ws;
		if (!ws || ws.readyState !== WebSocket.OPEN) return;
		const every = this.pingEvery;
		this.pingTimer = setInterval(() => {
			// A ping that nothing answered for two and a half periods: the connection is dead even if it looks open.
			// Measured from the ping, not from the clock, so a tab whose timers were asleep does not hang up on waking.
			if (this.pingOutSince && this.lastFrameAt < this.pingOutSince && Date.now() - this.pingOutSince > every * 2.5) return ws.close(4000, "stale");
			this.ping();
		}, every);
	}

	private setStatus(status: HubStatus): void {
		if (this.status === status) return;
		this.status = status;
		for (const listener of this.statusListeners) listener(status);
	}

	private connect(): void {
		if (this.stopped) return;
		this.setStatus("connecting");
		const ws = this.options.headers ? new WebSocket(this.options.url, { headers: this.options.headers } as never) : new WebSocket(this.options.url);
		ws.binaryType = "arraybuffer";
		this.ws = ws;

		ws.addEventListener("open", () => {
			this.backoff = this.options.backoffMinMs ?? 500;
			this.lastFrameAt = Date.now();
			this.setStatus("open");
			for (const [channel, sub] of this.subs) {
				sub.acked = false;
				sub.failed = false;
				this.sendJson({ type: "sub", channel });
			}
			this.pingOutSince = 0;
			this.restartPings();
			if (this.beats.size) this.ping();
		});

		ws.addEventListener("message", (event) => {
			this.lastFrameAt = Date.now();
			if (typeof event.data !== "string") {
				const frame = decodeBinaryFrame(new Uint8Array(event.data as ArrayBuffer));
				for (const handler of this.subs.get(`doc:${frame.docId}`)?.binary ?? []) handler(frame.kind, frame.payload);
				return;
			}
			let raw: unknown;
			let parsed: ReturnType<typeof ServerMessage.safeParse>;
			try {
				raw = JSON.parse(event.data);
				parsed = ServerMessage.safeParse(raw);
			} catch {
				return;
			}
			if (!parsed.success) return;
			const message = parsed.data;
			if (message.type === "pong") {
				// Read from the frame itself: an API that does not send `t` or `runners` yet still answers, and what is missing is unknown.
				const frame = raw as { t?: unknown; runners?: unknown };
				const now = Date.now();
				const sent = typeof frame.t === "number" ? frame.t : this.pingOutSince;
				this.pingOutSince = 0;
				if (!sent) return;
				const pong: HubPong = { at: now, rttMs: Math.max(0, now - sent), runners: readRunners(frame.runners) };
				this.lastPong = pong;
				for (const listener of this.pongListeners) listener(pong);
			} else if (message.type === "hello") this.userId = message.userId;
			else if (message.type === "event") for (const handler of this.subs.get(message.channel)?.handlers ?? []) handler(message);
			else if (message.type === "sub.ok") {
				const sub = this.subs.get(message.channel);
				if (sub) {
					sub.acked = true;
					sub.failed = false;
					for (const ready of sub.ready) ready();
				}
			} else if (message.type === "sub.error") {
				const sub = this.subs.get(message.channel);
				if (sub) {
					sub.acked = false;
					sub.failed = true;
					for (const onError of sub.error) onError(message.code);
				}
			}
		});

		ws.addEventListener("close", () => {
			if (this.ws !== ws) return;
			if (this.pingTimer) clearInterval(this.pingTimer);
			this.pingTimer = null;
			this.pingOutSince = 0;
			this.lastPong = null;
			this.ws = null;
			this.setStatus("closed");
			if (this.stopped) return;
			const delay = this.backoff;
			this.backoff = Math.min(this.options.backoffMaxMs ?? 8_000, this.backoff * 2);
			this.reconnectTimer = setTimeout(() => this.connect(), delay);
		});
		ws.addEventListener("error", () => {});
	}

	private sendJson(message: ClientMessage): void {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
	}

	private ensureSub(channel: string): Subscription {
		let sub = this.subs.get(channel);
		if (!sub) {
			sub = { handlers: new Set(), binary: new Set(), ready: new Set(), error: new Set(), acked: false, failed: false };
			this.subs.set(channel, sub);
			this.sendJson({ type: "sub", channel });
		} else if (sub.failed) {
			// Turned down before (the runner was away, the document did not load): this is a new try, so ask again.
			sub.failed = false;
			this.sendJson({ type: "sub", channel });
		}
		return sub;
	}

	private releaseSub(channel: string): void {
		const sub = this.subs.get(channel);
		if (!sub || sub.handlers.size || sub.binary.size) return;
		this.subs.delete(channel);
		this.sendJson({ type: "unsub", channel });
	}

	/** Receives events on a channel. Returns the unsubscribe function. */
	subscribe(channel: string, handler: EventHandler, hooks: { onReady?: () => void; onError?: (code: string) => void } = {}): () => void {
		const sub = this.ensureSub(channel);
		sub.handlers.add(handler);
		if (hooks.onReady) {
			sub.ready.add(hooks.onReady);
			if (sub.acked) hooks.onReady();
		}
		if (hooks.onError) sub.error.add(hooks.onError);
		return () => {
			sub.handlers.delete(handler);
			if (hooks.onReady) sub.ready.delete(hooks.onReady);
			if (hooks.onError) sub.error.delete(hooks.onError);
			this.releaseSub(channel);
		};
	}

	/** Joins a document channel. `onReady` fires on every (re)subscription so the caller can start a fresh sync. */
	/**
	 * Picks another transport for a document (a private workspace's direct session). Asked on every subscription and
	 * frame; null keeps the document on this socket.
	 */
	docRouter: ((docId: string) => DocTransport | null) | null = null;

	subscribeDoc(docId: string, handlers: { onBinary: BinaryHandler; onReady: () => void; onError?: (code: string) => void }): () => void {
		const routed = this.docRouter?.(docId);
		if (routed) return routed.subscribeDoc(docId, handlers);
		const channel = `doc:${docId}`;
		const sub = this.ensureSub(channel);
		sub.binary.add(handlers.onBinary);
		sub.ready.add(handlers.onReady);
		if (handlers.onError) sub.error.add(handlers.onError);
		if (sub.acked) handlers.onReady();
		return () => {
			sub.binary.delete(handlers.onBinary);
			sub.ready.delete(handlers.onReady);
			if (handlers.onError) sub.error.delete(handlers.onError);
			this.releaseSub(channel);
		};
	}

	sendBinary(kind: number, docId: string, payload: Uint8Array): void {
		const routed = this.docRouter?.(docId);
		if (routed) return routed.sendBinary(kind, docId, payload);
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(encodeBinaryFrame(kind, docId, payload));
	}

	sendPresence(presence: { workspaceId: string; view: string; cursor?: { x: number; y: number } | null; selection?: string[] }): void {
		this.sendJson({ type: "presence", ...presence });
	}
}

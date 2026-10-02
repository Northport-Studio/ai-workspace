/**
 * The runner's single connection to the API: one outbound WebSocket, so a
 * runner needs no inbound port. Reconnects with backoff, answers RPC,
 * carries streams, and lets handlers call or notify the API.
 */
import {
	apiMethods,
	type ApiMethod,
	LINK_PROTOCOL_VERSION,
	LinkCloseCode,
	LinkMessage,
	type MethodParams,
	type MethodResult,
	type RunnerCapabilities,
	runnerEvents,
	type RunnerEvent,
} from "@horus/shared/protocol";
import type { z } from "zod";
import { log } from "./log.ts";
import { type ApiChannel, RpcError, type RpcRegistry, type StreamContext } from "./rpc.ts";
import { RUNNER_VERSION } from "./version.ts";

const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
const SILENCE_MS = 60_000;
const CALL_TIMEOUT_MS = 30_000;

export interface LinkOptions {
	apiUrl: string;
	token: string;
	registry: RpcRegistry;
	capabilities: () => RunnerCapabilities | Promise<RunnerCapabilities>;
	/** The API rejected the token or the protocol version; reconnecting will not help. */
	onFatal?: (reason: string) => void;
	onConnected?: (runnerId: string) => void;
	onDisconnected?: () => void;
	/** Overrides for tests. */
	backoffMinMs?: number;
}

interface OpenStream {
	data: ((chunk: unknown) => void)[];
	end: (() => void)[];
	seq: number;
	closed: boolean;
}

export class Link implements ApiChannel {
	private ws: WebSocket | null = null;
	private stopped = false;
	private backoff: number;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private watchdog: ReturnType<typeof setInterval> | null = null;
	private lastFrameAt = 0;
	private nextId = 1;
	private readonly pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	private readonly streams = new Map<string, OpenStream>();
	runnerId: string | null = null;

	constructor(private readonly options: LinkOptions) {
		this.backoff = options.backoffMinMs ?? BACKOFF_MIN_MS;
	}

	get connected(): boolean {
		return this.runnerId !== null && this.ws?.readyState === WebSocket.OPEN;
	}

	start(): void {
		this.stopped = false;
		this.connect();
	}

	stop(): void {
		this.stopped = true;
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		if (this.watchdog) clearInterval(this.watchdog);
		this.ws?.close(1000, "runner stopping");
		this.teardown();
	}

	/** Resolves once the API has welcomed this runner, or rejects on a fatal refusal. */
	waitUntilConnected(timeoutMs = 15_000): Promise<string> {
		return new Promise((resolve, reject) => {
			const started = Date.now();
			const tick = () => {
				if (this.runnerId) return resolve(this.runnerId);
				if (this.fatal) return reject(new Error(this.fatal));
				if (Date.now() - started > timeoutMs) return reject(new Error("timed out connecting to the API"));
				setTimeout(tick, 25);
			};
			tick();
		});
	}

	private fatal: string | null = null;

	private wsUrl(): string {
		return `${this.options.apiUrl.replace(/^http/, "ws").replace(/\/$/, "")}/ws/runner`;
	}

	private connect(): void {
		if (this.stopped) return;
		// Bun's WebSocket accepts headers; the token never goes in the URL.
		const ws = new WebSocket(this.wsUrl(), { headers: { authorization: `Bearer ${this.options.token}` } } as never);
		this.ws = ws;

		ws.addEventListener("open", async () => {
			this.lastFrameAt = Date.now();
			this.send({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: RUNNER_VERSION, capabilities: await this.options.capabilities() });
			this.watchdog = setInterval(() => {
				if (Date.now() - this.lastFrameAt > SILENCE_MS) {
					log.warn("link_silent", { ms: Date.now() - this.lastFrameAt });
					ws.close(4000, "silence");
				}
			}, 5_000);
		});

		ws.addEventListener("message", (event) => {
			this.lastFrameAt = Date.now();
			let parsed: ReturnType<typeof LinkMessage.safeParse>;
			try {
				parsed = LinkMessage.safeParse(JSON.parse(typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data as ArrayBuffer)));
			} catch {
				return;
			}
			if (parsed.success) void this.handle(parsed.data);
		});

		ws.addEventListener("close", (event) => {
			if (this.ws !== ws) return;
			this.teardown();
			this.options.onDisconnected?.();
			if (this.stopped) return;
			const code = event.code;
			if (code === LinkCloseCode.tokenRejected || code === LinkCloseCode.helloInvalid || code === LinkCloseCode.versionMismatch) {
				this.fatal = code === LinkCloseCode.tokenRejected ? "the API rejected this runner's token" : `the API refused the connection (${code} ${event.reason})`;
				log.error("link_fatal", { code, reason: event.reason });
				this.options.onFatal?.(this.fatal);
				return;
			}
			// Another process is connected with the same token: back off for longer.
			const delay = code === LinkCloseCode.superseded ? BACKOFF_MAX_MS : this.backoff;
			this.backoff = Math.min(BACKOFF_MAX_MS, this.backoff * 2);
			log.warn("link_closed", { code, reason: event.reason, retryInMs: delay });
			this.reconnectTimer = setTimeout(() => this.connect(), delay);
		});

		ws.addEventListener("error", () => {
			// The close event follows and drives the retry.
		});
	}

	private teardown(): void {
		if (this.watchdog) clearInterval(this.watchdog);
		this.watchdog = null;
		this.runnerId = null;
		for (const [, p] of this.pending) {
			clearTimeout(p.timer);
			p.reject(new RpcError("link_closed", "the link to the API closed"));
		}
		this.pending.clear();
		for (const [, stream] of this.streams) {
			stream.closed = true;
			for (const listener of stream.end) listener();
		}
		this.streams.clear();
	}

	private send(message: LinkMessage): void {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
	}

	private async handle(message: LinkMessage): Promise<void> {
		switch (message.type) {
			case "welcome":
				this.runnerId = message.runnerId;
				this.backoff = this.options.backoffMinMs ?? BACKOFF_MIN_MS;
				log.info("link_connected", { runnerId: message.runnerId });
				this.options.onConnected?.(message.runnerId);
				return;
			case "ping":
				this.send({ type: "pong", t: message.t });
				return;
			case "rpc.req":
				return this.handleRequest(message.id, message.method, message.params);
			case "rpc.res": {
				const p = this.pending.get(message.id);
				if (!p) return;
				this.pending.delete(message.id);
				clearTimeout(p.timer);
				if (message.ok) p.resolve(message.result);
				else p.reject(new RpcError(message.error?.code ?? "error", message.error?.message));
				return;
			}
			case "stream.data": {
				const stream = this.streams.get(message.sid);
				if (stream) for (const listener of stream.data) listener(message.chunk);
				return;
			}
			case "stream.end": {
				const stream = this.streams.get(message.sid);
				if (!stream) return;
				this.streams.delete(message.sid);
				stream.closed = true;
				for (const listener of stream.end) listener();
				return;
			}
			default:
				return;
		}
	}

	private async handleRequest(id: string, method: string, params: unknown): Promise<void> {
		const fail = (err: unknown) => {
			const code = err instanceof RpcError ? err.code : "internal";
			const text = err instanceof Error ? err.message : String(err);
			if (!(err instanceof RpcError)) log.error("rpc_failed", { method, error: text });
			this.send({ type: "rpc.res", id, ok: false, error: { code, message: text } });
		};
		try {
			if (this.options.registry.isStream(method)) {
				// The request id doubles as the stream id.
				const state: OpenStream = { data: [], end: [], seq: 0, closed: false };
				this.streams.set(id, state);
				const context: StreamContext = {
					sid: id,
					write: (chunk) => {
						if (!state.closed) this.send({ type: "stream.data", sid: id, seq: state.seq++, chunk });
					},
					end: (code, error) => {
						if (state.closed) return;
						state.closed = true;
						this.streams.delete(id);
						this.send({ type: "stream.end", sid: id, code, error });
					},
					onData: (listener) => state.data.push(listener),
					onEnd: (listener) => state.end.push(listener),
				};
				try {
					await this.options.registry.openStream(method, params, context);
				} catch (err) {
					this.streams.delete(id);
					throw err;
				}
				this.send({ type: "rpc.res", id, ok: true, result: { sid: id } });
				return;
			}
			const result = await this.options.registry.dispatch(method, params);
			this.send({ type: "rpc.res", id, ok: true, result });
		} catch (err) {
			fail(err);
		}
	}

	call<M extends ApiMethod>(method: M, params: MethodParams<typeof apiMethods, M>): Promise<MethodResult<typeof apiMethods, M>> {
		return new Promise((resolve, reject) => {
			if (!this.connected) return reject(new RpcError("link_closed", "not connected to the API"));
			const id = `r${this.nextId++}`;
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new RpcError("timeout", `${method} timed out`));
			}, CALL_TIMEOUT_MS);
			this.pending.set(id, {
				resolve: (value) => {
					const parsed = apiMethods[method].result.safeParse(value);
					if (parsed.success) resolve(parsed.data as MethodResult<typeof apiMethods, M>);
					else reject(new RpcError("invalid_result", `${method} returned an unexpected shape`));
				},
				reject,
				timer,
			});
			this.send({ type: "rpc.req", id, method, params });
		});
	}

	emit<E extends RunnerEvent>(name: E, payload: z.input<(typeof runnerEvents)[E]>): void {
		this.send({ type: "event", name, payload });
	}
}

/** Used by tests and by handlers when no API is attached. */
export const nullChannel: ApiChannel = {
	call: () => Promise.reject(new RpcError("link_closed", "not connected to the API")),
	emit: () => {},
};

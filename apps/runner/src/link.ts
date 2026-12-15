/**
 * The runner's single connection to the API: one outbound WebSocket, so a
 * runner needs no inbound port. Reconnects with backoff, answers RPC,
 * carries streams, and lets handlers call or notify the API.
 */
import {
	apiMethods,
	type ApiMethod,
	type BoxStats,
	fitsLinkFrame,
	type HostStats,
	LINK_MAX_FRAME_BYTES,
	LINK_PROTOCOL_VERSION,
	LinkCloseCode,
	type LinkPreviousExit,
	LinkMessage,
	type MethodParams,
	type MethodResult,
	type RunnerCapabilities,
	runnerEvents,
	type RunnerEvent,
} from "@yard/shared/protocol";
import type { z } from "zod";
import type { DeviceIdentity } from "./device.ts";
import { log } from "./log.ts";
import { type ApiChannel, RpcError, type RpcRegistry, type StreamContext } from "./rpc.ts";
import { RUNNER_VERSION } from "./version.ts";

const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
/** How often a runner refused because another one holds the link asks again (it takes over once that one is gone). */
const DUPLICATE_RETRY_MS = 60_000;
/** This process, told apart from another one with the same token. */
const INSTANCE = crypto.randomUUID();
/** The runner pings on its own too: an idle link then carries traffic in both directions, which keeps proxies and NATs from dropping it. */
const PING_EVERY_MS = 10_000;
/** Three missed pings. Short, so a dead link is noticed (and the workspace shown read-only) quickly. */
const SILENCE_MS = 35_000;
const WATCHDOG_EVERY_MS = 5_000;
/** After the machine slept, how long the API gets to answer a ping before the link is considered dead. */
const WAKE_GRACE_MS = 10_000;
/** A socket that does not finish closing (the network is gone) is abandoned after this long. */
const CLOSE_GRACE_MS = 3_000;
const CALL_TIMEOUT_MS = 30_000;
/** How often the machine's numbers for the pongs are read: about once per ping. */
const STATS_EVERY_MS = 10_000;

export interface LinkOptions {
	apiUrl: string;
	token: string;
	registry: RpcRegistry;
	capabilities: () => RunnerCapabilities | Promise<RunnerCapabilities>;
	/** How busy this machine is, sent with every pong. Without it the runner reports nothing. */
	hostStats?: () => HostStats;
	/** The latest numbers of the running boxes against their workspaces' limits, by workspace id, sent with every pong. */
	boxStats?: () => Record<string, BoxStats[]>;
	/** The API rejected the token or the protocol version; reconnecting will not help. */
	onFatal?: (reason: string) => void;
	/** Tells this process apart from another with the same token; one random id per process unless a test sets it. */
	instance?: string;
	onConnected?: (runnerId: string) => void;
	onDisconnected?: () => void;
	/** This machine's device key and id (device pinning). Without it the runner connects unpinned. */
	device?: () => Promise<DeviceIdentity>;
	/** This runner's vault encryption key, signed by the device key, for the hello (decision 22). */
	encryptionKey?: (device: DeviceIdentity) => Promise<{ publicKey: string; signature: string } | null>;
	/** How the previous runner process ended, for the hello (null: cleanly, or unknown). Said until a welcome. */
	previousExit?: () => LinkPreviousExit | null;
	/** The worst event-loop lag of the last minute, in ms, sent with every pong. */
	loopLagMs?: () => number;
	/** The API holds this runner until an admin approves its new machine. */
	onPending?: () => void;
	/**
	 * Asked with the runner id of every welcome, before a single request is served: null when this runner may serve
	 * from its data directory, else why not (the link then stops for good, as for a rejected token).
	 */
	verifyOwner?: (runnerId: string) => string | null;
	/** Overrides for tests. */
	backoffMinMs?: number;
	pingEveryMs?: number;
	silenceMs?: number;
	watchdogEveryMs?: number;
}

interface OpenStream {
	data: ((chunk: unknown) => void)[];
	end: ((info: { dropped: boolean }) => void)[];
	seq: number;
	closed: boolean;
}

export class Link implements ApiChannel {
	private ws: WebSocket | null = null;
	private stopped = false;
	private backoff: number;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private watchdog: ReturnType<typeof setInterval> | null = null;
	/** The machine's and the boxes' numbers as last read, for the pongs; refreshed on a timer of their own. */
	private stats: { host?: HostStats; boxes?: Record<string, BoxStats[]> } = {};
	private statsTimer: ReturnType<typeof setInterval> | null = null;
	private lastFrameAt = 0;
	private nextId = 1;
	private readonly pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	private readonly streams = new Map<string, OpenStream>();
	runnerId: string | null = null;
	/** From `welcome`: the organization an org runner's token belongs to (null for a personal or official runner). */
	org: string | null = null;
	/** Connected, but held by the API until an admin approves this machine. */
	pendingApproval = false;
	/** The API knows this token, but another process of the same runner holds the link (see `LinkCloseCode.duplicate`). */
	duplicate = false;
	/** From `welcome`: the keys browsers' direct tickets are signed with, and the web app's origins. */
	directKeys: { kid: string; publicKey: string }[] = [];
	webOrigins: string[] = [];
	private device: DeviceIdentity | null = null;

	constructor(private readonly options: LinkOptions) {
		this.backoff = options.backoffMinMs ?? BACKOFF_MIN_MS;
	}

	/** This machine's device identity, once the first connection loaded it. */
	get deviceIdentity(): DeviceIdentity | null {
		return this.device;
	}

	/** Uses `token` from the next connection on (a rotated token); the open connection stays as it is. */
	setToken(token: string): void {
		this.options.token = token;
	}

	get token(): string {
		return this.options.token;
	}

	get connected(): boolean {
		return this.runnerId !== null && this.ws?.readyState === WebSocket.OPEN;
	}

	start(): void {
		this.stopped = false;
		this.refreshStats();
		if (!this.statsTimer && (this.options.hostStats || this.options.boxStats)) {
			this.statsTimer = setInterval(() => this.refreshStats(), STATS_EVERY_MS);
			this.statsTimer.unref?.();
		}
		this.connect();
	}

	/** Reads the numbers the next pongs carry. */
	private refreshStats(): void {
		try {
			this.stats = { host: this.options.hostStats?.(), boxes: this.options.boxStats?.() };
		} catch {
			// The pong matters more than the numbers: the last ones stay.
		}
	}

	stop(): void {
		this.stopped = true;
		if (this.statsTimer) clearInterval(this.statsTimer);
		this.statsTimer = null;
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

	/** Why the API refused this runner for good (token, device, protocol), or null. */
	get refusal(): string | null {
		return this.fatal;
	}
	/** Requests that came before the welcome on this connection. */
	private early: [string, string, unknown][] = [];

	private wsUrl(): string {
		return `${this.options.apiUrl.replace(/^http/, "ws").replace(/\/$/, "")}/ws/runner`;
	}

	private connect(): void {
		if (this.stopped) return;
		// Bun's WebSocket accepts headers; the token never goes in the URL.
		const ws = new WebSocket(this.wsUrl(), { headers: { authorization: `Bearer ${this.options.token}` } } as never);
		this.ws = ws;

		const silenceMs = this.options.silenceMs ?? SILENCE_MS;
		const watchdogEveryMs = this.options.watchdogEveryMs ?? WATCHDOG_EVERY_MS;
		const pingEveryMs = this.options.pingEveryMs ?? PING_EVERY_MS;

		// Runs once per socket, whichever comes first: its close event, or giving up on a close that never completes.
		let closed = false;
		const onClosed = (code: number, reason: string) => {
			if (closed) return;
			closed = true;
			if (this.ws !== ws) return;
			this.teardown();
			this.options.onDisconnected?.();
			if (this.stopped) return;
			// helloInvalid is not among them: it says the handshake went wrong on this connection (an API older than
			// this runner closed for a ping that came before the proof), not that this runner may never connect. It
			// is retried with backoff; a fatal stop is saved as failed and kept the org closed until a new token.
			if (code === LinkCloseCode.tokenRejected || code === LinkCloseCode.versionMismatch || code === LinkCloseCode.deviceRejected) {
				this.fatal =
					code === LinkCloseCode.tokenRejected
						? "the API rejected this runner's token"
						: code === LinkCloseCode.deviceRejected
							? "an admin refused this machine for this runner; register a new runner here, or ask an admin to reset its device"
							: `the API refused the connection (${code} ${reason})`;
				log.error("link_fatal", { code, reason });
				this.options.onFatal?.(this.fatal);
				return;
			}
			if (code === LinkCloseCode.duplicate) {
				this.duplicate = true;
				// Another process with this token holds the link and answers: wait for it to go, never push it off.
				log.error("link_duplicate", { reason, retryInMs: DUPLICATE_RETRY_MS, note: "another runner uses this token; stop one of them (yard runner status shows this machine's)" });
				this.reconnectTimer = setTimeout(() => this.connect(), DUPLICATE_RETRY_MS);
				return;
			}
			// Another process is connected with the same token (an API older than this runner): back off for longer.
			const delay = code === LinkCloseCode.superseded ? BACKOFF_MAX_MS : this.backoff;
			this.backoff = Math.min(BACKOFF_MAX_MS, this.backoff * 2);
			log.warn("link_closed", { code, reason, retryInMs: delay, ...(code === LinkCloseCode.superseded ? { note: "another runner with this token connected; two of them take turns and neither stays reachable" } : {}) });
			this.reconnectTimer = setTimeout(() => this.connect(), delay);
		};
		/** Gives up on this socket: closes it, and does not wait for a closing handshake the other side may never send. */
		const drop = (reason: string) => {
			try {
				ws.close(4000, reason);
			} catch {
				// Already closing.
			}
			setTimeout(() => {
				if (closed) return;
				(ws as { terminate?: () => void }).terminate?.();
				onClosed(1006, reason);
			}, CLOSE_GRACE_MS);
		};

		ws.addEventListener("open", async () => {
			this.lastFrameAt = Date.now();
			if (this.options.device && !this.device) {
				try {
					this.device = await this.options.device();
				} catch (err) {
					log.warn("device_unavailable", { error: err instanceof Error ? err.message : String(err), note: "connecting unpinned" });
				}
			}
			let encryptionKey: { publicKey: string; signature: string } | null = null;
			if (this.device && this.options.encryptionKey) {
				try {
					encryptionKey = await this.options.encryptionKey(this.device);
				} catch (err) {
					log.warn("vault_key_unavailable", { error: err instanceof Error ? err.message : String(err), note: "connecting without vault access" });
				}
			}
			this.send({
				type: "hello",
				protocol: LINK_PROTOCOL_VERSION,
				version: RUNNER_VERSION,
				capabilities: await this.options.capabilities(),
				instance: this.options.instance ?? INSTANCE,
				...(this.device ? { device: this.device.info } : {}),
				...(encryptionKey ? { encryptionKey } : {}),
				...(this.options.previousExit?.() ? { previousExit: this.options.previousExit() } : {}),
			});
			let lastTick = Date.now();
			let lastPing = Date.now();
			this.watchdog = setInterval(() => {
				const now = Date.now();
				// A tick that comes far too late means the process was not running: the machine slept, or was
				// suspended. The silence since then says nothing about the link, so ask, and give the API a moment.
				const slept = now - lastTick > watchdogEveryMs * 4;
				lastTick = now;
				// No ping before the welcome: the API wants the proof after its challenge and closes the link for anything
				// else (4001, which stops this runner for good). An API holding the link for an admin answers pings.
				const mayPing = this.runnerId !== null || this.pendingApproval;
				if (slept) {
					log.info("link_woke", { pausedMs: now - this.lastFrameAt });
					this.lastFrameAt = now - silenceMs + Math.min(WAKE_GRACE_MS, silenceMs / 2);
					lastPing = now;
					if (mayPing) this.send({ type: "ping", t: now });
					return;
				}
				if (now - this.lastFrameAt > silenceMs) {
					log.warn("link_silent", { ms: now - this.lastFrameAt });
					// Nothing was wrong on this side: try again straight away rather than backing off.
					this.backoff = this.options.backoffMinMs ?? BACKOFF_MIN_MS;
					return drop("silence");
				}
				if (mayPing && now - lastPing >= pingEveryMs) {
					lastPing = now;
					this.send({ type: "ping", t: now });
				}
			}, watchdogEveryMs);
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

		ws.addEventListener("close", (event) => onClosed(event.code, event.reason));

		ws.addEventListener("error", () => {
			// The close event follows and drives the retry.
		});
	}

	private teardown(): void {
		if (this.watchdog) clearInterval(this.watchdog);
		this.watchdog = null;
		this.runnerId = null;
		this.pendingApproval = false;
		this.early = [];
		for (const [, p] of this.pending) {
			clearTimeout(p.timer);
			p.reject(new RpcError("link_closed", "the link to the API closed"));
		}
		this.pending.clear();
		for (const [, stream] of this.streams) {
			stream.closed = true;
			for (const listener of stream.end) listener({ dropped: true });
		}
		this.streams.clear();
	}

	/**
	 * Sends a frame. False, without sending, when it is larger than the API takes (`LINK_MAX_FRAME_BYTES`): the API
	 * would close the whole link for it, so the caller fails only its own call or stream instead.
	 */
	private send(message: LinkMessage): boolean {
		if (this.ws?.readyState !== WebSocket.OPEN) return true;
		const text = JSON.stringify(message);
		if (!fitsLinkFrame(text)) {
			log.error("link_frame_too_large", { type: message.type, chars: text.length, limitBytes: LINK_MAX_FRAME_BYTES, ...(message.type === "event" ? { event: message.name } : {}) });
			return false;
		}
		this.ws.send(text);
		return true;
	}

	/** Bytes queued on the socket and not yet sent: streams of bulk data wait while it is high, so pings are not stuck behind them. */
	get bufferedAmount(): number {
		return this.ws?.bufferedAmount ?? 0;
	}

	private async handle(message: LinkMessage): Promise<void> {
		switch (message.type) {
			case "challenge":
				if (!this.device) return;
				this.send({ type: "proof", signature: await this.device.sign(message.nonce) });
				return;
			case "pending":
				if (!this.pendingApproval) log.warn("link_pending_approval", { note: "this runner connected from another machine; an admin has to approve it on the Runners page" });
				this.pendingApproval = true;
				this.options.onPending?.();
				return;
			case "welcome": {
				const refused = this.options.verifyOwner?.(message.runnerId) ?? null;
				if (refused) {
					// Nothing here is served: answering `workspace.list` would let the API archive workspaces that are not this runner's.
					this.fatal = refused;
					log.error("data_dir_owned_by_other_runner", { runnerId: message.runnerId, note: refused });
					this.stopped = true;
					this.ws?.close(1000, "data directory owned by another runner");
					this.teardown();
					this.options.onFatal?.(refused);
					return;
				}
				this.pendingApproval = false;
				this.directKeys = message.directKeys ?? [];
				this.webOrigins = message.webOrigins ?? [];
				this.runnerId = message.runnerId;
				this.org = message.org ?? null;
				this.backoff = this.options.backoffMinMs ?? BACKOFF_MIN_MS;
				log.info("link_connected", { runnerId: message.runnerId, name: message.name, scope: message.scope, org: message.org ?? undefined, api: this.options.apiUrl });
				this.options.onConnected?.(message.runnerId);
				for (const [id, method, params] of this.early.splice(0)) void this.handleRequest(id, method, params);
				return;
			}
			case "ping": {
				// Answered at once with the numbers read last (`refreshStats`): nothing slow stands between a ping and its pong.
				const { host, boxes } = this.stats;
				const loopLagMs = this.options.loopLagMs?.();
				this.send({ type: "pong", t: message.t, ...(host ? { host } : {}), ...(boxes ? { boxes } : {}), ...(loopLagMs !== undefined ? { loopLagMs } : {}) });
				return;
			}
			case "pong":
				return;
			case "rpc.req":
				// The API may ask before its welcome arrives: held until the data directory check that comes with the welcome passes.
				if (this.runnerId === null) {
					this.early.push([message.id, message.method, message.params]);
					return;
				}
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
				for (const listener of stream.end) listener({ dropped: false });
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
			const detail = err instanceof RpcError ? err.detail : undefined;
			this.send({ type: "rpc.res", id, ok: false, error: { code, message: text, ...(detail ? { detail } : {}) } });
		};
		try {
			if (this.options.registry.isStream(method)) {
				// The request id doubles as the stream id.
				const state: OpenStream = { data: [], end: [], seq: 0, closed: false };
				this.streams.set(id, state);
				const context: StreamContext = {
					sid: id,
					write: (chunk) => {
						if (state.closed) return;
						// A chunk the link cannot carry ends this stream, never the link.
						if (!this.send({ type: "stream.data", sid: id, seq: state.seq++, chunk })) context.end(undefined, "too_large: a chunk is larger than the runner link carries");
					},
					end: (code, error) => {
						if (state.closed) return;
						state.closed = true;
						this.streams.delete(id);
						this.send({ type: "stream.end", sid: id, code, error });
					},
					onData: (listener) => state.data.push(listener),
					onEnd: (listener) => state.end.push(listener),
					buffered: () => this.bufferedAmount,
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
			// An answer the link cannot carry fails this call alone; sent, it would close the link and fail every call.
			if (!this.send({ type: "rpc.res", id, ok: true, result })) fail(new RpcError("too_large", `The answer to ${method} is larger than the runner link carries (${LINK_MAX_FRAME_BYTES / 1024 / 1024} MB).`));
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

import { api, ApiRequestError, unwrap } from "#lib/api.ts";

/**
 * A browser's direct session with a private workspace's runner (docs/security.md → Private mode). Files, diffs,
 * conflicts, documents, chats and terminals of such a workspace never go through the API: they go over one WebSocket
 * to the runner's own address (`wss://<runner>/session`), with the link's frames.
 *
 * The session opens with a one-minute ticket from the API and is renewed over the socket every half minute. There is
 * no relay to fall back on: when the runner does not answer from this browser the session says so (`unreachable`),
 * calls fail with `runner_unreachable`, and it keeps trying.
 */
export type DirectStatus = "connecting" | "open" | "unreachable" | "unavailable" | "closed";

/** How long opening the socket may take before the address counts as not answering. */
const OPEN_TIMEOUT_MS = 5_000;
/** A call waits this long for the session to open before it fails. */
const WAIT_OPEN_MS = 8_000;
const CALL_TIMEOUT_MS = 120_000;
const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 30_000;

type Frame =
	| { type: "rpc.res"; id: string; ok: boolean; result?: unknown; error?: { code: string; message: string } }
	| { type: "stream.data"; sid: string; seq: number; chunk: unknown }
	| { type: "stream.end"; sid: string; code?: number; error?: string }
	| { type: "event"; name: string; payload: unknown }
	| { type: "session"; expiresAt: number; canEdit: boolean };

/** A call the runner refused or could not answer; `code` is the runner's (`not_found`, `forbidden`, …). */
export class DirectCallError extends ApiRequestError {}

export interface DirectStream {
	send(chunk: unknown): void;
	close(): void;
}

let nextClient = 1;

export class DirectClient {
	status = $state<DirectStatus>("connecting");
	/** The runner's address, as the API knows it: what the "can't be reached" state names. */
	url = $state<string | null>(null);
	canEdit = $state(false);
	/** Why the session is not open, in words. */
	detail = $state<string | null>(null);

	#ws: WebSocket | null = null;
	#pending = new Map<string, { resolve: (value: unknown) => void; reject: (err: unknown) => void; timer: ReturnType<typeof setTimeout> }>();
	#streams = new Map<string, { onData: (chunk: unknown) => void; onEnd: (info: { code?: number; error?: string; dropped: boolean }) => void }>();
	#listeners = new Map<string, Set<(payload: unknown) => void>>();
	#waiters: { resolve: () => void; reject: (err: unknown) => void }[] = [];
	#onOpen = new Set<() => void>();
	#next = 1;
	#prefix = `b${nextClient++}`;
	#renewTimer: ReturnType<typeof setTimeout> | null = null;
	#retryTimer: ReturnType<typeof setTimeout> | null = null;
	#retryMs = RETRY_MIN_MS;
	#disposed = false;

	constructor(
		readonly workspaceId: string,
		directUrl: string | null,
	) {
		this.url = directUrl;
	}

	start(): void {
		void this.#connect();
	}

	/** Try again now (the "can't be reached" state's button). */
	retry(): void {
		if (this.#disposed || this.status === "open" || this.status === "connecting") return;
		if (this.#retryTimer) clearTimeout(this.#retryTimer);
		this.#retryTimer = null;
		this.#retryMs = RETRY_MIN_MS;
		void this.#connect();
	}

	dispose(): void {
		this.#disposed = true;
		this.status = "closed";
		if (this.#renewTimer) clearTimeout(this.#renewTimer);
		if (this.#retryTimer) clearTimeout(this.#retryTimer);
		this.#ws?.close(1000, "bye");
		this.#ws = null;
		this.#fail({ code: "closed", message: "The session ended." });
		for (const waiter of this.#waiters.splice(0)) waiter.reject(this.#error());
	}

	async #ticket(): Promise<{ url: string; ticket: string } | ApiRequestError> {
		try {
			const res = await unwrap(api.POST("/v1/workspaces/{ws}/direct", { params: { path: { ws: this.workspaceId } }, body: { purpose: "session" } }));
			this.url = res.url;
			return res;
		} catch (err) {
			return err instanceof ApiRequestError ? err : new ApiRequestError(0, "network", err instanceof Error ? err.message : String(err));
		}
	}

	async #connect(): Promise<void> {
		if (this.#disposed) return;
		if (this.status !== "open") this.status = "connecting";
		const got = await this.#ticket();
		if (this.#disposed) return;
		if (got instanceof ApiRequestError) {
			// 409: no verified address, or the runner is offline. 403/404: this person may not (any more).
			this.status = got.status === 409 ? "unavailable" : got.status === 403 || got.status === 404 ? "closed" : "unreachable";
			this.detail = got.message;
			this.#rejectWaiters();
			if (this.status !== "closed") this.#later();
			return;
		}
		const ws = new WebSocket(`${got.url.replace(/^http/, "ws")}/session`, [`yard-ticket.${got.ticket}`, "yard-session"]);
		this.#ws = ws;
		let opened = false;
		const giveUp = setTimeout(() => !opened && ws.close(), OPEN_TIMEOUT_MS);
		ws.addEventListener("message", (event) => {
			if (this.#ws !== ws || typeof event.data !== "string") return;
			let frame: Frame;
			try {
				frame = JSON.parse(event.data) as Frame;
			} catch {
				return;
			}
			if (frame.type === "session") {
				clearTimeout(giveUp);
				const first = !opened;
				opened = true;
				this.canEdit = frame.canEdit;
				this.#scheduleRenew(frame.expiresAt);
				if (first) {
					this.status = "open";
					this.detail = null;
					this.#retryMs = RETRY_MIN_MS;
					for (const waiter of this.#waiters.splice(0)) waiter.resolve();
					for (const listener of this.#onOpen) listener();
				}
				return;
			}
			this.#frame(frame);
		});
		ws.addEventListener("close", (event) => {
			clearTimeout(giveUp);
			if (this.#ws !== ws) return;
			this.#ws = null;
			if (this.#renewTimer) clearTimeout(this.#renewTimer);
			this.#fail({ code: "session_closed", message: "The connection to the runner closed." });
			if (this.#disposed) return;
			if (!opened) {
				this.status = "unreachable";
				this.detail = "This runner can't be reached from this browser.";
				this.#rejectWaiters();
				this.#later();
				return;
			}
			// Expired or refused (removed, signed out): a fresh ticket says whether this person may still come back.
			this.status = "connecting";
			void this.#connect();
		});
		ws.addEventListener("error", () => {});
	}

	#later(): void {
		if (this.#disposed || this.#retryTimer) return;
		const delay = this.#retryMs;
		this.#retryMs = Math.min(RETRY_MAX_MS, this.#retryMs * 2);
		this.#retryTimer = setTimeout(() => {
			this.#retryTimer = null;
			void this.#connect();
		}, delay);
	}

	#scheduleRenew(expiresAt: number): void {
		if (this.#renewTimer) clearTimeout(this.#renewTimer);
		const delay = Math.max(1_000, (expiresAt - Date.now()) / 2);
		this.#renewTimer = setTimeout(async () => {
			const ws = this.#ws;
			const got = await this.#ticket();
			// Refused: the runner closes the session when the ticket runs out, and reconnecting says why.
			if (!(got instanceof ApiRequestError) && ws && this.#ws === ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "renew", ticket: got.ticket }));
		}, delay);
	}

	#frame(frame: Frame): void {
		switch (frame.type) {
			case "rpc.res": {
				const pending = this.#pending.get(frame.id);
				if (!pending) return;
				this.#pending.delete(frame.id);
				clearTimeout(pending.timer);
				if (frame.ok) pending.resolve(frame.result);
				else pending.reject(new DirectCallError(statusOf(frame.error?.code), frame.error?.code ?? "error", frame.error?.message ?? "The runner refused this."));
				return;
			}
			case "stream.data":
				this.#streams.get(frame.sid)?.onData(frame.chunk);
				return;
			case "stream.end": {
				const stream = this.#streams.get(frame.sid);
				this.#streams.delete(frame.sid);
				stream?.onEnd({ code: frame.code, error: frame.error, dropped: false });
				return;
			}
			case "event":
				for (const listener of this.#listeners.get(frame.name) ?? []) listener(frame.payload);
				return;
		}
	}

	#error(): DirectCallError {
		if (this.status === "unavailable") return new DirectCallError(409, "direct_unavailable", this.detail ?? "This workspace's runner has no address browsers can reach.");
		if (this.status === "closed") return new DirectCallError(403, "forbidden", this.detail ?? "This session has ended.");
		return new DirectCallError(503, "runner_unreachable", `This runner can't be reached from this browser${this.url ? ` (${this.url})` : ""}.`);
	}

	#rejectWaiters(): void {
		for (const waiter of this.#waiters.splice(0)) waiter.reject(this.#error());
	}

	#fail(error: { code: string; message: string }): void {
		for (const [, pending] of this.#pending) {
			clearTimeout(pending.timer);
			pending.reject(new DirectCallError(503, error.code, error.message));
		}
		this.#pending.clear();
		for (const [, stream] of this.#streams) stream.onEnd({ dropped: true, error: error.code });
		this.#streams.clear();
	}

	/** Resolves once the session is open; rejects when the runner can't be reached. */
	ready(): Promise<void> {
		if (this.status === "open" && this.#ws) return Promise.resolve();
		if (this.#disposed || this.status === "closed") return Promise.reject(this.#error());
		if (this.status === "unreachable" || this.status === "unavailable") return Promise.reject(this.#error());
		return new Promise((resolve, reject) => {
			const waiter = { resolve, reject };
			this.#waiters.push(waiter);
			setTimeout(() => {
				const at = this.#waiters.indexOf(waiter);
				if (at >= 0) {
					this.#waiters.splice(at, 1);
					reject(this.#error());
				}
			}, WAIT_OPEN_MS);
		});
	}

	/** Calls a runner method over the session. */
	async call<T = unknown>(method: string, params: unknown, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
		await this.ready();
		const ws = this.#ws;
		if (!ws) throw this.#error();
		const id = `${this.#prefix}-${this.#next++}`;
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new DirectCallError(504, "timeout", `${method} took too long.`));
			}, timeoutMs);
			this.#pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
			ws.send(JSON.stringify({ type: "rpc.req", id, method, params }));
		});
	}

	/** Opens a stream (a terminal, a document room); chunks arrive in `onData` until `onEnd`. */
	async stream(method: string, params: unknown, onData: (chunk: unknown) => void, onEnd: (info: { code?: number; error?: string; dropped: boolean }) => void): Promise<DirectStream> {
		await this.ready();
		const ws = this.#ws;
		if (!ws) throw this.#error();
		const sid = `${this.#prefix}-${this.#next++}`;
		this.#streams.set(sid, { onData, onEnd });
		try {
			await new Promise((resolve, reject) => {
				const timer = setTimeout(() => reject(new DirectCallError(504, "timeout", `${method} took too long.`)), CALL_TIMEOUT_MS);
				this.#pending.set(sid, { resolve, reject, timer });
				ws.send(JSON.stringify({ type: "rpc.req", id: sid, method, params }));
			});
		} catch (err) {
			this.#streams.delete(sid);
			throw err;
		}
		let seq = 0;
		return {
			send: (chunk) => {
				if (this.#ws === ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stream.data", sid, seq: seq++, chunk }));
			},
			close: () => {
				if (!this.#streams.delete(sid)) return;
				if (this.#ws === ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stream.end", sid }));
			},
		};
	}

	/** Events the runner sends this session (`doc.update`, `chat.delta`, …). */
	on(name: string, listener: (payload: unknown) => void): () => void {
		let set = this.#listeners.get(name);
		if (!set) this.#listeners.set(name, (set = new Set()));
		set.add(listener);
		return () => set.delete(listener);
	}

	/** Runs every time the session (re)opens: rooms are joined again. */
	onOpen(listener: () => void): () => void {
		this.#onOpen.add(listener);
		if (this.status === "open") listener();
		return () => this.#onOpen.delete(listener);
	}
}

const statusOf = (code: string | undefined): number => {
	switch (code) {
		case "not_found":
		case "ENOENT":
			return 404;
		case "forbidden":
		case "not_allowed":
		case "protected_path":
		case "read_only":
			return 403;
		case "invalid_path":
		case "invalid_params":
		case "invalid_container":
		case "invalid_repo":
			return 400;
		case "too_large":
			return 413;
		default:
			return 409;
	}
};

/** The open private workspaces' sessions, by workspace id. */
const sessions = new Map<string, DirectClient>();

/** The direct session of a private workspace this tab has open; null for every other workspace. */
export function directSession(workspaceId: string): DirectClient | null {
	return sessions.get(workspaceId) ?? null;
}

/** Any private workspace's session this tab has open (a private org's runner, for what is kept there: agent keys). */
export function anyDirectSession(): DirectClient | null {
	return sessions.values().next().value ?? null;
}

/** Opens (or reuses) the session of a private workspace. The returned function lets it go. */
export function holdDirectSession(workspaceId: string, directUrl: string | null): { client: DirectClient; release: () => void } {
	let client = sessions.get(workspaceId);
	if (!client) {
		client = new DirectClient(workspaceId, directUrl);
		sessions.set(workspaceId, client);
		client.start();
	}
	const held = client;
	return {
		client: held,
		release: () => {
			if (sessions.get(workspaceId) !== held) return;
			sessions.delete(workspaceId);
			held.dispose();
		},
	};
}

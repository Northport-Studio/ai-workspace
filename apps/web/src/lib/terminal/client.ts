/** What a terminal connects to: a socket URL, or (private workspaces) a socket of its own over the direct session. */
export interface TerminalTarget {
	url: string;
	protocols?: string[];
	direct?: boolean;
	/** A socket over the direct session: when it does not open there is no relay to fall back on. */
	socket?: () => WebSocket;
}

export type TerminalLinkState = "connecting" | "open" | "waiting" | "ended";

export interface TerminalClientOptions {
	/**
	 * Resolves the socket URL for one connection attempt, e.g. by asking the
	 * API for the terminal. Throwing `{ fatal: true }` stops the retries.
	 */
	resolveUrl: (size: { cols: number; rows: number }) => Promise<string | TerminalTarget>;
	/** A direct connection (the runner's own address) did not open: the next attempt, made at once, uses the relay. */
	onDirectFailed?: () => void;
	/** Bytes the shell printed. */
	onOutput: (bytes: Uint8Array) => void;
	/** A line from the server about the terminal itself (not from the shell). */
	onSystem?: (message: string) => void;
	/** The shell ended (or the terminal was closed): there is nothing to reconnect to. */
	onExit?: () => void;
	onState?: (state: TerminalLinkState, detail?: string) => void;
	backoffMinMs?: number;
	backoffMaxMs?: number;
}

/** How long a direct connection to a runner's own address may take to open before the relay is used. */
const DIRECT_OPEN_MS = 3_000;

/** Close reasons after which the terminal is gone for good. */
const FINAL_REASONS = new Set(["process_exited", "closed"]);

function decode(base64: string): Uint8Array {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

/**
 * One browser terminal's connection to the API's terminal socket. The shell
 * lives on the runner and survives a dropped socket, so this reconnects with
 * backoff (500 ms → 10 s) until the shell exits or `dispose()` is called.
 */
export class TerminalClient {
	#ws: WebSocket | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#backoff: number;
	#disposed = false;
	#ended = false;
	#attempt = 0;
	#size = { cols: 80, rows: 24 };

	constructor(private readonly options: TerminalClientOptions) {
		this.#backoff = options.backoffMinMs ?? 500;
	}

	/** Opens the socket for a terminal of this size. Call once; `retry()` starts over after an end. */
	connect(cols: number, rows: number): void {
		this.#size = { cols, rows };
		void this.#open();
	}

	/** Starts again right away: after the shell ended, or instead of waiting out the backoff. */
	retry(): void {
		if (this.#disposed) return;
		this.#ended = false;
		this.#backoff = this.options.backoffMinMs ?? 500;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#drop();
		void this.#open();
	}

	async #open(): Promise<void> {
		if (this.#disposed || this.#ended) return;
		const attempt = ++this.#attempt;
		this.options.onState?.("connecting");
		let target: TerminalTarget;
		try {
			const resolved = await this.options.resolveUrl(this.#size);
			target = typeof resolved === "string" ? { url: resolved } : resolved;
		} catch (err) {
			if (this.#disposed || attempt !== this.#attempt) return;
			const failure = err as { fatal?: boolean; message?: string };
			if (failure.fatal) {
				this.#ended = true;
				this.options.onState?.("ended", failure.message);
			} else this.#later(failure.message);
			return;
		}
		if (this.#disposed || attempt !== this.#attempt) return;

		const ws = target.socket ? target.socket() : target.protocols ? new WebSocket(target.url, target.protocols) : new WebSocket(target.url);
		this.#ws = ws;
		let opened = false;
		// An address that drops packets never closes the socket by itself: give up on it after a few seconds.
		const giveUp = target.direct ? setTimeout(() => !opened && this.#ws === ws && ws.close(), DIRECT_OPEN_MS) : null;
		ws.addEventListener("open", () => {
			if (giveUp) clearTimeout(giveUp);
			if (this.#ws !== ws) return;
			opened = true;
			this.#backoff = this.options.backoffMinMs ?? 500;
			this.options.onState?.("open");
			// The size may have changed while the socket was opening.
			this.#send({ type: "resize", ...this.#size });
		});
		ws.addEventListener("message", (event) => {
			if (this.#ws !== ws || typeof event.data !== "string") return;
			let frame: { type?: string; data?: string; message?: string };
			try {
				frame = JSON.parse(event.data);
			} catch {
				return;
			}
			if (frame.type === "output" && typeof frame.data === "string") this.options.onOutput(decode(frame.data));
			else if (frame.type === "system" && typeof frame.message === "string") this.options.onSystem?.(frame.message);
		});
		ws.addEventListener("close", (event) => {
			if (giveUp) clearTimeout(giveUp);
			if (this.#ws !== ws) return;
			this.#ws = null;
			if (this.#disposed) return;
			if (target.direct && !opened && !target.socket) {
				// The runner's own address did not answer from this browser: go through the API, now.
				this.options.onDirectFailed?.();
				void this.#open();
				return;
			}
			if (FINAL_REASONS.has(event.reason) || event.code === 1000) {
				this.#ended = true;
				this.options.onState?.("ended");
				this.options.onExit?.();
				return;
			}
			this.#later(event.reason === "runner_offline" ? "runner_offline" : undefined);
		});
		ws.addEventListener("error", () => {});
	}

	#later(detail?: string): void {
		this.options.onState?.("waiting", detail);
		const delay = this.#backoff;
		this.#backoff = Math.min(this.options.backoffMaxMs ?? 10_000, this.#backoff * 2);
		this.#timer = setTimeout(() => void this.#open(), delay);
	}

	#drop(): void {
		const ws = this.#ws;
		this.#ws = null;
		ws?.close(1000, "bye");
	}

	#send(message: { type: "input"; data: string } | { type: "resize"; cols: number; rows: number }): void {
		if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(message));
	}

	/** Keys typed (or text pasted) into the terminal. */
	write(data: string): void {
		this.#send({ type: "input", data });
	}

	resize(cols: number, rows: number): void {
		if (cols === this.#size.cols && rows === this.#size.rows) return;
		this.#size = { cols, rows };
		this.#send({ type: "resize", cols, rows });
	}

	dispose(): void {
		this.#disposed = true;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#drop();
	}
}

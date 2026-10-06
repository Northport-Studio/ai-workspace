import type { DirectClient, DirectStream } from "./direct-session.svelte.ts";

/**
 * A stream of the direct session that looks like a WebSocket to code written for one (the terminal client): each
 * chunk the runner writes arrives as a `message` with the chunk as JSON, and `send` writes one back.
 */
class SessionSocket extends EventTarget {
	readyState: number = WebSocket.CONNECTING;
	#stream: DirectStream | null = null;

	constructor(client: DirectClient, method: string, params: unknown) {
		super();
		void client
			.stream(
				method,
				params,
				(chunk) => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(chunk) })),
				(info) => this.#closed(info.error ? 1011 : 1000, info.error ?? (info.dropped ? "dropped" : "process_exited")),
			)
			.then((stream) => {
				if (this.readyState === WebSocket.CLOSED) return stream.close();
				this.#stream = stream;
				this.readyState = WebSocket.OPEN;
				this.dispatchEvent(new Event("open"));
			})
			.catch((err: { code?: string }) => this.#closed(1006, err?.code ?? "unreachable"));
	}

	send(data: string): void {
		if (this.readyState !== WebSocket.OPEN) return;
		try {
			this.#stream?.send(JSON.parse(data));
		} catch {
			// Not JSON: nothing a stream would take.
		}
	}

	close(code = 1000, reason = ""): void {
		this.#stream?.close();
		this.#closed(code, reason);
	}

	#closed(code: number, reason: string): void {
		if (this.readyState === WebSocket.CLOSED) return;
		this.readyState = WebSocket.CLOSED;
		this.dispatchEvent(new CloseEvent("close", { code, reason }));
	}
}

export function sessionSocket(client: DirectClient, method: string, params: unknown): WebSocket {
	return new SessionSocket(client, method, params) as unknown as WebSocket;
}

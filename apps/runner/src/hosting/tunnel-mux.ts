/**
 * The two halves of a stream on the edge tunnel (`protocol/tunnel.ts`), used
 * by both ends: `OutBody` sends a body as `data` frames without running ahead
 * of the receiver's window, `InBody` turns `data` frames back into a
 * `ReadableStream` and grants window as its reader takes them.
 */
import { TUNNEL_FRAME_BYTES, TUNNEL_WINDOW_BYTES, TunnelFrame } from "@yard/shared/protocol";

export type SendFrame = (frame: TunnelFrame) => void;

export function parseFrame(raw: string | Buffer | ArrayBuffer | Uint8Array): TunnelFrame | null {
	try {
		const text = typeof raw === "string" ? raw : Buffer.from(raw as Uint8Array).toString("utf8");
		const parsed = TunnelFrame.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export class BodyTooLarge extends Error {}

/** Sends one stream's body under the receiver's window. */
export class OutBody {
	private window = TUNNEL_WINDOW_BYTES;
	private wake: (() => void) | null = null;
	private aborted = false;
	/** Body bytes sent so far. */
	sent = 0;

	constructor(
		private readonly send: SendFrame,
		private readonly stream: number,
	) {}

	grant(bytes: number): void {
		this.window += bytes;
		this.wake?.();
		this.wake = null;
	}

	abort(): void {
		this.aborted = true;
		this.wake?.();
		this.wake = null;
	}

	/** Sends `body` (null: none) and then `end`. Refuses (`BodyTooLarge`) past `limit` bytes, after what it sent. */
	async pump(body: ReadableStream<Uint8Array> | null, limit = Number.POSITIVE_INFINITY): Promise<void> {
		if (body) {
			const reader = body.getReader();
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done || this.aborted) break;
					for (let at = 0; at < value.byteLength; at += TUNNEL_FRAME_BYTES) {
						const piece = value.subarray(at, at + TUNNEL_FRAME_BYTES);
						while (this.window <= 0 && !this.aborted) await new Promise<void>((resolve) => (this.wake = resolve));
						if (this.aborted) return;
						this.sent += piece.byteLength;
						if (this.sent > limit) throw new BodyTooLarge();
						this.window -= piece.byteLength;
						this.send({ type: "data", stream: this.stream, data: Buffer.from(piece).toString("base64") });
					}
				}
			} finally {
				if (this.aborted) await reader.cancel().catch(() => {});
				reader.releaseLock();
			}
		}
		if (!this.aborted) this.send({ type: "end", stream: this.stream });
	}
}

/** Receives one stream's body; the reader's pace is the sender's. */
export class InBody {
	readonly readable: ReadableStream<Uint8Array>;
	private readonly queue: Uint8Array[] = [];
	private ended = false;
	private failed: Error | null = null;
	private waiting: (() => void) | null = null;
	/** Body bytes received so far. */
	received = 0;

	constructor(
		private readonly send: SendFrame,
		private readonly stream: number,
	) {
		this.readable = new ReadableStream<Uint8Array>(
			{
				pull: async (controller) => {
					while (this.queue.length === 0 && !this.ended && !this.failed) await new Promise<void>((resolve) => (this.waiting = resolve));
					const chunk = this.queue.shift();
					if (chunk) {
						controller.enqueue(chunk);
						// Taken by the reader: the sender may send that much more.
						this.send({ type: "window", stream: this.stream, bytes: Math.max(1, chunk.byteLength) });
						return;
					}
					if (this.failed) controller.error(this.failed);
					else controller.close();
				},
				cancel: () => {
					this.ended = true;
					this.send({ type: "reset", stream: this.stream, reason: "cancelled" });
				},
			},
			{ highWaterMark: 0 },
		);
	}

	private poke(): void {
		this.waiting?.();
		this.waiting = null;
	}

	push(base64: string): void {
		const chunk = new Uint8Array(Buffer.from(base64, "base64"));
		this.received += chunk.byteLength;
		this.queue.push(chunk);
		this.poke();
	}

	end(): void {
		this.ended = true;
		this.poke();
	}

	error(reason: string): void {
		this.failed = new Error(reason);
		this.poke();
	}
}

/** Headers as tunnel pairs, without the ones that belong to one hop. */
export function headerPairs(headers: Headers, drop: Set<string>): [string, string][] {
	const out: [string, string][] = [];
	headers.forEach((value, name) => {
		if (!drop.has(name.toLowerCase())) out.push([name, value]);
	});
	return out;
}

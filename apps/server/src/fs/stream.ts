import { FILE_CHUNK_BYTES, FILE_STREAM_WINDOW, type FileStreamOut } from "@yard/shared/protocol";
import { log } from "../log.ts";
import { RpcError, type StreamContext } from "../rpc.ts";
import { readAt, safeOpenFile, safeWriteStream } from "./safe.ts";

/**
 * Files moved over the link in chunks (`fs.readStream`, `fs.writeStream`), for anything too large for one frame. Both
 * keep at most `FILE_STREAM_WINDOW` chunks unacknowledged, so a 500 MB file never sits in memory on either end and
 * the link's pings are never stuck behind it.
 */

/** Bytes queued on the link above which the sender waits, whatever the acks say: pings must get through. */
const MAX_BUFFERED = 4 * 1024 * 1024;
/** A receiver that has not acked for this long is gone: the stream ends rather than hold the file open. */
const STALL_MS = 60_000;

/**
 * Opens `relPath` under `root` and streams it: `head`, `data` chunks, then `end` (`FileStreamOut`). The file is opened
 * before this returns, so a missing file, a link, a directory or one above `maxBytes` fails the request itself
 * (`not_found`, `invalid_path`, `not_a_file`, `too_large`); what follows is read from that descriptor, never the path.
 */
export function readFileStream(root: string, relPath: string, maxBytes: number, stream: StreamContext): void {
	const file = safeOpenFile(root, relPath);
	const size = file.stat.size;
	if (size > maxBytes) {
		file.close();
		throw new RpcError("too_large", `The file is ${size} bytes, more than the ${maxBytes} allowed.`);
	}
	let acked = 0;
	let ended = false;
	let wake: (() => void) | null = null;
	stream.onData((chunk) => {
		const c = chunk as { type?: string; n?: unknown };
		if (c.type === "ack" && typeof c.n === "number") {
			acked = Math.max(acked, c.n);
			wake?.();
		}
	});
	stream.onEnd(() => {
		ended = true;
		wake?.();
	});
	const write = (chunk: FileStreamOut) => stream.write(chunk);

	void (async () => {
		let sent = 0;
		let position = 0;
		try {
			write({ type: "head", size, mtime: file.stat.mtime.toISOString() });
			while (!ended && position < size) {
				await room(() => ended || (sent - acked < FILE_STREAM_WINDOW && (stream.buffered?.() ?? 0) < MAX_BUFFERED), (w) => (wake = w));
				if (ended) return;
				const data = readAt(file.fd, Math.min(FILE_CHUNK_BYTES, size - position), position);
				// The file shrank while it was read: what was sent is not the file, and the receiver must not keep it.
				if (data.length === 0) throw new RpcError("changed", "The file changed while it was read.");
				write({ type: "data", data: data.toString("base64") });
				sent++;
				position += data.length;
			}
			if (!ended) write({ type: "end", bytes: position });
		} catch (err) {
			const code = err instanceof RpcError ? err.code : "read_failed";
			log.warn("file_stream_failed", { path: relPath, bytes: position, error: String(err) });
			if (!ended) write({ type: "error", code, message: err instanceof Error ? err.message : String(err) });
		} finally {
			file.close();
			stream.end(0);
		}
	})();
}

/**
 * Writes the chunks sent on `stream` to `relPath` under `root` (`fs.writeStream`): `data` chunks, then `end`. Acks
 * each chunk once it is on disk and answers `end` with the size once the file is in place, or `error`. Written beside
 * the target and renamed (`safeWriteStream`), so nothing appears until the last byte arrived; a stream ended early
 * leaves nothing. `done` runs after the file is in place (ownership, change notices).
 */
export function writeFileStream(root: string, relPath: string, size: number, stream: StreamContext, done: () => void): void {
	const queue: Buffer[] = [];
	let finished: { bytes: number } | null = null;
	let failure: RpcError | null = null;
	let ended = false;
	let received = 0;
	let wake: (() => void) | null = null;
	const kick = () => {
		const w = wake;
		wake = null;
		w?.();
	};
	stream.onData((chunk) => {
		const c = chunk as FileStreamOut;
		if (finished || failure) return;
		if (c.type === "data" && typeof c.data === "string") {
			const data = Buffer.from(c.data, "base64");
			received += data.length;
			if (received > size) failure = new RpcError("too_large", `More than the ${size} bytes announced arrived.`);
			else queue.push(data);
		} else if (c.type === "end") {
			if (c.bytes !== received || received !== size) failure = new RpcError("incomplete", `${received} of ${size} bytes arrived.`);
			else finished = { bytes: received };
		}
		kick();
	});
	stream.onEnd(() => {
		ended = true;
		kick();
	});

	let written = 0;
	async function* chunks(): AsyncGenerator<Uint8Array> {
		while (true) {
			const next = queue.shift();
			if (next) {
				yield next;
				written++;
				stream.write({ type: "ack", n: written });
				continue;
			}
			if (failure) throw failure;
			if (finished) return;
			if (ended) throw new RpcError("cancelled", "The upload ended before the whole file arrived.");
			await room(() => queue.length > 0 || !!failure || !!finished || ended, (w) => (wake = w));
		}
	}

	void (async () => {
		try {
			const bytes = await safeWriteStream(root, relPath, chunks());
			done();
			if (!ended) stream.write({ type: "end", bytes } satisfies FileStreamOut);
		} catch (err) {
			const code = err instanceof RpcError ? err.code : "write_failed";
			if (code !== "cancelled") log.warn("file_upload_failed", { path: relPath, bytes: received, error: String(err) });
			if (!ended) stream.write({ type: "error", code, message: err instanceof Error ? err.message : String(err) } satisfies FileStreamOut);
		} finally {
			stream.end(0);
		}
	})();
}

/**
 * Waits until `ready()`, woken by whatever `setWake` hands its resolver to, and at least every 50 ms (the link's
 * buffer drains with no event). Throws once `STALL_MS` passes without it being ready: the other end is gone.
 */
async function room(ready: () => boolean, setWake: (wake: () => void) => void): Promise<void> {
	const since = Date.now();
	while (!ready()) {
		if (Date.now() - since > STALL_MS) throw new RpcError("stalled", "The other end stopped taking the file.");
		await new Promise<void>((resolve) => {
			const timer = setTimeout(resolve, 50);
			setWake(() => {
				clearTimeout(timer);
				resolve();
			});
		});
	}
}

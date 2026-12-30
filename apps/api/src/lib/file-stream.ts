import { FILE_CHUNK_BYTES, FILE_STREAM_WINDOW, type FileStreamOut, type RootRef } from "@yard/shared/protocol";
import { type LinkRegistry, RunnerCallError } from "./link-registry.ts";

/**
 * Files moved between the API and a runner in chunks (`fs.readStream`, `fs.writeStream`), for anything larger than
 * one link frame carries. The bytes pass through; neither end holds the whole file.
 */

/** Without the streams (a runner held by another API process), `fs.read` answers up to this much, which fits a frame as base64. */
export const SINGLE_FRAME_FILE_BYTES = 10 * 1024 * 1024;

/** The runner can stream files to and from this process. */
export function canStreamFiles(links: LinkRegistry, runnerId: string): boolean {
	return links.isLocal(runnerId);
}

/** Why a file above `SINGLE_FRAME_FILE_BYTES` cannot be moved: another API process holds the runner. */
export function tooLargeForLink(what: "download" | "upload"): RunnerCallError {
	return new RunnerCallError("too_large", `This file is too large to ${what} through this server right now (at most ${SINGLE_FRAME_FILE_BYTES / 1024 / 1024} MB). Try again in a moment.`);
}

/**
 * Opens a file on the runner and answers once its first chunk arrived: its size and a body that reads the rest as it
 * is consumed (one ack per chunk taken, so a slow client slows the runner instead of filling memory). Fails like
 * `fs.read` (`not_found`, `too_large`, …) before any byte is sent; a body that cannot be read to the end errors
 * rather than end short.
 */
export async function readRunnerFile(links: LinkRegistry, runnerId: string, root: RootRef, path: string): Promise<{ size: number; mtime: string; body: ReadableStream<Uint8Array> }> {
	const stream = await links.openStream(runnerId, "fs.readStream", { root, path }, { timeoutMs: 60_000 });
	const queue: Buffer[] = [];
	let head: { size: number; mtime: string } | null = null;
	let finished = false;
	let failure: Error | null = null;
	let wake: (() => void) | null = null;
	const kick = () => {
		const w = wake;
		wake = null;
		w?.();
	};
	stream.onData((chunk) => {
		const c = chunk as FileStreamOut;
		if (c.type === "head") head = { size: c.size, mtime: c.mtime };
		else if (c.type === "data") queue.push(Buffer.from(c.data, "base64"));
		else if (c.type === "end") finished = true;
		else if (c.type === "error") failure = new RunnerCallError(c.code, c.message);
		kick();
	});
	stream.onEnd((info) => {
		// The last chunk and the end arrive together; a stream that ends without `end` was cut off.
		if (!finished && !failure) failure = new RunnerCallError("runner_disconnected", info.error ?? "The computer stopped sending the file.");
		kick();
	});
	const next = () => new Promise<void>((resolve) => (wake = resolve));

	while (!head && !failure) await next();
	if (!head) {
		stream.close();
		throw failure;
	}
	let taken = 0;
	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			while (!queue.length && !finished && !failure) await next();
			const data = queue.shift();
			if (data) {
				controller.enqueue(data);
				stream.write({ type: "ack", n: ++taken });
			} else if (failure) {
				stream.close();
				controller.error(failure);
			} else {
				stream.close();
				controller.close();
			}
		},
		cancel() {
			stream.close();
		},
	});
	return { ...(head as { size: number; mtime: string }), body };
}

/**
 * Writes `size` bytes from `body` to a file on the runner, in chunks and atomically: the file appears only once every
 * byte arrived. Resolves with the size written. Fails `incomplete` when the body holds other than `size` bytes.
 */
export function writeRunnerFile(links: LinkRegistry, runnerId: string, root: RootRef, path: string, size: number, body: ReadableStream<Uint8Array>): Promise<number> {
	return streamToRunner(links, runnerId, { method: "fs.writeStream", params: { root, path, size } }, size, body);
}

/** Where `streamToRunner` sends the bytes: a file of a workspace, or a peer sync's staging file (`sync.receive`). */
export type RunnerUpload = { method: "fs.writeStream"; params: { root: RootRef; path: string; size: number } } | { method: "sync.receive"; params: { workspaceId: string; receipt: string; size: number } };

/** `writeRunnerFile` for any stream that takes a file in chunks the same way (`data`, `end`; `ack`s back). */
export async function streamToRunner(links: LinkRegistry, runnerId: string, target: RunnerUpload, size: number, body: ReadableStream<Uint8Array>): Promise<number> {
	const stream = target.method === "fs.writeStream" ? await links.openStream(runnerId, "fs.writeStream", target.params, { timeoutMs: 60_000 }) : await links.openStream(runnerId, "sync.receive", target.params, { timeoutMs: 60_000 });
	let acked = 0;
	let outcome: { bytes: number } | Error | null = null;
	let wake: (() => void) | null = null;
	const kick = () => {
		const w = wake;
		wake = null;
		w?.();
	};
	stream.onData((chunk) => {
		const c = chunk as FileStreamOut | { type: "ack"; n: number };
		if (c.type === "ack") acked = Math.max(acked, c.n);
		else if (c.type === "end") outcome = { bytes: c.bytes };
		else if (c.type === "error") outcome = new RunnerCallError(c.code, c.message);
		kick();
	});
	stream.onEnd((info) => {
		if (!outcome) outcome = new RunnerCallError("runner_disconnected", info.error ?? "The computer stopped taking the file.");
		kick();
	});
	const wait = async (ready: () => boolean) => {
		while (!ready()) await new Promise<void>((resolve) => (wake = resolve));
	};

	let sent = 0;
	let bytes = 0;
	const send = async (data: Uint8Array) => {
		await wait(() => !!outcome || sent - acked < FILE_STREAM_WINDOW);
		if (outcome) return;
		stream.write({ type: "data", data: Buffer.from(data).toString("base64") } satisfies FileStreamOut);
		sent++;
		bytes += data.length;
	};
	try {
		let pending = Buffer.alloc(0);
		const reader = body.getReader();
		while (!outcome) {
			const { done, value } = await reader.read();
			if (done) break;
			pending = pending.length ? Buffer.concat([pending, value]) : Buffer.from(value);
			while (pending.length >= FILE_CHUNK_BYTES && !outcome) {
				await send(pending.subarray(0, FILE_CHUNK_BYTES));
				pending = pending.subarray(FILE_CHUNK_BYTES);
			}
			// More than announced: the runner refuses it anyway, so stop reading.
			if (bytes + pending.length > size) break;
		}
		if (!outcome && pending.length) await send(pending);
		if (!outcome) stream.write({ type: "end", bytes } satisfies FileStreamOut);
		await wait(() => !!outcome);
	} finally {
		stream.close();
	}
	const result = outcome as { bytes: number } | Error | null;
	if (result instanceof Error) throw result;
	return result?.bytes ?? 0;
}

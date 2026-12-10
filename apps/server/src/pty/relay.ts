import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PtyServerChunk } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, runInBox } from "../box/driver.ts";
import { log } from "../log.ts";

/** What a viewer that attaches late is shown of a terminal's past. */
export const SCROLLBACK_BYTES = 256 * 1024;

type Listener = (chunk: PtyServerChunk) => void;

/**
 * A terminal's output for its viewers: live output goes to everyone attached, and each new viewer first gets the
 * last 256 KB replayed. Shared by the box shells (`PtySession`) and a sign-in's CLI (`LoginTerminal`).
 */
export class PtyOutput {
	private readonly listeners = new Set<Listener>();
	private chunks: Buffer[] = [];
	private bytes = 0;

	get viewers(): number {
		return this.listeners.size;
	}

	/** Bytes from the terminal: kept for later viewers and sent to the current ones. */
	push(buf: Buffer): void {
		this.chunks.push(buf);
		this.bytes += buf.length;
		while (this.bytes > SCROLLBACK_BYTES && this.chunks.length > 1) this.bytes -= this.chunks.shift()!.length;
		this.emit({ type: "output", data: buf.toString("base64") });
	}

	emit(chunk: PtyServerChunk): void {
		for (const listener of this.listeners) listener(chunk);
	}

	/** Replays recent output (then `ended`, when the terminal is already over) and follows. Returns the detach function. */
	attach(listener: Listener, ended?: PtyServerChunk): () => void {
		if (this.bytes > 0) listener({ type: "output", data: Buffer.concat(this.chunks).toString("base64") });
		if (ended) listener(ended);
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	}
}

/**
 * Where `yard-pty.py` listens for "COLS ROWS" lines (`YARD_PTY_RESIZE_FIFO`). A path inside the box: the host never
 * opens it. In a Docker box the FIFO lives on the box's own tmpfs: on the run directory it would sit on a mount shared
 * with the host, and a FIFO shared between a macOS host and the Linux VM never connects its two ends.
 */
export function resizeFifo(driver: BoxDriver, spec: BoxSpec, id: string): string {
	return driver.name === "docker" ? `/tmp/yard-pty-${id}.fifo` : join(driver.runPath(spec), `pty-${id}.fifo`);
}

/**
 * Tells a `yard-pty.py` relay its terminal's new size. The line is written from inside the box, by a short command of
 * its own: opening a FIFO from the runner process blocks until the other end is there, and a block in this process
 * stops everything, the link to the API included. Sizes asked for while one is being written collapse into the last.
 */
export class PtyResizer {
	private pending: { cols: number; rows: number } | null = null;
	private busy = false;

	constructor(
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		private readonly fifo: string,
		/** For the log. */
		private readonly id: string,
		/** False once the terminal is gone: nothing more is written. */
		private readonly alive: () => boolean,
	) {}

	resize(cols: number, rows: number): void {
		if (!this.alive()) return;
		this.pending = { cols: Math.floor(cols), rows: Math.floor(rows) };
		if (!this.busy) void this.flush();
	}

	private async flush(): Promise<void> {
		this.busy = true;
		try {
			while (this.pending && this.alive()) {
				const { cols, rows } = this.pending;
				this.pending = null;
				// Windows (direct mode): no FIFOs. The ConPTY relay reads a plain file whenever it changes; writing one never blocks.
				if (process.platform === "win32" && this.driver.name === "process") {
					writeFileSync(this.fifo, `${cols} ${rows}\n`);
					continue;
				}
				// The relay holds the FIFO open for reading and writing, so this write returns at once; the test and the
				// timeout cover a relay that has not created it yet or has gone.
				const res = await runInBox(this.driver, this.spec, ["sh", "-c", '[ -p "$1" ] && printf "%s %s\\n" "$2" "$3" > "$1"', "sh", this.fifo, String(cols), String(rows)], { timeoutMs: 5_000 });
				if (res.code !== 0 && this.alive()) log.warn("pty_resize_failed", { id: this.id, code: res.code, stderr: res.stderr.trim().slice(0, 200) });
			}
		} catch (err) {
			log.warn("pty_resize_failed", { id: this.id, error: String(err) });
		} finally {
			this.busy = false;
		}
	}
}

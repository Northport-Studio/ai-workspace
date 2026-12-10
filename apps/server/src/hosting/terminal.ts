import { hostedNames, type PtyServerChunk } from "@yard/shared/protocol";
import { log } from "../log.ts";
import type { Pty } from "../pty/session.ts";
import { dockerCliEnv } from "./docker.ts";

const SCROLLBACK_BYTES = 256 * 1024;
const IDLE_REAP_MS = 5 * 60_000;

type Listener = (chunk: PtyServerChunk) => void;

/** Bash when the image has it, else the image's own sh. */
const SHELL = ["sh", "-c", "if command -v bash >/dev/null 2>&1; then exec bash -l; else exec sh; fi"];

/**
 * A shell in a hosted app's container: `docker exec -it` on a pseudo-terminal of the runner's own. Like a box shell it
 * outlives its viewers (a reload reattaches with recent output replayed) and is closed after five minutes alone.
 * The container is the app's, not a box: no `yard` command and no GitHub token reach it.
 */
export class AppTerminal implements Pty {
	exited = false;
	exitCode: number | null = null;
	onExit?: () => void;

	private proc: ReturnType<typeof Bun.spawn> | null = null;
	private readonly listeners = new Set<Listener>();
	private scrollback: Buffer[] = [];
	private scrollbackSize = 0;
	private reapTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly instanceId: string,
		private readonly bin = "docker",
	) {}

	start(cols: number, rows: number): void {
		const container = hostedNames.container(this.instanceId);
		try {
			this.proc = Bun.spawn([this.bin, "exec", "-it", "-e", "TERM=xterm-256color", container, ...SHELL], {
				env: dockerCliEnv(),
				terminal: { cols, rows, data: (_term: unknown, bytes: Uint8Array) => this.output(Buffer.from(bytes)) },
			} as Parameters<typeof Bun.spawn>[1]);
		} catch (err) {
			this.finish(127, err instanceof Error ? err.message : String(err));
			return;
		}
		void this.proc.exited.then((code) => this.finish(code, null));
		this.armReaper();
	}

	private output(buf: Buffer): void {
		this.scrollback.push(buf);
		this.scrollbackSize += buf.length;
		while (this.scrollbackSize > SCROLLBACK_BYTES && this.scrollback.length > 1) this.scrollbackSize -= this.scrollback.shift()!.length;
		this.emit({ type: "output", data: buf.toString("base64") });
	}

	private finish(code: number, why: string | null): void {
		if (this.exited) return;
		this.exited = true;
		this.exitCode = code;
		if (why) log.warn("app_terminal_failed", { instanceId: this.instanceId, error: why });
		this.emit({ type: "system", message: why ? `Could not start the terminal: ${why}` : `process exited (${code})` });
		this.onExit?.();
	}

	private emit(chunk: PtyServerChunk): void {
		for (const listener of this.listeners) listener(chunk);
	}

	attach(listener: Listener): () => void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		this.reapTimer = null;
		if (this.scrollbackSize > 0) listener({ type: "output", data: Buffer.concat(this.scrollback).toString("base64") });
		if (this.exited) listener({ type: "system", message: `process exited (${this.exitCode})` });
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
			if (this.listeners.size === 0) this.armReaper();
		};
	}

	private armReaper(): void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		this.reapTimer = setTimeout(() => {
			if (this.listeners.size === 0) this.kill();
		}, IDLE_REAP_MS);
	}

	write(data: string): void {
		if (!this.exited) (this.proc as unknown as { terminal?: { write(d: string): void } } | null)?.terminal?.write(data);
	}

	resize(cols: number, rows: number): void {
		if (this.exited) return;
		(this.proc as unknown as { terminal?: { resize(c: number, r: number): void } } | null)?.terminal?.resize(Math.floor(cols), Math.floor(rows));
	}

	kill(): void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		if (!this.exited) this.proc?.kill();
	}
}

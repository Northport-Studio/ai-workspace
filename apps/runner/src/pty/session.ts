import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { PtyServerChunk } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { log } from "../log.ts";

const SCROLLBACK_BYTES = 256 * 1024;
const IDLE_REAP_MS = 5 * 60_000;

type Listener = (chunk: PtyServerChunk) => void;

/**
 * One shell on a pseudo-terminal inside a box. It outlives any single
 * viewer: a browser can detach (reload, network drop) and reattach to the
 * same shell with its recent output replayed. With nobody attached for five
 * minutes it is closed.
 */
export class PtySession {
	private handle: ExecHandle | null = null;
	private readonly listeners = new Set<Listener>();
	private scrollback: Buffer[] = [];
	private scrollbackSize = 0;
	private reapTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly fifoHost: string;
	private readonly fifoBox: string;
	exited = false;
	exitCode: number | null = null;
	onExit?: () => void;

	constructor(
		readonly id: string,
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		private readonly cwd: string,
	) {
		this.fifoHost = join(spec.runDir, `pty-${id}.fifo`);
		this.fifoBox = join(driver.runPath(spec), `pty-${id}.fifo`);
	}

	start(cols: number, rows: number, command: string[] = ["bash", "-l"]): void {
		const prompt = this.spec.container ? `~/${this.spec.container}` : "~/workspace";
		this.handle = this.driver.exec(this.spec, ["python3", join(this.driver.toolsDir, "yard-pty.py"), "--", ...command], {
			cwd: this.driver.boxPath(this.spec, this.cwd),
			interactive: true,
			env: {
				TERM: "xterm-256color",
				YARD_PTY_COLS: String(cols),
				YARD_PTY_ROWS: String(rows),
				YARD_PTY_RESIZE_FIFO: this.fifoBox,
				// The design's prompt: `~/workspace $` and `~/<container> $`.
				PS1: `${prompt} \\$ `,
				PROMPT_COMMAND: "",
			},
		});
		void this.pump(this.handle.stdout);
		void this.pump(this.handle.stderr);
		void this.handle.exited.then((code) => {
			this.exited = true;
			this.exitCode = code;
			this.emit({ type: "system", message: `process exited (${code})` });
			this.onExit?.();
		});
		this.armReaper();
	}

	private async pump(stream: ReadableStream<Uint8Array>): Promise<void> {
		const reader = stream.getReader();
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				const buf = Buffer.from(value);
				this.scrollback.push(buf);
				this.scrollbackSize += buf.length;
				while (this.scrollbackSize > SCROLLBACK_BYTES && this.scrollback.length > 1) {
					this.scrollbackSize -= this.scrollback.shift()!.length;
				}
				this.emit({ type: "output", data: buf.toString("base64") });
			}
		} catch (err) {
			log.warn("pty_pump_failed", { id: this.id, error: String(err) });
		}
	}

	private emit(chunk: PtyServerChunk): void {
		for (const listener of this.listeners) listener(chunk);
	}

	/** Subscribes a viewer and replays recent output to it. Returns the detach function. */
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
		if (!this.exited) this.handle?.write?.(data);
	}

	resize(cols: number, rows: number): void {
		if (this.exited || !existsSync(this.fifoHost)) return;
		try {
			appendFileSync(this.fifoHost, `${Math.floor(cols)} ${Math.floor(rows)}\n`);
		} catch (err) {
			log.warn("pty_resize_failed", { id: this.id, error: String(err) });
		}
	}

	kill(): void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		if (this.exited) return;
		this.handle?.closeStdin?.();
		const handle = this.handle;
		setTimeout(() => handle?.kill(), 1_500);
	}
}

/** Sessions by terminal id. */
export class PtyRegistry {
	private readonly sessions = new Map<string, PtySession>();

	get(id: string): PtySession | undefined {
		return this.sessions.get(id);
	}

	open(id: string, driver: BoxDriver, spec: BoxSpec, cwd: string, cols: number, rows: number, onExit: () => void): PtySession {
		const existing = this.sessions.get(id);
		if (existing && !existing.exited) return existing;
		const session = new PtySession(id, driver, spec, cwd);
		session.onExit = () => {
			if (this.sessions.get(id) === session) this.sessions.delete(id);
			onExit();
		};
		this.sessions.set(id, session);
		session.start(cols, rows);
		return session;
	}

	close(id: string): void {
		this.sessions.get(id)?.kill();
		this.sessions.delete(id);
	}

	closeAll(): void {
		for (const [id] of this.sessions) this.close(id);
	}
}

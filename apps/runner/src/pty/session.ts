import { join, posix } from "node:path";
import type { PtyServerChunk } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, type ExecHandle, runInBox } from "../box/driver.ts";
import { log } from "../log.ts";

const SCROLLBACK_BYTES = 256 * 1024;
const IDLE_REAP_MS = 5 * 60_000;

export type Listener = (chunk: PtyServerChunk) => void;

/** What the registry and the streams need of a shell: a box's, or one in an app's container. */
export interface Pty {
	exited: boolean;
	exitCode: number | null;
	onExit?: () => void;
	attach(listener: Listener): () => void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
	kill(): void;
}

/**
 * One shell on a pseudo-terminal inside a box. It outlives any single
 * viewer: a browser can detach (reload, network drop) and reattach to the
 * same shell with its recent output replayed. With nobody attached for five
 * minutes it is closed.
 */
export class PtySession implements Pty {
	private handle: ExecHandle | null = null;
	private readonly listeners = new Set<Listener>();
	private scrollback: Buffer[] = [];
	private scrollbackSize = 0;
	private reapTimer: ReturnType<typeof setTimeout> | null = null;
	/** Where the box-side relay listens for "COLS ROWS" lines. A path inside the box: the host never opens it. */
	private readonly fifoBox: string;
	private pendingSize: { cols: number; rows: number } | null = null;
	private resizing = false;
	exited = false;
	exitCode: number | null = null;
	onExit?: () => void;

	constructor(
		readonly id: string,
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		private readonly cwd: string,
		/** What the prompt calls the person and the machine, instead of the POSIX account and the container's id. */
		private readonly label?: { user: string; host: string },
		/** More environment for the shell: the box session the `yard` command uses. */
		private readonly extraEnv: Record<string, string> = {},
	) {
		// In a Docker box the FIFO lives on the box's own tmpfs. On the run directory it would sit on a mount shared
		// with the host, and a FIFO shared between a macOS host and the Linux VM never connects its two ends.
		this.fifoBox = driver.name === "docker" ? `/tmp/yard-pty-${id}.fifo` : join(driver.runPath(spec), `pty-${id}.fifo`);
	}

	start(cols: number, rows: number, command: string[] = ["bash", "-l"]): void {
		const prompt = this.spec.container ? `~/${this.spec.container}` : "~/workspace";
		this.handle = this.driver.exec(this.spec, ["python3", posix.join(this.driver.toolsDir, "yard-pty.py"), "--", ...command], {
			cwd: this.driver.boxPath(this.spec, this.cwd),
			interactive: true,
			env: {
				...this.extraEnv,
				TERM: "xterm-256color",
				YARD_PTY_COLS: String(cols),
				YARD_PTY_ROWS: String(rows),
				YARD_PTY_RESIZE_FIFO: this.fifoBox,
				// The design's prompt: `~/workspace $` and `~/<container> $`.
				PS1: `${prompt} \\$ `,
				// A login shell's profile sets its own `user@host` prompt after reading the environment. Setting PS1
				// again before every prompt is what survives that; the names are checked against a strict pattern
				// by the protocol, so nothing in them can be read as shell.
				PROMPT_COMMAND: this.label ? `PS1='\\[\\e[32m\\]${this.label.user}@${this.label.host}\\[\\e[0m\\]:\\[\\e[34m\\]\\w\\[\\e[0m\\]\\$ '` : "",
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

	/**
	 * Tells the relay the terminal's new size. The line is written from inside
	 * the box, by a short command of its own: opening a FIFO from the runner
	 * process blocks until the other end is there, and a block in this process
	 * stops everything, the link to the API included.
	 */
	resize(cols: number, rows: number): void {
		if (this.exited) return;
		this.pendingSize = { cols: Math.floor(cols), rows: Math.floor(rows) };
		if (!this.resizing) void this.flushResize();
	}

	private async flushResize(): Promise<void> {
		this.resizing = true;
		try {
			while (this.pendingSize && !this.exited) {
				const { cols, rows } = this.pendingSize;
				this.pendingSize = null;
				// The relay holds the FIFO open for reading and writing, so this write returns at once; the test and the
				// timeout cover a relay that has not created it yet or has gone.
				const res = await runInBox(this.driver, this.spec, ["sh", "-c", '[ -p "$1" ] && printf "%s %s\\n" "$2" "$3" > "$1"', "sh", this.fifoBox, String(cols), String(rows)], { timeoutMs: 5_000 });
				if (res.code !== 0 && !this.exited) log.warn("pty_resize_failed", { id: this.id, code: res.code, stderr: res.stderr.trim().slice(0, 200) });
			}
		} catch (err) {
			log.warn("pty_resize_failed", { id: this.id, error: String(err) });
		} finally {
			this.resizing = false;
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
	private readonly sessions = new Map<string, Pty>();

	get(id: string): Pty | undefined {
		return this.sessions.get(id);
	}

	open(id: string, driver: BoxDriver, spec: BoxSpec, cwd: string, cols: number, rows: number, onExit: () => void, label?: { user: string; host: string }, env?: Record<string, string>): PtySession {
		const existing = this.sessions.get(id);
		if (existing && !existing.exited) return existing as PtySession;
		const session = new PtySession(id, driver, spec, cwd, label, env);
		session.onExit = () => {
			if (this.sessions.get(id) === session) this.sessions.delete(id);
			onExit();
		};
		this.sessions.set(id, session);
		session.start(cols, rows);
		return session;
	}

	/** A shell that is not in a box (an app's container): `make` starts it, once, for this id. */
	openWith(id: string, make: () => Pty, onExit: () => void): Pty {
		const existing = this.sessions.get(id);
		if (existing && !existing.exited) return existing;
		const session = make();
		session.onExit = () => {
			if (this.sessions.get(id) === session) this.sessions.delete(id);
			onExit();
		};
		this.sessions.set(id, session);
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

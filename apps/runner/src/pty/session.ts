import { posix } from "node:path";
import type { PtyServerChunk } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { log } from "../log.ts";
import { PtyOutput, PtyResizer, resizeFifo } from "./relay.ts";

const IDLE_REAP_MS = 5 * 60_000;

/** The folder a new shell starts in (`pty.open`'s `cwd`), relative to the box's working folder. */
export const PTY_CD_ENV = "YARD_PTY_CD";
/**
 * Changes into that folder inside the box, then starts the login shell. The folder is read from the environment,
 * never put in the script; one that is not there (a worktree removed since) leaves the shell where it is.
 */
export const PTY_CD_SHELL = ["bash", "-c", 'cd -- "$YARD_PTY_CD" 2>/dev/null; unset YARD_PTY_CD; exec bash -l'];

export type Listener = (chunk: PtyServerChunk) => void;

/** What the registry and the streams need of a shell: a box's, or one in an app's container. */
export interface Pty {
	exited: boolean;
	exitCode: number | null;
	onExit?: () => void;
	attach(listener: Listener): () => void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
	/** `tree`: also every process the shell started, wherever it went (`nohup`, `setsid`, a tmux server). */
	kill(options?: { tree?: boolean }): void;
}

/**
 * Kills every process in the box whose environment carries `YARD_PTY_ID=<id>`: what a shell started inherits it, also
 * past `setsid` and `nohup`, which leave the shell's process group. The id is an argument, never part of the script.
 * Without `/proc` (a runner that is not Linux) it finds nothing.
 */
const KILL_TREE = 'for d in /proc/[0-9]*; do if tr "\\0" "\\n" < "$d/environ" 2>/dev/null | grep -qxF "YARD_PTY_ID=$1"; then kill -KILL "${d#/proc/}" 2>/dev/null; fi; done; exit 0';

/**
 * One shell on a pseudo-terminal inside a box. It outlives any single
 * viewer: a browser can detach (reload, network drop) and reattach to the
 * same shell with its recent output replayed. With nobody attached for five
 * minutes it is closed.
 */
export class PtySession implements Pty {
	private handle: ExecHandle | null = null;
	private readonly output = new PtyOutput();
	private reapTimer: ReturnType<typeof setTimeout> | null = null;
	/** Where the box-side relay listens for "COLS ROWS" lines. A path inside the box: the host never opens it. */
	private readonly fifoBox: string;
	private readonly resizer: PtyResizer;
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
		this.fifoBox = resizeFifo(driver, spec, id);
		this.resizer = new PtyResizer(driver, spec, this.fifoBox, id, () => !this.exited);
	}

	start(cols: number, rows: number, command: string[] = this.extraEnv[PTY_CD_ENV] ? PTY_CD_SHELL : ["bash", "-l"]): void {
		const prompt = this.spec.container ? `~/${this.spec.container}` : "~/workspace";
		this.handle = this.driver.exec(this.spec, ["python3", posix.join(this.driver.toolsDir, "yard-pty.py"), "--", ...command], {
			cwd: this.driver.boxPath(this.spec, this.cwd),
			interactive: true,
			env: {
				...this.extraEnv,
				// Inherited by everything the shell starts: ending the terminal ends all of it (`kill({ tree: true })`).
				YARD_PTY_ID: this.id,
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
				this.output.push(Buffer.from(value));
			}
		} catch (err) {
			log.warn("pty_pump_failed", { id: this.id, error: String(err) });
		}
	}

	private emit(chunk: PtyServerChunk): void {
		this.output.emit(chunk);
	}

	/** Subscribes a viewer and replays recent output to it. Returns the detach function. */
	attach(listener: Listener): () => void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		this.reapTimer = null;
		const detach = this.output.attach(listener, this.exited ? { type: "system", message: `process exited (${this.exitCode})` } : undefined);
		return () => {
			detach();
			if (this.output.viewers === 0) this.armReaper();
		};
	}

	private armReaper(): void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		this.reapTimer = setTimeout(() => {
			if (this.output.viewers === 0) this.kill();
		}, IDLE_REAP_MS);
	}

	write(data: string): void {
		if (!this.exited) this.handle?.write?.(data);
	}

	/** Tells the relay the terminal's new size (see `PtyResizer`). */
	resize(cols: number, rows: number): void {
		this.resizer.resize(cols, rows);
	}

	kill(options: { tree?: boolean } = {}): void {
		if (this.reapTimer) clearTimeout(this.reapTimer);
		// Ended on purpose (closed, or its person lost access): what it left running in the background goes too, with
		// the token and session it inherited. Left alone by the idle reaper, as a closed browser tab leaves a `nohup` job.
		if (options.tree) void this.killTree();
		if (this.exited) return;
		this.handle?.closeStdin?.();
		const handle = this.handle;
		setTimeout(() => handle?.kill(), 1_500);
	}

	private async killTree(): Promise<void> {
		try {
			const handle = this.driver.exec(this.spec, ["sh", "-c", KILL_TREE, "sh", this.id]);
			await handle.exited;
		} catch (err) {
			log.warn("pty_kill_tree_failed", { id: this.id, error: String(err) });
		}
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

	/** Ends a terminal on purpose: the shell and every process it started. */
	close(id: string): void {
		this.sessions.get(id)?.kill({ tree: true });
		this.sessions.delete(id);
	}

	closeAll(): void {
		for (const [id, session] of this.sessions) {
			session.kill();
			this.sessions.delete(id);
		}
	}
}

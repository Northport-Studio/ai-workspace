import type { Listener, Pty } from "../../pty/session.ts";
import { PtyOutput } from "../../pty/relay.ts";

/** The terminal id a sign-in's CLI has among the runner's terminals. Never a shell: `pty.open` only attaches to it. */
export const loginTerminalId = (loginId: string) => `login-${loginId}`;

/** What a sign-in driver hands its terminal: how to reach the CLI. */
export interface LoginTerminalIo {
	/** Bytes to the CLI's terminal, as typed. */
	write(data: string): void;
	resize(cols: number, rows: number): void;
	/** The person typed for the first time: the driver stops answering the CLI for them. */
	onManual(): void;
}

/**
 * A sign-in's CLI as a terminal a person can open (`login-<loginId>` in the runner's `PtyRegistry`). The driver keeps
 * reading the same output; the first key the person types switches the driver to manual. It lives exactly as long as
 * the attempt: no idle reaping, and a viewer's "close" only detaches them.
 *
 * Until the driver has read what it needs at the CLI's own very wide terminal (the sign-in URL, which must not wrap),
 * a viewer's size is only remembered; `followViewer` applies it from then on.
 */
export class LoginTerminal implements Pty {
	exited = false;
	exitCode: number | null = null;
	onExit?: () => void;
	manual = false;

	private readonly output = new PtyOutput();
	private following = false;
	private size: { cols: number; rows: number } | null = null;
	private ended: string | null = null;

	constructor(private readonly io: LoginTerminalIo) {}

	/** Output from the CLI. */
	push(bytes: Uint8Array): void {
		if (!this.exited) this.output.push(Buffer.from(bytes));
	}

	attach(listener: Listener): () => void {
		return this.output.attach(listener, this.ended ? { type: "system", message: this.ended } : undefined);
	}

	write(data: string): void {
		if (this.exited || !data) return;
		if (!this.manual) {
			this.manual = true;
			this.io.onManual();
		}
		this.io.write(data);
	}

	resize(cols: number, rows: number): void {
		if (this.exited) return;
		this.size = { cols, rows };
		if (this.following) this.io.resize(cols, rows);
	}

	/** The driver no longer needs the wide terminal: the viewer's size applies. */
	followViewer(): void {
		if (this.following) return;
		this.following = true;
		if (this.size && !this.exited) this.io.resize(this.size.cols, this.size.rows);
	}

	/** The attempt is over: viewers are told and let go. The CLI itself is the driver's to stop. */
	end(message = "The sign-in ended."): void {
		if (this.exited) return;
		this.exited = true;
		this.exitCode = 0;
		this.ended = message;
		this.output.emit({ type: "system", message });
		this.onExit?.();
	}

	kill(): void {
		this.end();
	}
}

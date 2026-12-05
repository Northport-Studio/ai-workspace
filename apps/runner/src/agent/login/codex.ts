/**
 * Codex sign-in by device code: `codex login --device-auth` prints a URL and
 * a short code; the person enters the code on that page. Nothing is pasted
 * back into the CLI — it finishes on its own and writes `auth.json`.
 *
 * It runs on a pseudo-terminal (`yard-pty.py`) so the person can open it as a
 * terminal (`LoginTerminal`) and type in it. Their first key switches the
 * driver to manual: it no longer gives up when no device code shows; reading
 * the URL and code and watching for `auth.json` go on.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PtyResizer, resizeFifo } from "../../pty/relay.ts";
import { type LoginContext, type LoginDriver, pump, stripAnsi } from "./driver.ts";
import { loginTerminalId } from "./terminal.ts";

const URL_RE = /https?:\/\/[^\s'"`<>]+/;
const CODE_RE = /\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/;

export function startCodexLogin(ctx: LoginContext, command = ["codex", "login", "--device-auth"]): LoginDriver {
	return startDeviceLogin(ctx, { name: "codex", command, env: { CODEX_HOME: ctx.credsBoxDir }, credentialFile: "auth.json" });
}

/** A CLI that prints a URL and a code, then writes `credentialFile` in its config directory when the person approves. */
export function startDeviceLogin(ctx: LoginContext, cli: { name: string; command: string[]; env: Record<string, string>; credentialFile: string }): LoginDriver {
	const { command } = cli;
	const t = (ms: number) => ms * ctx.timeScale;
	const fifo = resizeFifo(ctx.driver, ctx.spec, loginTerminalId(ctx.id));
	// Wide until the URL and code are read, so neither wraps; then the person's terminal size applies.
	const handle = ctx.driver.exec(ctx.spec, ["python3", join(ctx.driver.toolsDir, "yard-pty.py"), "--", ...command], {
		interactive: true,
		env: { ...cli.env, TERM: "xterm-256color", NO_COLOR: "1", YARD_PTY_COLS: "500", YARD_PTY_ROWS: "50", YARD_PTY_RESIZE_FIFO: fifo },
	});
	let done = false;
	let announced = false;
	let manual = false;
	const resizer = new PtyResizer(ctx.driver, ctx.spec, fifo, loginTerminalId(ctx.id), () => !done);
	const terminal = ctx.terminal({
		write: (data) => handle.write?.(data),
		resize: (cols, rows) => resizer.resize(cols, rows),
		onManual: () => {
			manual = true;
		},
	});
	const stop = () => {
		// Hanging up the terminal ends the CLI; the kill is for one that does not go.
		handle.closeStdin?.();
		setTimeout(() => handle.kill(), 500);
	};
	let buf = "";
	const timers: ReturnType<typeof setTimeout>[] = [];

	const end = (result: { ok: true } | { ok: false; message: string }) => {
		if (done) return;
		done = true;
		for (const timer of timers) clearTimeout(timer);
		clearInterval(poll);
		stop();
		ctx.finish(result);
	};

	const poll = setInterval(() => {
		if (existsSync(join(ctx.credsHostDir, cli.credentialFile)) || existsSync(join(ctx.credsHostDir, ".credentials.json"))) end({ ok: true });
	}, 1_000 * Math.min(1, ctx.timeScale * 10));

	const onData = (chunk: string) => {
		buf += stripAnsi(chunk);
		if (announced) return;
		const url = buf.match(URL_RE)?.[0]?.replace(/[.,;:)\]]+$/, "");
		const code = buf.match(CODE_RE)?.[1];
		if (url && code) {
			announced = true;
			terminal.followViewer();
			ctx.emit({ type: "device", url, userCode: code });
		}
	};
	void pump(handle.stdout, onData, (bytes) => terminal.push(bytes));
	void pump(handle.stderr, onData, (bytes) => terminal.push(bytes));

	timers.push(
		setTimeout(() => {
			if (!announced && !manual) end({ ok: false, message: `The CLI did not print a device code. Is ${cli.name} installed in the box image?` });
		}, t(10_000) + 3_000),
	);
	timers.push(setTimeout(() => end({ ok: false, message: "The device code expired. Start again." }), t(10 * 60_000)));
	void handle.exited.then((code) => {
		setTimeout(() => {
			if (!done) end(code === 0 && existsSync(join(ctx.credsHostDir, cli.credentialFile)) ? { ok: true } : { ok: false, message: `${cli.name} login exited before the sign-in completed.` });
		}, 1_200);
	});

	return {
		// Device flow: there is nothing to paste; the code is entered on the provider's page.
		submitCode() {},
		kill() {
			if (done) return;
			done = true;
			for (const timer of timers) clearTimeout(timer);
			clearInterval(poll);
			stop();
		},
	};
}

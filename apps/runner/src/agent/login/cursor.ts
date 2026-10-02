/**
 * Cursor CLI sign-in: `cursor-agent login` prints a URL and waits while the
 * person signs in on that page; it then exits by itself. With the browser
 * suppressed it only prints the URL. Its credentials are whatever it wrote
 * under the config directory.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { type LoginContext, type LoginDriver, pump, stripAnsi } from "./driver.ts";

const URL_RE = /https:\/\/[^\s\x1b\r\n"'<>]+/g;

export function startCursorLogin(ctx: LoginContext, command = ["cursor-agent", "login"]): LoginDriver {
	const t = (ms: number) => ms * ctx.timeScale;
	const handle = ctx.driver.exec(ctx.spec, ["python3", join(ctx.driver.toolsDir, "horus-pty.py"), "--", ...command], {
		interactive: true,
		env: { XDG_CONFIG_HOME: ctx.credsBoxDir, CURSOR_CONFIG_DIR: `${ctx.credsBoxDir}/cursor`, NO_OPEN_BROWSER: "1", BROWSER: "true", HORUS_PTY_COLS: "500", HORUS_PTY_ROWS: "50" },
	});
	let done = false;
	let announced = false;
	let buf = "";
	const timers: ReturnType<typeof setTimeout>[] = [];
	const wroteSomething = () => {
		try {
			return readdirSync(ctx.credsHostDir).length > 0;
		} catch {
			return false;
		}
	};
	const end = (result: { ok: true } | { ok: false; message: string }) => {
		if (done) return;
		done = true;
		for (const timer of timers) clearTimeout(timer);
		handle.kill();
		ctx.finish(result);
	};
	const onData = (chunk: string) => {
		buf += stripAnsi(chunk);
		if (announced) return;
		const url = (buf.match(URL_RE) ?? []).find((u) => u.includes("cursor.com") || u.includes("cursor.sh"));
		if (url) {
			announced = true;
			ctx.emit({ type: "url", url });
		}
	};
	void pump(handle.stdout, onData);
	void pump(handle.stderr, onData);
	timers.push(
		setTimeout(() => {
			if (!announced) end({ ok: false, message: "The CLI did not print a sign-in URL. Is cursor-agent installed in the box image?" });
		}, t(15_000) + 3_000),
	);
	timers.push(setTimeout(() => end({ ok: false, message: "The sign-in did not complete in time. Start again." }), t(10 * 60_000)));
	void handle.exited.then((code) => end(code === 0 && wroteSomething() ? { ok: true } : { ok: false, message: "cursor-agent login exited before the sign-in completed." }));

	return {
		// The page completes the sign-in; nothing is pasted back.
		submitCode() {},
		kill() {
			if (done) return;
			done = true;
			for (const timer of timers) clearTimeout(timer);
			handle.kill();
		},
	};
}

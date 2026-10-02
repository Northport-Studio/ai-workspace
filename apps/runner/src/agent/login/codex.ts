/**
 * Codex sign-in by device code: `codex login --device-auth` prints a URL and
 * a short code; the person enters the code on that page. Nothing is pasted
 * back into the CLI — it finishes on its own and writes `auth.json`.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type LoginContext, type LoginDriver, pump, stripAnsi } from "./driver.ts";

const URL_RE = /https?:\/\/[^\s'"`<>]+/;
const CODE_RE = /\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/;

export function startCodexLogin(ctx: LoginContext, command = ["codex", "login", "--device-auth"]): LoginDriver {
	const t = (ms: number) => ms * ctx.timeScale;
	const handle = ctx.driver.exec(ctx.spec, command, { env: { CODEX_HOME: ctx.credsBoxDir, TERM: "dumb", NO_COLOR: "1" } });
	let done = false;
	let announced = false;
	let buf = "";
	const timers: ReturnType<typeof setTimeout>[] = [];

	const end = (result: { ok: true } | { ok: false; message: string }) => {
		if (done) return;
		done = true;
		for (const timer of timers) clearTimeout(timer);
		clearInterval(poll);
		handle.kill();
		ctx.finish(result);
	};

	const poll = setInterval(() => {
		if (existsSync(join(ctx.credsHostDir, "auth.json")) || existsSync(join(ctx.credsHostDir, ".credentials.json"))) end({ ok: true });
	}, 1_000 * Math.min(1, ctx.timeScale * 10));

	const onData = (chunk: string) => {
		buf += stripAnsi(chunk);
		if (announced) return;
		const url = buf.match(URL_RE)?.[0]?.replace(/[.,;:)\]]+$/, "");
		const code = buf.match(CODE_RE)?.[1];
		if (url && code) {
			announced = true;
			ctx.emit({ type: "device", url, userCode: code });
		}
	};
	void pump(handle.stdout, onData);
	void pump(handle.stderr, onData);

	timers.push(
		setTimeout(() => {
			if (!announced) end({ ok: false, message: "The CLI did not print a device code. Is codex installed in the box image?" });
		}, t(10_000) + 3_000),
	);
	timers.push(setTimeout(() => end({ ok: false, message: "The device code expired. Start again." }), t(10 * 60_000)));
	void handle.exited.then((code) => {
		setTimeout(() => {
			if (!done) end(code === 0 && existsSync(join(ctx.credsHostDir, "auth.json")) ? { ok: true } : { ok: false, message: "codex login exited before the sign-in completed." });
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
			handle.kill();
		},
	};
}

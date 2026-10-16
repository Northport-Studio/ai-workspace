/**
 * Headless Claude Code sign-in.
 *
 * `claude` is started on a real (very wide) pseudo-terminal inside a box.
 * On first launch it prints an OAuth URL; the person opens it, authorises,
 * and pastes the code back, which is typed into the terminal here. The
 * first-run wizard screens before and after are answered automatically.
 *
 * The timings and patterns below are deliberate and were tuned against the
 * real CLI; they are kept as they were:
 *  - Claude's TUI redraws constantly, so "wait until output goes quiet" never
 *    fires on its own. Wizard prompts are therefore also polled every 600 ms.
 *  - If no URL shows within 12 s of first output, the CLI went straight to
 *    its prompt: it is already signed in.
 *  - "Login successful. Press Enter…" and the terms screen are drawn with
 *    cursor positioning, so their text cannot be matched reliably. Two blind
 *    Enters at 15 s and 18 s, then `/exit` at 23 s, get past them.
 *  - Success is the credentials file appearing, checked every 250 ms; a
 *    90 s kill is the last resort.
 *
 * The person can open the same terminal (`LoginTerminal`) and drive it by
 * hand. Their first key switches the driver to manual: no more wizard
 * answers, blind Enters or timeouts (the API's own limit on the sign-in
 * still applies). Reading the URL and watching for the credentials file go
 * on as before.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PtyResizer, resizeFifo } from "../../pty/relay.ts";
import { type LoginContext, type LoginDriver, pump, stripAnsi } from "./driver.ts";
import { loginTerminalId } from "./terminal.ts";

const URL_RE = /https:\/\/[^\s\x1b\r\n"'<>]+/g;

export function findAuthUrl(text: string): string | null {
	const urls = text.match(URL_RE) ?? [];
	return urls.find((u) => (u.includes("claude.ai") || u.includes("claude.com") || u.includes("anthropic.com")) && /auth|login|oauth|sso/i.test(u)) ?? null;
}

// Replies use \r: that is Enter on a terminal. Each prompt is answered at most once.
const SETUP_STEPS = [
	{ label: "theme", re: /theme|color/i, reply: "\r" },
	// Login method picker: "Anthropic Console account" vs Bedrock / Foundry / Vertex
	{ label: "login-method", re: /AnthropicConsole|Bedrock|Foundry|VertexAI/i, reply: "\r" },
	{ label: "login-success", re: /Press.*Enter.*continue|Login successful/i, reply: "\r" },
	{ label: "terms", re: /terms|accept|agree/i, reply: "y\r" },
	{ label: "update", re: /auto.*update|update.*auto/i, reply: "\r" },
	{ label: "shell", re: /shell.*integrat/i, reply: "\r" },
	{ label: "yn-yes", re: /\[Y\/n\]/, reply: "\r" },
	{ label: "yn-no", re: /\[y\/N\]/, reply: "y\r" },
	{ label: "parens", re: /\(y\/n\)/i, reply: "y\r" },
];

export interface ClaudeLoginOptions {
	/** Command run on the terminal. */
	command: string[];
	env: Record<string, string>;
	/** File (relative to the credential directory) whose appearance means "signed in". */
	credentialFile: string;
}

type State = "init" | "has_url" | "sent_code" | "done";

export function startClaudeLogin(ctx: LoginContext, options: ClaudeLoginOptions): LoginDriver {
	const t = (ms: number) => ms * ctx.timeScale;
	const fifo = resizeFifo(ctx.driver, ctx.spec, loginTerminalId(ctx.id));
	const handle = ctx.driver.exec(ctx.spec, ["python3", join(ctx.driver.toolsDir, "yard-pty.py"), "--", ...options.command], {
		interactive: true,
		// Very wide, so long URLs are never wrapped across lines (until the URL is read: then the person's terminal size applies).
		env: { ...options.env, YARD_PTY_COLS: "500", YARD_PTY_ROWS: "50", TERM: "xterm-256color", YARD_PTY_RESIZE_FIFO: fifo },
	});

	let state: State = "init";
	/** The person typed in the terminal: they answer the CLI from now on. */
	let manual = false;
	const resizer = new PtyResizer(ctx.driver, ctx.spec, fifo, loginTerminalId(ctx.id), () => state !== "done");
	const terminal = ctx.terminal({
		write: (data) => handle.write?.(data),
		resize: (cols, rows) => resizer.resize(cols, rows),
		onManual: () => {
			manual = true;
		},
	});
	let buf = "";
	const responded = new Set<string>();
	const timers: ReturnType<typeof setTimeout>[] = [];
	const intervals: ReturnType<typeof setInterval>[] = [];
	let quiesce: ReturnType<typeof setTimeout> | null = null;
	let replCheck: ReturnType<typeof setTimeout> | null = null;
	let initPoll: ReturnType<typeof setInterval> | null = null;
	const credentialPath = join(ctx.credsHostDir, options.credentialFile);

	const write = (data: string) => handle.write?.(data);
	const cleanup = () => {
		for (const timer of timers) clearTimeout(timer);
		for (const interval of intervals) clearInterval(interval);
		if (quiesce) clearTimeout(quiesce);
		if (replCheck) clearTimeout(replCheck);
		if (initPoll) clearInterval(initPoll);
	};
	const end = (result: { ok: true } | { ok: false; message: string }) => {
		if (state === "done") return;
		state = "done";
		cleanup();
		handle.closeStdin?.();
		setTimeout(() => handle.kill(), 500);
		ctx.finish(result);
	};

	// Whatever screen the CLI is on, the credentials file is the truth.
	intervals.push(
		setInterval(() => {
			if (state !== "done" && existsSync(credentialPath)) end({ ok: true });
		}, 250),
	);

	const answerWizard = (window: string): boolean => {
		if (manual) return false;
		for (const { label, re, reply } of SETUP_STEPS) {
			if (re.test(window) && !responded.has(label)) {
				responded.add(label);
				buf = buf.slice(-200);
				write(reply);
				return true;
			}
		}
		return false;
	};

	const armQuiesce = () => {
		if (quiesce) clearTimeout(quiesce);
		quiesce = setTimeout(() => {
			if (state === "sent_code" && answerWizard(buf.slice(-1000))) armQuiesce();
		}, t(400));
	};

	const onData = (chunk: string) => {
		buf += stripAnsi(chunk);
		if (state === "init") {
			const url = findAuthUrl(buf);
			if (url) {
				if (replCheck) clearTimeout(replCheck);
				if (initPoll) clearInterval(initPoll);
				state = "has_url";
				terminal.followViewer();
				ctx.emit({ type: "url", url });
				return;
			}
			if (!initPoll) {
				initPoll = setInterval(() => {
					if (state === "init") answerWizard(buf.slice(-2000));
				}, t(600));
				replCheck = setTimeout(() => {
					if (state !== "init" || manual) return;
					// Already signed in: with an empty credential directory that should not happen, so report it plainly.
					end(existsSync(credentialPath) ? { ok: true } : { ok: false, message: "The CLI started without asking to sign in and left no credentials." });
				}, t(12_000));
			}
		} else if (state === "sent_code") {
			armQuiesce();
		}
	};

	void pump(handle.stdout, onData, (bytes) => terminal.push(bytes));
	void pump(handle.stderr, onData, (bytes) => terminal.push(bytes));
	timers.push(
		setTimeout(() => {
			if (state === "init" && !manual) end({ ok: false, message: "Timed out waiting for the sign-in URL. Is the CLI installed in the box image?" });
		}, t(15_000) + 5_000),
	);

	void handle.exited.then(() => {
		if (state === "done") return;
		// Give the credential poll one more chance before calling it a failure.
		setTimeout(() => {
			if (state === "done") return;
			end(existsSync(credentialPath) ? { ok: true } : { ok: false, message: state === "init" ? "The CLI exited without printing a sign-in URL." : "The CLI exited before the sign-in completed. Check the code and try again." });
		}, 300);
	});

	return {
		submitCode(code: string) {
			if (state !== "has_url" && state !== "sent_code") return;
			const first = state === "has_url";
			state = "sent_code";
			ctx.emit({ type: "verifying" });
			write(`${code.trim()}\r`);
			armQuiesce();
			if (!first) return;
			intervals.push(
				setInterval(() => {
					if (state === "sent_code") answerWizard(buf.slice(-5000));
				}, t(600)),
			);
			timers.push(setTimeout(() => state === "sent_code" && !manual && write("\r"), t(15_000)));
			timers.push(setTimeout(() => state === "sent_code" && !manual && write("\r"), t(18_000)));
			timers.push(setTimeout(() => state === "sent_code" && !manual && write("/exit\r"), t(23_000)));
			timers.push(setTimeout(() => !manual && end({ ok: false, message: "The sign-in did not complete in time. Try again." }), t(90_000)));
		},
		kill() {
			if (state === "done") return;
			state = "done";
			cleanup();
			handle.kill();
		},
	};
}

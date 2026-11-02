import { join, posix } from "node:path";
import { AGENT_CATALOG, type AgentLoginEvent, type AgentModelInfo, type AgentProvider } from "@yard/shared/contract";
import { runInBox, type BoxDriver, type BoxSpec } from "../../box/driver.ts";
import { log } from "../../log.ts";
import type { PtyRegistry } from "../../pty/session.ts";
import { ADAPTERS } from "../adapters/index.ts";
import { TurnCredentials } from "../creds.ts";
import { startClaudeLogin } from "./claude.ts";
import { startCodexLogin } from "./codex.ts";
import { startCursorLogin } from "./cursor.ts";
import type { LoginContext, LoginDriver } from "./driver.ts";
import { startGrokLogin } from "./grok.ts";
import { readLoginIdentity } from "./identity.ts";
import { LoginTerminal, loginTerminalId } from "./terminal.ts";

export interface LoginDeps {
	driver: BoxDriver;
	/** The sandbox logins run in: a box that belongs to no workspace. */
	sandbox(): Promise<BoxSpec>;
	chown(path: string): void;
	enableFake: boolean;
	timeScale?: number;
	/** How long an attempt waits for the API to come back after its stream went away. */
	detachedGraceMs?: number;
	/** The runner's terminals: each attempt's CLI is one of them (`login-<loginId>`) while it runs. */
	ptys?: PtyRegistry;
}

/** Where an attempt's events go: the stream the API has open on it. */
export interface LoginSink {
	emit(event: AgentLoginEvent): void;
	end(): void;
}

/** A link blip (laptop sleep, reconnect) is far shorter than this; the API gives up sooner. */
const DETACHED_GRACE_MS = 5 * 60_000;

interface Attempt {
	driver: LoginDriver | null;
	sink: LoginSink | null;
	/** What the attempt said while no stream was attached, repeated to the next one. */
	missed: AgentLoginEvent[];
	/** The last thing the page should show (the URL, or the device code), repeated to a stream that attaches later. */
	shown: AgentLoginEvent | null;
	/** The CLI is done: no more events from it. */
	finished: boolean;
	/** Its last event (authorized or error) is out or waiting in `missed`: only handing it over is left. */
	done: boolean;
	ended: boolean;
	lastCode: string | null;
	grace: ReturnType<typeof setTimeout> | null;
	creds: TurnCredentials;
	/** The CLI as a terminal the person can open; typing in it hands the CLI to them. */
	terminal: LoginTerminal | null;
	/** The person typed in it: the driver no longer answers the CLI for them. */
	manual: boolean;
}

/**
 * Signs agent CLIs in. Each attempt gets its own empty credential directory
 * inside a sandbox box; on success the directory is packed up and handed to
 * the API, and removed here. Nothing about a person's agent account stays on
 * the runner.
 *
 * An attempt is not tied to the stream that started it: when the link drops
 * (the laptop slept, the network blinked) the CLI keeps waiting for its code,
 * and the API attaches again once the runner is back (`attach`). Only a
 * `cancel`, the CLI ending, or a long silence ends it.
 */
export class LoginManager {
	private readonly attempts = new Map<string, Attempt>();

	constructor(private readonly deps: LoginDeps) {}

	private send(attempt: Attempt, event: AgentLoginEvent): void {
		if (event.type === "url" || event.type === "device") attempt.shown = event;
		if (attempt.sink) attempt.sink.emit(event);
		else attempt.missed.push(event);
	}

	/** The CLI is done: its terminal goes, and anyone watching it is told. */
	private dropTerminal(loginId: string, attempt: Attempt): void {
		const terminal = attempt.terminal;
		if (!terminal) return;
		attempt.terminal = null;
		terminal.end();
		if (this.deps.ptys?.get(loginTerminalId(loginId)) === terminal) this.deps.ptys.close(loginTerminalId(loginId));
	}

	/** The attempt is over and its stream (if any) has everything: forget it. */
	private close(loginId: string, attempt: Attempt): void {
		if (attempt.ended) return;
		attempt.ended = true;
		this.dropTerminal(loginId, attempt);
		if (attempt.grace) clearTimeout(attempt.grace);
		attempt.creds.dispose();
		if (this.attempts.get(loginId) === attempt) this.attempts.delete(loginId);
		const sink = attempt.sink;
		attempt.sink = null;
		sink?.end();
	}

	/** The models the CLI offers the account just signed in, asked in the sandbox with its credentials; none when it cannot say. */
	private async modelsOf(provider: AgentProvider, spec: BoxSpec, credsBoxDir: string): Promise<AgentModelInfo[]> {
		const query = ADAPTERS[provider]?.models;
		if (!query || provider !== "codex") return [];
		try {
			const found = await runInBox(this.deps.driver, spec, query.argv, { env: { CODEX_HOME: credsBoxDir, NO_COLOR: "1" }, timeoutMs: 30_000, maxBytes: 4 * 1024 * 1024 });
			return found.code === 0 ? query.parse(found.stdout) : [];
		} catch (err) {
			log.warn("login_models_failed", { provider, error: String(err) });
			return [];
		}
	}

	async start(loginId: string, provider: AgentProvider, sink: LoginSink): Promise<void> {
		if (provider === "fake" && !this.deps.enableFake) {
			sink.emit({ type: "error", message: "The fake agent is not enabled on this runner." });
			return sink.end();
		}
		// API keys only: no sign-in of this CLI has been tried, and one person's must never end up serving another's turn.
		if (AGENT_CATALOG.find((a) => a.provider === provider)?.login === "none") {
			sink.emit({ type: "error", message: "This agent has no sign-in: add an API key." });
			return sink.end();
		}
		// The same id again is the API starting over: the old attempt goes.
		this.cancel(loginId);
		const spec = await this.deps.sandbox();
		const creds = new TurnCredentials(this.deps.driver, spec, `login-${loginId}`, this.deps.chown);
		await creds.materialize();
		const attempt: Attempt = { driver: null, sink, missed: [], shown: null, finished: false, done: false, ended: false, lastCode: null, grace: null, creds, terminal: null, manual: false };
		this.attempts.set(loginId, attempt);

		const ctx: LoginContext = {
			id: loginId,
			driver: this.deps.driver,
			spec,
			credsBoxDir: creds.boxDir,
			credsHostDir: join(spec.runDir, "creds", `login-${loginId}`),
			emit: (event) => {
				if (!attempt.finished) this.send(attempt, event);
			},
			timeScale: this.deps.timeScale ?? 1,
			terminal: (io) => {
				const terminal = new LoginTerminal({
					...io,
					onManual: () => {
						attempt.manual = true;
						log.info("login_manual", { loginId, provider });
						io.onManual();
					},
				});
				attempt.terminal = terminal;
				this.deps.ptys?.openWith(loginTerminalId(loginId), () => terminal, () => {});
				return terminal;
			},
			finish: (result) => {
				if (attempt.finished) return;
				attempt.finished = true;
				this.dropTerminal(loginId, attempt);
				void (async () => {
					try {
						if (!result.ok) return this.send(attempt, { type: "error", message: result.message });
						const collected = await creds.collect();
						if (!collected) return this.send(attempt, { type: "error", message: "Signed in, but the credentials could not be read back." });
						// What the CLI offers this account (Codex): the model picker then lists those, not a fixed guess.
						const models = await this.modelsOf(provider, spec, creds.boxDir);
						// Who it signed in as: the API refuses a sign-in again as another provider account.
						const identity = readLoginIdentity(provider, ctx.credsHostDir);
						this.send(attempt, { type: "authorized", bundle: collected.bundle, ...(models.length ? { models } : {}), ...(identity ? { identity } : {}) });
					} catch (err) {
						log.error("login_finish_failed", { loginId, error: String(err) });
						this.send(attempt, { type: "error", message: "The sign-in could not be completed." });
					} finally {
						creds.dispose();
						attempt.done = true;
						// Nobody is listening: the result waits (bounded by the grace) for the API to attach again.
						if (attempt.sink) this.close(loginId, attempt);
					}
				})();
			},
		};

		attempt.driver =
			provider === "claude"
				? startClaudeLogin(ctx, { command: ["claude"], env: { CLAUDE_CONFIG_DIR: creds.boxDir }, credentialFile: ".credentials.json" })
				: provider === "codex"
					? startCodexLogin(ctx)
					: provider === "cursor"
						? startCursorLogin(ctx)
						: provider === "grok"
							? startGrokLogin(ctx)
							: // The fake goes through the Claude driver on purpose: tests then exercise the real state machine.
							startClaudeLogin(ctx, { command: ["bun", posix.join(this.deps.driver.toolsDir, "fake-login.ts")], env: { FAKE_AGENT_CREDS: creds.boxDir }, credentialFile: "credentials.json" });
	}

	/**
	 * A new stream for an attempt whose old one went away. It is told what it missed (or, when nothing was missed,
	 * what is on the page), then follows the attempt. False when this runner does not have the attempt (it restarted,
	 * or the attempt ended and nobody came for its result in time).
	 */
	attach(loginId: string, sink: LoginSink): boolean {
		const attempt = this.attempts.get(loginId);
		if (!attempt || attempt.ended) return false;
		if (attempt.grace) clearTimeout(attempt.grace);
		attempt.grace = null;
		const previous = attempt.sink;
		attempt.sink = sink;
		previous?.end();
		const missed = attempt.missed.splice(0);
		if (!missed.some((e) => e.type === "url" || e.type === "device") && attempt.shown) sink.emit(attempt.shown);
		for (const event of missed) sink.emit(event);
		if (attempt.done) this.close(loginId, attempt);
		return true;
	}

	/** The stream went away without a cancel (the link dropped): the attempt keeps going and waits to be attached again. */
	detach(loginId: string, sink: LoginSink): void {
		const attempt = this.attempts.get(loginId);
		if (!attempt || attempt.sink !== sink) return;
		attempt.sink = null;
		if (attempt.grace) clearTimeout(attempt.grace);
		attempt.grace = setTimeout(() => {
			log.info("login_abandoned", { loginId, note: "the API did not come back for this sign-in" });
			this.cancel(loginId);
		}, this.deps.detachedGraceMs ?? DETACHED_GRACE_MS);
		attempt.grace.unref?.();
	}

	/** Types the code in. The same code again is ignored: the API repeats it on a new stream in case it was lost. */
	submitCode(loginId: string, code: string): void {
		const attempt = this.attempts.get(loginId);
		if (!attempt || attempt.lastCode === code) return;
		attempt.lastCode = code;
		attempt.driver?.submitCode(code);
	}

	/** Stops an attempt and removes whatever it had written. */
	cancel(loginId: string): void {
		const attempt = this.attempts.get(loginId);
		if (!attempt) return;
		attempt.finished = true;
		attempt.driver?.kill();
		this.close(loginId, attempt);
	}

	/** Attempts this runner has, for tests and diagnostics. */
	get size(): number {
		return this.attempts.size;
	}

	/** Each attempt and whether the person took its CLI over by typing in its terminal, for tests and diagnostics. */
	list(): { loginId: string; manual: boolean }[] {
		return [...this.attempts].map(([loginId, attempt]) => ({ loginId, manual: attempt.manual }));
	}

	stop(): void {
		for (const id of [...this.attempts.keys()]) this.cancel(id);
	}
}

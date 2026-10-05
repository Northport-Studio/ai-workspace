import type { AgentEvent } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { log, redact } from "../log.ts";
import { newParseState } from "./adapter.ts";
import { ADAPTERS } from "./adapters/index.ts";
import { TurnCredentials } from "./creds.ts";
import { gitToolingEnv } from "../git/tooling-env.ts";
import type { ReturnResult } from "./returns.ts";

export interface TurnDeps {
	driver: BoxDriver;
	chown(path: string): void;
	concurrency: number;
	enableFake: boolean;
	/** Hands refreshed credentials to the API for an account, acknowledged (see `CredentialReturns`). */
	returnCredentials?(accountId: string, from: string, bundle: string, turnId: string): Promise<ReturnResult>;
	/** How often a running turn looks for refreshed credentials. */
	credentialsCheckMs?: number;
	/** Answers the `yard` command in the box while a turn with a box session runs there. */
	boxCli?: { hold(spec: BoxSpec): () => void };
}

/** CLIs refresh their tokens as they start; a look every couple of seconds catches that long before the turn ends. */
const CREDENTIALS_CHECK_MS = 2_000;

/**
 * An agent CLI runs below the people using the same box: lower CPU priority and the lowest best-effort disk
 * priority, inherited by every build, test and search it starts, so terminals and dev servers stay responsive.
 * Raising one's own niceness needs no capability. The box image has both tools; directly on a machine (process
 * driver) each is used only where it exists.
 */
export function agentArgv(driver: Pick<BoxDriver, "name">, argv: string[]): string[] {
	const has = (tool: string) => driver.name === "docker" || !!Bun.which(tool);
	return [...(has("nice") ? ["nice", "-n", "10"] : []), ...(has("ionice") ? ["ionice", "-c", "2", "-n", "7"] : []), ...argv];
}

/** Exit 137 is SIGKILL: nearly always the box hitting its memory limit, or the box being stopped under the agent. */
const KILLED_MESSAGE = "The agent was killed (exit 137). Its box most likely ran out of memory or was stopped; try again, or raise the workspace's memory limit.";

interface Waiting {
	start(): void;
	position(): void;
}

/**
 * Runs agent turns inside boxes, a bounded number at a time. A turn that has
 * to wait is told its place in the queue. One turn = one CLI process: the
 * prompt goes to stdin, its output lines become `AgentEvent`s.
 */
export class TurnRunner {
	private running = 0;
	private readonly queue: Waiting[] = [];
	/** How many turns run at once: the runner's own setting until the API sends the one saved for this runner. */
	private limit: number;

	constructor(private readonly deps: TurnDeps) {
		this.limit = deps.concurrency;
	}

	get concurrency(): number {
		return Math.max(1, this.limit);
	}

	/** Changes how many turns run at once (null: back to the runner's own setting). Turns that now fit start; running ones are never stopped. */
	setConcurrency(limit: number | null): void {
		this.limit = limit ?? this.deps.concurrency;
		this.drain();
	}

	/** Starts waiting turns while there is room, and tells the rest their new place. */
	private drain(): void {
		let started = false;
		while (this.queue.length && this.running < this.concurrency) {
			this.running++;
			this.queue.shift()!.start();
			started = true;
		}
		if (started) for (const waiting of this.queue) waiting.position();
	}

	private release(): void {
		this.running--;
		this.drain();
	}

	/**
	 * Starts a turn. `emit` receives every event, ending with exactly one
	 * `done`. Returns the cancel function, and `startNow`, which takes a
	 * waiting turn out of the queue and runs it over the limit.
	 */
	run(spec: BoxSpec, cwd: string, params: AgentTurnParams, send: (event: AgentEvent) => void): { cancel(): void; startNow(): void } {
		const adapter = ADAPTERS[params.provider];
		// The GitHub token is in the agent's environment: should a command print it, it does not reach the chat.
		const secret = params.github?.token;
		const emit = (event: AgentEvent) => send(secret && event.type !== "credentials" ? (JSON.parse(JSON.stringify(event).split(secret).join("[redacted]")) as AgentEvent) : event);
		let cancelled = false;
		let kill: (() => void) | null = null;
		let finished = false;
		const done = (code: number) => {
			if (finished) return;
			finished = true;
			emit({ type: "done", code, cancelled: cancelled || undefined });
		};

		if (params.provider === "fake" && !this.deps.enableFake) {
			emit({ type: "error", message: "The fake agent is not enabled on this runner." });
			done(1);
			return { cancel: () => {}, startNow: () => {} };
		}

		const start = async () => {
			if (cancelled) {
				this.release();
				return done(130);
			}
			const creds = new TurnCredentials(this.deps.driver, spec, params.turnId, this.deps.chown);
			const releaseCli = params.boxSession ? this.deps.boxCli?.hold(spec) : undefined;
			let watch: ReturnType<typeof setInterval> | null = null;
			// Refreshed tokens go back as soon as they appear, not only when the turn ends: a turn cut short (the
			// runner restarted, the box was stopped) must not take the only copy of a new refresh token with it.
			let returning: Promise<void> = Promise.resolve();
			let stale = false;
			let sentPrint: string | null = null;
			const returnCredentials = () => {
				returning = returning.then(async () => {
					if (!params.credentials || stale) return;
					const collected = await creds.collect();
					if (!collected?.changed || (collected.print !== null && collected.print === sentPrint)) return;
					sentPrint = collected.print;
					const result = params.accountId && this.deps.returnCredentials ? await this.deps.returnCredentials(params.accountId, creds.base, collected.bundle, params.turnId) : "unavailable";
					// The API holds something newer (another turn refreshed first): this turn's copy is not the one to keep.
					if (result === "stale") stale = true;
					else if (result === "saved") creds.accept(collected);
					// Not delivered yet (it waits for the link): the turn's own stream carries it too, and the API keeps
					// whichever arrives first. Later bundles still follow the one the API was handed.
					else emit({ type: "credentials", bundle: collected.bundle });
				}).catch((err) => log.warn("credentials_return_failed", { turn: params.turnId, error: String(err) }));
				return returning;
			};
			try {
				emit({ type: "started" });
				await creds.materialize(params.credentials);
				if (params.credentials) {
					let stamp = creds.stamp();
					watch = setInterval(() => {
						const now = creds.stamp();
						if (now === stamp) return;
						stamp = now;
						void returnCredentials();
					}, this.deps.credentialsCheckMs ?? CREDENTIALS_CHECK_MS);
				}
				// A key never reaches a log line, and its turn gets an empty config directory of its own rather than
				// whatever a CLI left in the workspace home.
				if (params.apiKey) redact(params.apiKey);
				if (params.boxSession) redact(params.boxSession);
				const request = { model: params.model, effort: params.effort, resume: params.resume, credsDir: params.credentials || params.apiKey ? creds.boxDir : null, apiKey: params.apiKey, toolsDir: this.deps.driver.toolsDir };
				const env: Record<string, string> = { ...adapter.env(request), YARD_TURN: params.turnId, CI: "1", NO_COLOR: "1" };
				// The `yard` command in the box acts for this turn's person, in this workspace (and project) only.
				// GitHub for this turn's `git fetch` and `gh`: the environment of this process, never a file.
				Object.assign(env, gitToolingEnv(this.deps.driver, params.github));
				if (params.boxSession) Object.assign(env, { YARD_BOX_SESSION: params.boxSession, YARD_RUN_DIR: this.deps.driver.runPath(spec) });
				if (params.author) {
					env.GIT_AUTHOR_NAME = params.author.name;
					env.GIT_AUTHOR_EMAIL = params.author.email;
					env.GIT_COMMITTER_NAME = params.author.name;
					env.GIT_COMMITTER_EMAIL = params.author.email;
				}
				const handle = this.deps.driver.exec(spec, agentArgv(this.deps.driver, adapter.argv(request)), { cwd: this.deps.driver.boxPath(spec, cwd), env, stdin: params.prompt });
				kill = () => {
					handle.kill(15);
					// A CLI that ignores SIGTERM does not get to keep running.
					setTimeout(() => handle.kill(9), 2_000);
				};
				if (cancelled) kill();

				const state = newParseState();
				let stderrTail = "";
				const readLines = async (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) => {
					const reader = stream.getReader();
					const decoder = new TextDecoder();
					let buffer = "";
					for (;;) {
						const { done: end, value } = await reader.read();
						if (end) break;
						buffer += decoder.decode(value, { stream: true });
						let nl: number;
						while ((nl = buffer.indexOf("\n")) !== -1) {
							onLine(buffer.slice(0, nl));
							buffer = buffer.slice(nl + 1);
						}
					}
					if (buffer) onLine(buffer);
				};
				let reportedError = false;
				const [, , code] = await Promise.all([
					readLines(handle.stdout, (line) => {
						for (const event of adapter.parse(line, state)) {
							if (event.type === "error") {
								reportedError = true;
								emit({ ...event, auth: event.auth || adapter.isAuthError(event.message) });
							} else emit(event);
						}
					}),
					readLines(handle.stderr, (line) => {
						stderrTail = `${stderrTail}${line}\n`.slice(-2000);
					}),
					handle.exited,
				]);

				// Tokens the CLI refreshed during the turn go back to the API before the turn is reported done, so the next
				// turn (on any runner) starts from them.
				if (watch) clearInterval(watch);
				watch = null;
				await returnCredentials();

				if (code !== 0 && !cancelled && !reportedError) {
					const fallback = code === 137 ? KILLED_MESSAGE : `The agent exited with code ${code}.`;
					const message = stderrTail.trim().split("\n").slice(-3).join(" ").slice(0, 400) || fallback;
					emit({ type: "error", message, auth: adapter.isAuthError(stderrTail) });
				}
				done(cancelled ? 130 : code);
			} catch (err) {
				log.error("turn_failed", { turn: params.turnId, error: String(err) });
				emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
				done(1);
			} finally {
				if (watch) clearInterval(watch);
				await returning;
				creds.dispose();
				releaseCli?.();
				this.release();
			}
		};

		// The limit saved for this runner travels with every turn, so a runner that restarted has it again.
		if (params.concurrency !== undefined) this.setConcurrency(params.concurrency);

		let waiting: Waiting | null = null;
		if (this.running < this.concurrency) {
			this.running++;
			void start();
		} else {
			const entry: Waiting = {
				start: () => {
					waiting = null;
					void start();
				},
				position: () => emit({ type: "queued", position: this.queue.indexOf(entry) + 1 }),
			};
			waiting = entry;
			this.queue.push(entry);
			entry.position();
		}

		const cancel = () => {
			if (finished || cancelled) return;
			cancelled = true;
			if (waiting) {
				// Still queued: it never held a slot, so just drop it.
				this.queue.splice(this.queue.indexOf(waiting), 1);
				waiting = null;
				for (const other of this.queue) other.position();
				return done(130);
			}
			kill?.();
		};
		// Someone chose not to wait: the turn takes a slot beyond the limit, and gives it back like any other when it ends.
		const startNow = () => {
			if (!waiting || finished || cancelled) return;
			const entry = waiting;
			this.queue.splice(this.queue.indexOf(entry), 1);
			this.running++;
			entry.start();
			for (const other of this.queue) other.position();
		};
		return { cancel, startNow };
	}
}

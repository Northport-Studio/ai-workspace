import { randomUUID } from "node:crypto";
import { memoryCause } from "@yard/shared";
import type { AgentEvent, BackgroundProcess } from "@yard/shared/contract";
import type { AgentTurnParams, LoadState } from "@yard/shared/protocol";
import type { BoxDriver, BoxMemory, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { log, redact } from "../log.ts";
import { newParseState } from "./adapter.ts";
import { listTurnProcesses, roots, stopProcesses, toBackground } from "./background.ts";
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
	/** The load monitor: while it is not `ok`, no new turn starts. Without it only the slot limit counts. */
	load?: LoadGate;
	/** The pause between two turns starting (`SETTLE_MS`), and after load came back down (`LOAD_SETTLE_MS`). */
	settleMs?: number;
	loadSettleMs?: number;
	/** The agent CLI itself was ended for memory and its turn's error says so: the kill watcher need not report it again. */
	oomSeen?(boxId: string, oomKills: number): void;
	/** How long a stopped leftover gets between SIGTERM and SIGKILL. */
	stopGraceMs?: number;
	/** Tests: a shorter cap for a turn kept open only for the CLI's background shells or subagents. */
	backgroundMaxMs?: number;
	/** Tests: a shorter wait before stdin is closed on a CLI silent after its main turn, with nothing still running. */
	inputIdleMs?: number;
}

/** CLIs refresh their tokens as they start; a look every couple of seconds catches that long before the turn ends. */
const CREDENTIALS_CHECK_MS = 2_000;

/**
 * After the main agent's turn ended with stdin still open, the longest the CLI may stay silent before stdin is closed
 * anyway, when nothing it reported still runs (a pending steer message, a subagent whose end was missed).
 */
const INPUT_IDLE_MS = 10 * 60_000;

/**
 * After the main agent's turn ended with stdin still open for background shells the CLI keeps (Claude Code's
 * `run_in_background`), the longest the turn stays open for them. Closing stdin would make the CLI kill them; at this
 * cap the CLI itself is ended instead, and the shells, still running, are reported on `done` like any leftover.
 */
const BACKGROUND_MAX_MS = 6 * 3_600_000;

/** After the CLI exited, how long its output may stay open: a process it left behind can hold the pipe. */
const OUTPUT_DRAIN_MS = 2_000;

/**
 * Exit 137 is SIGKILL. Whether it was for memory is not guessed: the box's `oom_kill` count before and after the turn
 * says (null: there is no cgroup to read), and the reading after it gives the limit and the peak.
 */
export function killedMessage(before: BoxMemory | null, after: BoxMemory | null): string {
	if (before && after && after.oomKills > before.oomKills) return `The agent was killed: ${memoryCause(after)}.`;
	return before && after ? "The agent was stopped or killed (exit 137), not for lack of memory." : "The agent was stopped or killed (exit 137).";
}

/** Why a turn waits: every slot is taken, or the machine is too busy to start another. */
export type QueueReason = "concurrency" | "load";

/** What the gate needs from the load monitor (`load.ts`). */
export interface LoadGate {
	readonly state: LoadState;
	readonly reading: { cpuPercent: number | null; memPercent: number | null };
}

/** A turn's box, made ready only once the turn leaves the queue: a waiting turn starts no box. */
export interface TurnBox {
	spec: BoxSpec;
	cwd: string;
	release(): void;
}

interface Waiting {
	turnId: string;
	workspaceId: string;
	/** 0: someone is chatting; 1: project work (a spec draft, an implementation), which can wait a little longer. */
	priority: number;
	seq: number;
	start(): void;
	/** Tells the turn its place, when it or the reason changed since it was last told. */
	notify(position: number, reason: QueueReason): void;
	expire: ReturnType<typeof setTimeout> | null;
}

/** Between two turns that start one after the other: the box and the CLI starting take a moment to show in the load. */
const SETTLE_MS = 1_000;
/** After load came back down, turns start further apart, so the monitor sees each one before the next. */
const LOAD_SETTLE_MS = 5_000;

/**
 * Runs agent turns inside boxes, a bounded number at a time, and none while
 * the machine is overloaded. A turn that has to wait is told its place in
 * the queue and why. One turn = one CLI process: the prompt goes to stdin,
 * its output lines become `AgentEvent`s.
 *
 * Queue order: chat turns before project work, then the workspace with the
 * fewest turns running (the one that started least recently on a tie), then
 * arrival. Turns start one at a time with a short settle delay between them,
 * so a burst of hundreds never starts dozens of boxes in the same second.
 */
export class TurnRunner {
	private running = 0;
	private readonly queue: Waiting[] = [];
	private readonly runningIn = new Map<string, number>();
	/** The turns running in each box, oldest first. */
	private readonly inBox = new Map<string, string[]>();
	private readonly lastStartIn = new Map<string, number>();
	private seq = 0;
	private lastStart = 0;
	private drainTimer: ReturnType<typeof setTimeout> | null = null;
	/** Load came back down while turns waited: they start `LOAD_SETTLE_MS` apart until the queue is empty. */
	private recovering = false;
	/** How many turns run at once: the runner's own setting until the API sends the one saved for this runner. */
	private limit: number;
	private maxQueueWaitMs: number | null = null;

	constructor(private readonly deps: TurnDeps) {
		this.limit = deps.concurrency;
	}

	get concurrency(): number {
		return Math.max(1, this.limit);
	}

	/** The turn running in a box now (the newest, when several are). */
	turnIn(boxId: string): string | null {
		return this.inBox.get(boxId)?.at(-1) ?? null;
	}

	/** Turns waiting for a slot or for load. */
	get queueLength(): number {
		return this.queue.length;
	}

	get runningCount(): number {
		return this.running;
	}

	/** Changes how many turns run at once (null: back to the runner's own setting). Turns that now fit start; running ones are never stopped. */
	setConcurrency(limit: number | null): void {
		this.limit = limit ?? this.deps.concurrency;
		this.drain();
	}

	/** How long a turn may wait in the queue before it ends with an error (null: as long as it takes). Counts for turns queued from now on. */
	setMaxQueueWait(minutes: number | null): void {
		this.maxQueueWaitMs = minutes === null ? null : minutes * 60_000;
	}

	/** The load monitor changed state: back to `ok` starts waiting turns (one at a time), anything else tells them why they wait. */
	loadChanged(): void {
		if (this.deps.load?.state === "ok" && this.queue.length) {
			this.recovering = true;
			// The first one waits a settle delay too: the drop may be the turns that just ended, not the machine calming down.
			this.lastStart = Math.max(this.lastStart, Date.now());
		}
		this.drain();
	}

	private get blockedBy(): QueueReason | null {
		if (this.running >= this.concurrency) return "concurrency";
		if (this.deps.load && this.deps.load.state !== "ok") return "load";
		return null;
	}

	private get settleMs(): number {
		return this.recovering ? (this.deps.loadSettleMs ?? LOAD_SETTLE_MS) : (this.deps.settleMs ?? SETTLE_MS);
	}

	/** The waiting turns in the order they will start. */
	private ordered(): Waiting[] {
		const runningIn = (w: Waiting) => this.runningIn.get(w.workspaceId) ?? 0;
		const lastStart = (w: Waiting) => this.lastStartIn.get(w.workspaceId) ?? 0;
		return [...this.queue].sort((a, b) => a.priority - b.priority || runningIn(a) - runningIn(b) || lastStart(a) - lastStart(b) || a.seq - b.seq);
	}

	private take(workspaceId: string): void {
		this.running++;
		this.runningIn.set(workspaceId, (this.runningIn.get(workspaceId) ?? 0) + 1);
		this.lastStartIn.set(workspaceId, Date.now());
		this.lastStart = Date.now();
	}

	private remove(entry: Waiting): void {
		const i = this.queue.indexOf(entry);
		if (i !== -1) this.queue.splice(i, 1);
		if (entry.expire) clearTimeout(entry.expire);
		if (!this.queue.length) this.recovering = false;
	}

	/** Starts waiting turns while there is room and the load allows, one per settle delay, and tells the rest their place. */
	private drain(): void {
		while (this.queue.length && this.blockedBy === null) {
			const wait = this.lastStart + this.settleMs - Date.now();
			if (wait > 0) {
				if (!this.drainTimer) {
					this.drainTimer = setTimeout(() => {
						this.drainTimer = null;
						this.drain();
					}, wait);
					this.drainTimer.unref?.();
				}
				break;
			}
			const next = this.ordered()[0]!;
			this.remove(next);
			this.take(next.workspaceId);
			next.start();
		}
		this.announce();
	}

	/** Each waiting turn's place and reason. A turn that only waits out the settle delay is not told it is queued. */
	private announce(): void {
		const blocked = this.blockedBy;
		const free = this.concurrency - this.running;
		this.ordered().forEach((entry, i) => {
			if (blocked === null && i < free) return;
			entry.notify(i + 1, blocked ?? "concurrency");
		});
	}

	private release(workspaceId: string): void {
		this.running--;
		this.runningIn.set(workspaceId, Math.max(0, (this.runningIn.get(workspaceId) ?? 1) - 1));
		if (!this.runningIn.get(workspaceId)) this.runningIn.delete(workspaceId);
		this.drain();
	}

	/**
	 * Starts a turn. `prepare` makes its box ready, once the turn leaves the
	 * queue (it may emit, e.g. what it cleaned up). `emit` receives every event, ending with exactly one `done`,
	 * which lists the processes the turn left running in the box (`background`).
	 * Returns the cancel function, `startNow`, which takes a waiting turn
	 * out of the queue and runs it over the limit (and whatever the load),
	 * `stopTask`, which stops one subagent (by the id of the tool call
	 * that launched it) when the CLI can do that, and `sendMessage`, which
	 * writes a user message into the running turn and answers with a
	 * `steered` event.
	 */
	run(prepare: (emit: (event: AgentEvent) => void) => Promise<TurnBox>, params: AgentTurnParams, send: (event: AgentEvent) => void): { cancel(): void; startNow(): void; stopTask(id: string): void; sendMessage(id: string, text: string): void } {
		const adapter = ADAPTERS[params.provider];
		// The GitHub token is in the agent's environment: should a command print it, it does not reach the chat.
		const secret = params.github?.token;
		const emit = (event: AgentEvent) => send(secret && event.type !== "credentials" ? (JSON.parse(JSON.stringify(event).split(secret).join("[redacted]")) as AgentEvent) : event);
		let cancelled = false;
		let kill: (() => void) | null = null;
		let stopOne: ((id: string) => void) | null = null;
		/** Writes a user message into the running CLI; false when it cannot take one (not started, input closed, not interactive). */
		let inject: ((text: string) => boolean) | null = null;
		let finished = false;
		const done = (code: number, background: BackgroundProcess[] = []) => {
			if (finished) return;
			finished = true;
			emit({ type: "done", code, cancelled: cancelled || undefined, ...(background.length ? { background } : {}) });
		};

		if (params.provider === "fake" && !this.deps.enableFake) {
			emit({ type: "error", message: "The fake agent is not enabled on this runner." });
			done(1);
			return { cancel: () => {}, startNow: () => {}, stopTask: () => {}, sendMessage: () => {} };
		}

		const workspaceId = params.workspaceId;
		const start = async () => {
			if (cancelled) {
				this.release(workspaceId);
				return done(130);
			}
			emit({ type: "started" });
			let box: TurnBox;
			try {
				box = await prepare(emit);
			} catch (err) {
				log.error("turn_box_failed", { turn: params.turnId, error: String(err) });
				emit({ type: "error", message: `The workspace could not be started: ${err instanceof Error ? err.message : String(err)}` });
				done(1);
				this.release(workspaceId);
				return;
			}
			const { spec, cwd } = box;
			this.inBox.set(spec.id, [...(this.inBox.get(spec.id) ?? []), params.turnId]);
			// Read now so an exit 137 can tell a memory kill from a stop.
			const memoryBefore = await this.deps.driver.memory(spec).catch(() => null);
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
				if (cancelled) return done(130);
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
				const request = { model: params.model, effort: params.effort, resume: params.resume, credsDir: params.credentials || params.apiKey ? creds.boxDir : null, apiKey: params.apiKey, toolsDir: this.deps.driver.toolsDir, tools: params.tools };
				// Every process the turn starts inherits both tags: what it leaves running is found by them (`background.ts`).
				const env: Record<string, string> = { ...adapter.env(request), YARD_TURN: params.turnId, YARD_BOX: spec.id, CI: "1", NO_COLOR: "1" };
				// The `yard` command in the box acts for this turn's person, in this workspace (and project) only.
				// GitHub for this turn's `git fetch`: the environment of this process, never a file. No `gh`: pull requests
				// are Yard's, so the turn has no GH_TOKEN and its `gh` config is an empty directory.
				Object.assign(env, gitToolingEnv(this.deps.driver, params.github, { gh: false }));
				env.GH_CONFIG_DIR = `${creds.boxDir}/gh-none`;
				if (params.boxSession) Object.assign(env, { YARD_BOX_SESSION: params.boxSession, YARD_RUN_DIR: this.deps.driver.runPath(spec) });
				if (params.author) {
					env.GIT_AUTHOR_NAME = params.author.name;
					env.GIT_AUTHOR_EMAIL = params.author.email;
					env.GIT_COMMITTER_NAME = params.author.name;
					env.GIT_COMMITTER_EMAIL = params.author.email;
				}
				// A CLI that takes commands during the turn keeps stdin open until it is done; the others get the prompt and EOF.
				const interactive = !!adapter.stdin;
				const handle = this.deps.driver.exec(spec, adapter.argv(request), { cwd: this.deps.driver.boxPath(spec, cwd), env, ...(interactive ? { interactive: true } : { stdin: params.prompt }) });
				let inputOpen = interactive;
				let idle: ReturnType<typeof setTimeout> | null = null;
				const closeInput = () => {
					if (idle) clearTimeout(idle);
					idle = null;
					if (!inputOpen) return;
					inputOpen = false;
					try {
						handle.closeStdin?.();
					} catch {
						// Already gone with the process.
					}
				};
				const write = (data: string) => {
					try {
						handle.write?.(data);
					} catch (err) {
						log.warn("turn_stdin_failed", { turn: params.turnId, error: String(err) });
					}
				};
				if (interactive) write(adapter.stdin!(params.prompt));
				kill = () => {
					closeInput();
					handle.kill(15);
					// A CLI that ignores SIGTERM does not get to keep running.
					setTimeout(() => handle.kill(9), 2_000);
				};
				if (cancelled) kill();

				const state = newParseState();
				let requests = 0;
				stopOne = (id) => {
					// A background shell the CLI keeps: `task:<taskId>`.
					if (id.startsWith("task:")) {
						if (inputOpen && adapter.stopTask && state.backgroundShells.get(id.slice(5))?.state === "running") write(adapter.stopTask(id.slice(5), `yard_stop_${++requests}`));
						return;
					}
					const subagent = state.subagents.get(id);
					if (!inputOpen || !adapter.stopTask || !subagent?.taskId || subagent.status !== "running") return;
					write(adapter.stopTask(subagent.taskId, `yard_stop_${++requests}`));
				};
				inject = (text) => {
					if (!inputOpen || !adapter.userMessage) return false;
					// Counted before the write: the CLI's answer may come back before this returns.
					state.inputsPending++;
					write(adapter.userMessage(text, randomUUID()));
					return true;
				};
				let stderrTail = "";
				/** The CLI's session id, and whether it named the model it runs (else it is asked after the turn). */
				let sessionId: string | null = null;
				let modelSaid = false;
				// A process the CLI left behind may still hold its output open: once the CLI exited, reading stops soon after.
				const readers: { cancel(): Promise<void> }[] = [];
				const readLines = async (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) => {
					const reader = stream.getReader();
					readers.push(reader);
					const decoder = new TextDecoder();
					let buffer = "";
					for (;;) {
						const { done: end, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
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
				// Out of AI usage is not a failure of the work: the API holds the account's turns until it resets.
				const limitOf = (text: string) => {
					const limit = adapter.usageLimit(text);
					return limit ? { usageLimit: true, ...(limit.resetsAt ? { resetsAt: limit.resetsAt } : {}) } : {};
				};
				// The CLI's background shells, kept past their cap: the CLI is ended without closing stdin (which would end
				// them too), and they are left running for the leftover scan below.
				let detached = false;
				const detachShells = async () => {
					idle = null;
					const own = roots(await listTurnProcesses(this.deps.driver, spec, params.turnId).catch(() => []));
					// The CLI is the turn's first process; anything else without a parent of the turn is work it left.
					const cli = own.sort((a, b) => a.startedAt - b.startedAt)[0];
					log.info("turn_background_cap", { turn: params.turnId, cli: cli?.pid ?? null });
					if (!cli) return closeInput();
					detached = true;
					await runInBox(this.deps.driver, spec, ["kill", "-KILL", String(cli.pid)], { timeoutMs: 15_000 }).catch(() => null);
				};
				const exited = handle.exited.finally(() => {
					closeInput();
					setTimeout(() => {
						for (const reader of readers) void reader.cancel().catch(() => {});
					}, OUTPUT_DRAIN_MS).unref?.();
				});
				const [, , code] = await Promise.all([
					readLines(handle.stdout, (line) => {
						for (const event of adapter.parse(line, state)) {
							if (event.type === "session") {
								sessionId = event.id;
								if (event.model) modelSaid = true;
							}
							if (event.type === "error") {
								reportedError = true;
								emit({ ...event, auth: event.auth || adapter.isAuthError(event.message), ...limitOf(event.message) });
							} else if (event.type === "background") {
								// The adapter knows the CLI's task ids; the turn makes them its own.
								emit({ ...event, processes: event.processes.map((p) => ({ ...p, id: `${params.turnId}:${p.id}` })) });
							} else emit(event);
						}
						if (!inputOpen) return;
						if (adapter.closesInputWhen?.(state)) return closeInput();
						// The main agent is done but something still seems to run: wait for it, though not for ever. Background
						// shells the CLI keeps get far longer, and are not cut off at the end of it.
						if (idle) clearTimeout(idle);
						const shells = [...state.backgroundShells.values()].some((s) => s.state === "running");
						// A background subagent can be silent far longer than the idle wait (it waits on a long command), and with
						// stdin closed the main agent is not woken when it ends: the turn then stops short of its plan.
						const subagents = state.backgroundRunning > 0 || [...state.subagents.values()].some((s) => s.status === "running");
						const longest = this.deps.backgroundMaxMs ?? BACKGROUND_MAX_MS;
						idle = !state.sawResult ? null : shells ? setTimeout(() => void detachShells(), longest) : setTimeout(closeInput, subagents ? longest : (this.deps.inputIdleMs ?? INPUT_IDLE_MS));
						idle?.unref?.();
					}),
					readLines(handle.stderr, (line) => {
						stderrTail = `${stderrTail}${line}\n`.slice(-2000);
					}),
					exited,
				]);

				// A CLI that does not say which model it ran (Codex) is asked afterwards, from its own record of the session; and
				// what it offers the account, when the API asked. Both in the box, with the turn's credentials, before they go.
				if (!cancelled && !detached) {
					const query = sessionId && !modelSaid ? adapter.modelQuery?.(sessionId) : null;
					if (query && sessionId) {
						const found = await runInBox(this.deps.driver, spec, query, { env, timeoutMs: 15_000, maxBytes: 256 * 1024 }).catch(() => null);
						const model = found?.code === 0 ? adapter.modelOf?.(found.stdout) : null;
						if (model) emit({ type: "session", id: sessionId, model });
					}
					if (params.discoverModels && adapter.models) {
						const listed = await runInBox(this.deps.driver, spec, adapter.models.argv, { env, timeoutMs: 30_000, maxBytes: 4 * 1024 * 1024 }).catch(() => null);
						const models = listed?.code === 0 ? adapter.models.parse(listed.stdout) : [];
						if (models.length) emit({ type: "models", models });
					}
				}

				// Tokens the CLI refreshed during the turn go back to the API before the turn is reported done, so the next
				// turn (on any runner) starts from them.
				if (watch) clearInterval(watch);
				watch = null;
				await returnCredentials();

				// What the turn left running. A cancelled turn leaves nothing behind: those are stopped instead.
				let background: BackgroundProcess[] = [];
				try {
					const left = await listTurnProcesses(this.deps.driver, spec, params.turnId);
					if (cancelled) await stopProcesses(this.deps.driver, spec, left.map((p) => p.pid), this.deps.stopGraceMs);
					else background = roots(left).map(toBackground);
				} catch (err) {
					log.warn("turn_leftovers_failed", { turn: params.turnId, error: String(err) });
				}

				if (code !== 0 && !cancelled && !reportedError && !detached) {
					let message = stderrTail.trim().split("\n").slice(-3).join(" ").slice(0, 400) || `The agent exited with code ${code}.`;
					if (code === 137) {
						const after = await this.deps.driver.memory(spec).catch(() => null);
						message = killedMessage(memoryBefore, after);
						if (memoryBefore && after && after.oomKills > memoryBefore.oomKills) this.deps.oomSeen?.(spec.id, after.oomKills);
					}
					emit({ type: "error", message, auth: adapter.isAuthError(stderrTail), ...limitOf(stderrTail) });
				}
				done(cancelled ? 130 : detached ? 0 : code, background);
			} catch (err) {
				log.error("turn_failed", { turn: params.turnId, error: String(err) });
				emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
				done(1);
			} finally {
				if (watch) clearInterval(watch);
				await returning;
				creds.dispose();
				const others = (this.inBox.get(spec.id) ?? []).filter((id) => id !== params.turnId);
				if (others.length) this.inBox.set(spec.id, others);
				else this.inBox.delete(spec.id);
				releaseCli?.();
				box.release();
				this.release(workspaceId);
			}
		};

		// The limit saved for this runner travels with every turn, so a runner that restarted has it again.
		if (params.concurrency !== undefined) this.setConcurrency(params.concurrency);

		let waiting: Waiting | null = null;
		if (this.queue.length === 0 && this.blockedBy === null && Date.now() >= this.lastStart + this.settleMs) {
			this.take(workspaceId);
			void start();
		} else {
			let told = "";
			const entry: Waiting = {
				turnId: params.turnId,
				workspaceId,
				priority: !params.mode || params.mode === "chat" ? 0 : 1,
				seq: this.seq++,
				start: () => {
					waiting = null;
					void start();
				},
				notify: (position, reason) => {
					if (told === `${position}:${reason}`) return;
					told = `${position}:${reason}`;
					const reading = this.deps.load?.reading;
					emit({ type: "queued", position, reason, ...(reason === "load" && reading ? { cpuPercent: reading.cpuPercent, memPercent: reading.memPercent } : {}) });
				},
				expire: null,
			};
			if (this.maxQueueWaitMs !== null) {
				const minutes = Math.max(1, Math.round(this.maxQueueWaitMs / 60_000));
				entry.expire = setTimeout(() => {
					if (waiting !== entry) return;
					this.remove(entry);
					waiting = null;
					emit({ type: "error", message: `This turn waited ${minutes} minute${minutes === 1 ? "" : "s"} in the runner's queue without starting, the longest this runner lets a turn wait. The runner is busy; send the message again later.` });
					done(1);
					this.announce();
				}, this.maxQueueWaitMs);
				entry.expire.unref?.();
			}
			waiting = entry;
			this.queue.push(entry);
			this.drain();
		}

		const cancel = () => {
			if (finished || cancelled) return;
			cancelled = true;
			if (waiting) {
				// Still queued: it never held a slot, so just drop it.
				this.remove(waiting);
				waiting = null;
				this.announce();
				return done(130);
			}
			kill?.();
		};
		// Someone chose not to wait: the turn takes a slot beyond the limit (and whatever the load), and gives it back like any other when it ends.
		const startNow = () => {
			if (!waiting || finished || cancelled) return;
			const entry = waiting;
			this.remove(entry);
			this.take(workspaceId);
			entry.start();
			this.announce();
		};
		const stopTask = (id: string) => {
			if (finished || cancelled) return;
			stopOne?.(id);
		};
		const sendMessage = (id: string, text: string) => {
			// After `done` nothing more goes out: the API takes a turn that ended as the answer.
			if (finished) return;
			const ok = !cancelled && !waiting && (inject?.(text) ?? false);
			emit({ type: "steered", id, ok });
		};
		return { cancel, startNow, stopTask, sendMessage };
	}
}

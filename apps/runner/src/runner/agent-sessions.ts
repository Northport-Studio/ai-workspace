import { isValidContainerSlug } from "@yard/shared";
import type { AgentEvent, AgentLoginEvent } from "@yard/shared/contract";
import type { AgentTerminalParams } from "@yard/shared/protocol";
import { listTaggedProcesses, stopProcesses, yardRunWork } from "../agent/background.ts";
import type { AgentSessionParams } from "../agent/setup.ts";
import { AgentTerminal } from "../agent/terminal.ts";
import type { TurnBox } from "../agent/turn.ts";
import type { BoxSpec } from "../box/driver.ts";
import { boxCliEnv } from "../box/driver.ts";
import { paths } from "../config.ts";
import { ensureAgentTmp, ensureScratch, ensureSharedDependencies } from "../container/lifecycle.ts";
import { gitToolingEnv } from "../git/tooling-env.ts";
import { log } from "../log.ts";
import { PTY_CD_ENV } from "../pty/session.ts";
import { REMOTE_SESSIONS_WORKSPACE } from "../remote/run.ts";
import { remoteSessionNote, sessionRel } from "../remote/session.ts";
import { RpcError, type StreamContext } from "../rpc.ts";
import type { Runner } from "../runner.ts";

/** How long an agent turn whose link dropped keeps working for the API to attach again. */
const TURN_DETACHED_GRACE_MS = 5 * 60_000;
/** Events a detached turn keeps for the next stream; past it, streamed text goes first (each finished block repeats it). */
const TURN_MISSED_MAX = 2_000;

/** An agent turn on this runner, and the stream of the API following it (none while the link is down). */
export interface LiveTurn {
	sink: StreamContext | null;
	missed: AgentEvent[];
	grace: ReturnType<typeof setTimeout> | null;
	/** The exit code, once the turn is over and only its result waits for a stream. */
	ended: number | null;
	/** `keepRuns`: cut off rather than stopped by a person, so its `yard run` checks go on (`TurnRunner.runSession`). */
	cancel(keepRuns?: boolean): void;
	startNow(): void;
	stopTask(id: string): void;
	sendMessage(id: string, text: string): void;
	/** A terminal session's own chunks from the API (`AgentTerminalInput`). */
	input?(chunk: unknown): void;
}

/** How a running agent session is steered from its stream. */
type LiveControls = Pick<LiveTurn, "cancel" | "startNow" | "stopTask" | "sendMessage" | "input">;

/** Agent turns and terminals, agent sign-ins, and terminals (`pty.open`): the streams that run a CLI in a box. */
export function registerAgentHandlers(this: Runner): void {
	const r = this.registry;
	r.stream("agent.turn", (p, stream) => (agentStream<typeof p>).call(this, p, stream, (prepare, opened, send) => this.turns.run(prepare, opened, send)));

	r.stream("agent.terminal", (p, stream) => (agentStream<typeof p>).call(this, p, stream, (prepare, opened, send) => startTerminal.call(this, prepare, opened, send), { input: true }));

	r.stream("agent.login", async (p, stream) => {
		// A new sign-in leaves this runner sealed for the vaults the API named (decision 22), never in plain.
		const sealTo = p.sealTo ?? [];
		let writing: Promise<unknown> = Promise.resolve();
		const sink = {
			emit: (event: AgentLoginEvent) => {
				writing = writing.then(async () => {
					if (event.type === "authorized" && sealTo.length) return stream.write({ ...event, bundle: "", sealed: await this.vault.sealBundle(sealTo, event.bundle) } satisfies AgentLoginEvent);
					return stream.write(event);
				}).catch((err) => stream.write({ type: "error", message: `The sign-in could not be sealed: ${err instanceof Error ? err.message : String(err)}` } satisfies AgentLoginEvent));
			},
			end: () => void writing.then(() => stream.end(0)),
		};
		if (p.resume) {
			// The API is back after a dropped link: the attempt it started is still waiting here, unless this runner restarted.
			if (!this.logins.attach(p.loginId, sink)) {
				stream.write({ type: "error", message: "The computer restarted during the sign-in. Start again." } satisfies AgentLoginEvent);
				stream.end(0);
				return;
			}
		} else {
			const sandbox = await this.boxes.ensure(this.boxes.spec(await this.accounts.ensureWorkspace({ workspaceId: "ws_agentlogin", orgId: "org_agentlogin" }), null));
			this.runOwners.set(sandbox.runDir, this.account("ws_agentlogin"));
			await this.logins.start(p.loginId, p.provider, sink);
		}
		stream.onData((chunk) => {
			const c = chunk as { type?: string; code?: unknown };
			if (c.type === "code" && typeof c.code === "string") this.logins.submitCode(p.loginId, c.code);
			else if (c.type === "cancel") this.logins.cancel(p.loginId);
		});
		// Not a cancel: the link dropped. The CLI keeps waiting for its code until the API attaches again.
		stream.onEnd(() => this.logins.detach(p.loginId, sink));
	});

	r.stream("pty.open", async (p, stream) => {
		if (p.terminalId.startsWith("login-") || p.terminalId.startsWith("agent-")) {
			// A sign-in's CLI (`LoginManager` registers it while the attempt runs), or an agent's (`agent.terminal`):
			// attach to it, never start a shell for this id. A "close" only detaches: the attempt (or the chat) decides
			// when the CLI ends.
			// An agent's session that is still starting (waiting for a slot, its settings, its transcript follower): wait for it.
			if (!this.ptys.get(p.terminalId) && this.startingTerminals.has(p.terminalId)) {
				stream.write({ type: "system", message: "Starting the agent…" });
				const deadline = Date.now() + 10 * 60_000;
				while (!this.ptys.get(p.terminalId) && this.startingTerminals.has(p.terminalId) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
			}
			const session = this.ptys.get(p.terminalId);
			if (!session || session.exited) {
				stream.write({ type: "system", message: p.terminalId.startsWith("agent-") ? "This agent session has ended. Open it again from the chat." : "This sign-in is not running." });
				return stream.end(0);
			}
			const detach = session.attach((chunk) => {
				stream.write(chunk);
				if (chunk.type === "system" && session.exited) stream.end(0);
			});
			if (!p.watch) {
				session.resize(p.cols, p.rows);
				stream.onData((chunk) => {
					const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
					if (c.type === "input" && typeof c.data === "string") session.write(c.data);
					else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") session.resize(c.cols, c.rows);
				});
			}
			stream.onEnd(detach);
			return;
		}
		if (p.watch) {
			// Watching someone else's shell: its output only. Nothing typed reaches it, and no shell is started.
			const existing = this.ptys.get(p.terminalId);
			if (!existing || existing.exited) {
				stream.write({ type: "system", message: "This terminal is not running. Only the person who opened it can start it." });
				return stream.end(0);
			}
			const detach = existing.attach((chunk) => {
				stream.write(chunk);
				if (chunk.type === "system" && existing.exited) stream.end(existing.exitCode ?? 0);
			});
			stream.onEnd(detach);
			return;
		}
		if (p.appInstanceId) {
			// A shell in a hosted app's container: no box, no `yard` command, no GitHub token.
			const instanceId = p.appInstanceId;
			const existing = this.ptys.get(p.terminalId);
			let started: Awaited<ReturnType<typeof this.hosting.appTerminal>> | null = null;
			if (!existing || existing.exited) started = await this.hosting.appTerminal(instanceId, p.cols, p.rows);
			const session = this.ptys.openWith(p.terminalId, () => started!, () => {});
			const detach = session.attach((chunk) => {
				stream.write(chunk);
				if (chunk.type === "system" && session.exited) stream.end(session.exitCode ?? 0);
			});
			session.resize(p.cols, p.rows);
			stream.onData((chunk) => {
				const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
				if (c.type === "input" && typeof c.data === "string") session.write(c.data);
				else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") session.resize(c.cols, c.rows);
				else if (c.type === "close") this.ptys.close(p.terminalId);
			});
			stream.onEnd(detach);
			return;
		}
		const account = this.account(p.workspaceId);
		const existing = this.ptys.get(p.terminalId);
		const fresh = !existing || existing.exited;
		// A new shell runs as the person who opened it (their member uid): nobody else's process in the box can read
		// its environment (the box session, a GitHub token) or what it keeps in its run directory.
		const spec = await this.boxes.ensure(fresh ? await this.asPerson(this.boxes.spec(account, p.container ?? null), p.member) : this.boxes.spec(account, p.container ?? null));
		if (fresh && p.container) await ensureSharedDependencies(account, p.container, this.owner(account));
		const release = this.boxes.hold(spec.id, { kind: "cli", workspaceId: p.workspaceId, container: p.container ?? null });
		// A new shell with a box session: the `yard` command in it is answered for as long as the shell lives.
		const releaseCli = fresh && p.boxSession ? this.boxWatch.hold(spec) : undefined;
		// GitHub for `git` and `gh` in the shell, as of when it starts: its environment only.
		// The folder it starts in is changed into by the shell inside the box (`PtySession.start`): the runner never
		// opens it, and one that is not there leaves the shell in the box's working folder.
		const env = fresh ? { ...(p.boxSession ? { YARD_BOX_SESSION: p.boxSession, ...boxCliEnv(this.driver, spec) } : {}), ...gitToolingEnv(this.driver, p.github), ...(p.cwd ? { [PTY_CD_ENV]: p.cwd } : {}) } : undefined;
		const session = this.ptys.open(p.terminalId, this.driver, spec, spec.workdir, p.cols, p.rows, () => releaseCli?.(), p.user || p.host ? { user: p.user ?? spec.user, host: p.host ?? spec.hostname ?? "yard" } : undefined, env);
		const detach = session.attach((chunk) => {
			stream.write(chunk);
			if (chunk.type === "system" && session.exited) stream.end(session.exitCode ?? 0);
		});
		session.resize(p.cols, p.rows);
		stream.onData((chunk) => {
			const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
			if (c.type === "input" && typeof c.data === "string") session.write(c.data);
			else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") session.resize(c.cols, c.rows);
			else if (c.type === "close") this.ptys.close(p.terminalId);
		});
		stream.onEnd(() => {
			detach();
			release();
		});
	});
}

/**
 * Before a turn starts in a box: processes earlier sessions left there are stopped, so they do not compete with
 * this one for ports, the database and memory. A process is left alone while its turn runs on this runner, or when
 * its turn's background work is still collected (`keep`: this chat's own, and what other chats of the project
 * track). A check (`yard run`) still running is never a leftover, whichever turn started it, and neither are the
 * shells it runs under (a signal to their group would reach it): it ends by itself, by its `--timeout`, or when a
 * person stops it. The chat is told every process that was stopped.
 */
async function stopLeftovers(this: Runner, spec: BoxSpec, turnId: string, keep: string[], emit: (event: AgentEvent) => void, supersedes?: string): Promise<string[]> {
	try {
		const kept = new Set([turnId, ...keep]);
		const all = await listTaggedProcesses(this.driver, spec);
		const checks = yardRunWork(all, null);
		const runs = new Set(checks.map((t) => t.pid));
		// The shells above a check, up its parent chain.
		for (const check of checks) {
			for (let up = all.find((p) => p.pid === check.ppid && p.turn === check.turn); up && !runs.has(up.pid); up = all.find((p) => p.pid === up!.ppid && p.turn === up!.turn)) runs.add(up.pid);
		}
		if (supersedes) log.info("turn_carries_on", { turn: turnId, from: supersedes, checks: checks.filter((t) => t.turn === supersedes).length });
		const left = all.filter((t) => !kept.has(t.turn) && !this.liveTurns.has(t.turn) && !runs.has(t.pid));
		if (!left.length) return [];
		this.background.stopped(spec, left.map((t) => `${t.turn}:${t.pid}`), "Yard");
		const stopped = await stopProcesses(this.driver, spec, left.map((t) => t.pid), this.config.backgroundStopGraceMs);
		// Named by what was started: a process below another one stopped goes with it.
		const named = stopped.filter((t) => !stopped.some((o) => o.pid === t.ppid && o.turn === t.turn));
		log.info("turn_leftovers_stopped", { turn: turnId, box: spec.id, count: stopped.length });
		if (named.length) emit({ type: "cleanup", stopped: named.map((t) => ({ command: t.args })) });
		return named.map((t) => t.args);
	} catch (err) {
		log.warn("turn_leftovers_failed", { turn: turnId, box: spec.id, error: String(err) });
		return [];
	}
}

/**
 * A stream that runs an agent CLI in a box for a chat (`agent.turn`, `agent.terminal`): the session outlives a
 * dropped link for a while and a new stream attaches to it (`reattach`), it holds the box and a slot of the
 * runner's, and what it changed on disk is picked up when it ends. `start` runs the CLI and answers how to steer it.
 */
async function agentStream<P extends AgentSessionParams & { supersedes?: string; keepBackground?: string[] }>(this: Runner, p: P, stream: StreamContext, start: (prepare: (emit: (event: AgentEvent) => void) => Promise<TurnBox>, opened: P, send: (event: AgentEvent) => void) => LiveControls, options: { input?: boolean } = {}): Promise<void> {
	// Commands from the API come on whichever stream is attached; a dropped link leaves the turn running for a while.
	const follow = (turn: LiveTurn) => {
		turn.sink = stream;
		stream.onData((chunk) => {
			const type = (chunk as { type?: string }).type;
			// A terminal session takes its own chunks (typing, size, a message, close).
			if (turn.input && type !== "cancel" && type !== "start") return turn.input(chunk);
			if (type === "cancel") turn.cancel();
			else if (type === "start") turn.startNow();
			else if (type === "stop_task") {
				const id = (chunk as { id?: unknown }).id;
				if (typeof id === "string") turn.stopTask(id);
			} else if (type === "user_message" && !turn.input) {
				const { id, text } = chunk as { id?: unknown; text?: unknown };
				if (typeof id === "string" && typeof text === "string") turn.sendMessage(id, text);
			}
		});
		stream.onEnd((info) => {
			if (turn.sink !== stream) return;
			if (turn.ended !== null) return void this.liveTurns.delete(p.turnId);
			// The API ended the stream itself: stop the agent rather than let it run unobserved. The stream stays
			// its sink (writes to it go nowhere), so the turn is forgotten when it ends.
			if (!info.dropped) return turn.cancel();
			turn.sink = null;
			log.info("turn_detached", { turn: p.turnId, note: "the agent keeps working until the API attaches again" });
			if (turn.grace) clearTimeout(turn.grace);
			turn.grace = setTimeout(() => {
				if (this.liveTurns.get(p.turnId) !== turn || turn.sink) return;
				this.liveTurns.delete(p.turnId);
				if (turn.ended !== null) return;
				log.info("turn_abandoned", { turn: p.turnId, note: "the API did not come back for this turn" });
				turn.cancel(true);
			}, TURN_DETACHED_GRACE_MS);
			turn.grace.unref?.();
		});
	};

	if (p.reattach) {
		const turn = this.liveTurns.get(p.turnId);
		if (!turn) return stream.end(1, "turn_gone");
		if (turn.grace) clearTimeout(turn.grace);
		turn.grace = null;
		follow(turn);
		// After the stream is open, so the API is listening: it keeps only a few chunks that come before.
		setTimeout(() => {
			if (turn.sink !== stream) return;
			for (const event of turn.missed.splice(0)) stream.write(event);
			if (turn.ended === null) return;
			this.liveTurns.delete(p.turnId);
			stream.end(turn.ended);
		}, 0);
		return;
	}

	// Carrying on from a turn that was cut off: if that one still runs here unobserved, it stops first.
	const before = p.supersedes ? this.liveTurns.get(p.supersedes) : undefined;
	if (p.supersedes && before) {
		if (before.grace) clearTimeout(before.grace);
		before.cancel(true);
		// cancel() sends SIGTERM, then SIGKILL after 2s; give it that long plus a margin.
		const deadline = Date.now() + 5_000;
		while (before.ended === null && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
		if (this.liveTurns.get(p.supersedes) === before) this.liveTurns.delete(p.supersedes);
	}

	// A remote session (plan 20): the workspace is not on this runner; the turn works in its own folder in the box of the
	// account that belongs to no workspace (`RemoteSessions`), and nothing of a workspace is touched before or after.
	const session = p.session ?? null;
	if (session) sessionRel(session.id);
	const account = session ? null : this.account(p.workspaceId);
	const container = session ? null : (p.container ?? null);
	if (container !== null && !isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
	if (p.loadPolicy) this.setLoadPolicy(p.loadPolicy);
	// Only the spec now: the box starts (and is held) once the turn leaves the queue, so a waiting turn costs no container.
	const base = account ? this.boxes.spec(account, container) : null;
	let release = () => {};
	const prepare = async (emit: (event: AgentEvent) => void) => {
		if (session || !account || !base) {
			const ready = await this.sessions.prepare(session!);
			release = ready.release;
			this.runOwners.set(ready.spec.runDir, this.account(REMOTE_SESSIONS_WORKSPACE));
			// The card shows where the session works, from its first event on.
			emit({ type: "folder", path: ready.path, repos: ready.repos });
			return { spec: ready.spec, cwd: ready.dir, release: () => release(), promptNote: remoteSessionNote(ready.path, ready.repos) };
		}
		// The agent runs as the member uid of the person whose credentials it carries.
		const spec = await this.asPerson(base, p.member);
		await this.boxes.ensure(spec);
		// Where the agent's CLI keeps its scratchpad (`AgentSetup`): there before the CLI starts, also in a project made before it existed.
		if (container !== null) ensureScratch(account, container, this.owner(account));
		// Its CLI's own temp folder there must be the member's, or the CLI refuses to start (`ensureAgentTmp`).
		if (container !== null && spec.member) ensureAgentTmp(account, container, { ...this.owner(account), uid: spec.member.uid }, paths(this.config).trash);
		// Dependency directories another member installed (bun makes them 0755) are opened to the group first.
		if (container !== null) await ensureSharedDependencies(account, container, this.owner(account));
		this.runOwners.set(spec.runDir, account);
		release = this.boxes.hold(spec.id, { kind: "turn", workspaceId: p.workspaceId, container, turnId: p.turnId });
		const stopped = await stopLeftovers.call(this, spec, p.turnId, p.keepBackground ?? [], emit, p.supersedes);
		// Carrying on: the agent is told what of its cut-off session no longer runs, so it starts that again if it needs it.
		const promptNote = p.supersedes && stopped.length ? `Yard stopped these commands, left running when your previous turn was cut off: ${stopped.map((c) => `\`${c.slice(0, 200)}\``).join(", ")}. Run again what you still need. Checks you started with \`yard run\` were kept.` : null;
		return { spec, cwd: spec.workdir, release: () => release(), promptNote };
	};
	const ref = { workspaceId: p.workspaceId, container };
	const turnKey = `${p.workspaceId}:${container ?? ""}`;
	this.turnsIn.set(turnKey, (this.turnsIn.get(turnKey) ?? 0) + 1);
	const cancels = this.turnCancels.get(turnKey) ?? new Set<() => void>();
	this.turnCancels.set(turnKey, cancels);
	const stop = () => turn.cancel();
	cancels.add(stop);
	let counted = true;
	const uncount = () => {
		if (!counted) return;
		counted = false;
		this.turnsIn.set(turnKey, Math.max(0, (this.turnsIn.get(turnKey) ?? 1) - 1));
		cancels.delete(stop);
		if (!cancels.size && this.turnCancels.get(turnKey) === cancels) this.turnCancels.delete(turnKey);
	};
	const turn: LiveTurn = { sink: null, missed: [], grace: null, ended: null, cancel: () => {}, startNow: () => {}, stopTask: () => {}, sendMessage: () => {}, input: options.input ? () => {} : undefined };
	this.liveTurns.set(p.turnId, turn);
	const send = (event: AgentEvent) => {
		if (turn.sink) return turn.sink.write(event);
		turn.missed.push(event);
		if (turn.missed.length <= TURN_MISSED_MAX) return;
		const delta = turn.missed.findIndex((e) => e.type === "text.delta");
		turn.missed.splice(delta === -1 ? 0 : delta, 1);
	};
	follow(turn);
	// A sealed sign-in or key is opened here, in this process, for this turn only (decision 22). Its refreshed
	// tokens go back sealed (`credentialReturns`), never in plain on the turn's stream.
	const sealedTurn = !!(p.sealedCredentials || p.sealedApiKey);
	if (p.accountId && p.sealTo?.length) this.sealTargets.set(p.accountId, p.sealTo);
	const opened: P = {
		...p,
		credentials: p.sealedCredentials ? await this.vault.open(p.sealedCredentials.sealed, p.sealedCredentials.aad) : p.credentials,
		apiKey: p.sealedApiKey ? await this.vault.open(p.sealedApiKey.sealed, p.sealedApiKey.aad) : p.apiKey,
		sealedCredentials: undefined,
		sealedApiKey: undefined,
	};
	const controls = start(prepare, opened, (event) => {
		if (sealedTurn && event.type === "credentials") return;
		send(event);
		if (event.type !== "done") return;
		if (!account) {
			// A remote session: its folder stays for review; no workspace here to rescan, watch or sync.
			uncount();
			turn.ended = event.code;
			if (!turn.sink) return;
			this.liveTurns.delete(p.turnId);
			turn.sink.end(event.code);
			return;
		}
		// What the turn left running is followed from now on, until it ends.
		// The box as a whole, with every member known now: the turn's processes are looked for as its member too.
		const spec = this.boxes.spec(account, container);
		if (event.background?.length) this.background.watch(spec, [p.turnId], event.background);
		this.testRuns.watch(spec);
		// A home being archived or removed is left alone: reopening its canvas now would report it missing.
		const gone = !this.homeExpected(p.workspaceId);
		// Whatever the agent wrote to canvas files or the spec is picked up now rather than at the next poll.
		void (gone ? Promise.resolve() : this.docs.rescan(ref).catch(() => {})).then(() => {
			// A prototype round the agent wrote to its manifest without `yard-canvas prototype` reaches its block now.
			if (!gone) {
				try {
					this.docs.followPrototypes(p.workspaceId, container);
				} catch (err) {
					log.warn("prototype_follow_failed", { turn: p.turnId, error: String(err) });
				}
			}
			uncount();
			if (!gone) {
				this.api.emit("git.changed", { workspaceId: p.workspaceId, container, repo: null });
				this.sync.schedule(account);
			}
			turn.ended = event.code;
			// No stream: the result waits for the API to attach again (or for the grace to run out).
			if (!turn.sink) return;
			this.liveTurns.delete(p.turnId);
			turn.sink.end(event.code);
		});
	});
	Object.assign(turn, controls);
}

/** An agent's interactive CLI on a PTY, registered as its terminal (`agent.terminal`), in a slot like a turn. */
function startTerminal(this: Runner, prepare: (emit: (event: AgentEvent) => void) => Promise<TurnBox>, p: AgentTerminalParams, send: (event: AgentEvent) => void): LiveControls {
	const terminal = new AgentTerminal(p.terminalId);
	// Until its CLI runs, a browser attaching to it waits (`pty.open`).
	this.startingTerminals.add(p.terminalId);
	const started = () => this.startingTerminals.delete(p.terminalId);
	const session = this.turns.runSession(
		prepare,
		p,
		(event) => {
			if (event.type === "done") started();
			send(event);
		},
		(ctx) =>
			terminal.run(ctx, { cols: p.cols, rows: p.rows }, (t) => {
				this.ptys.openWith(p.terminalId, () => t, () => {});
				started();
			}),
		{ headless: false },
	);
	return {
		cancel: session.cancel,
		startNow: session.startNow,
		stopTask: () => {},
		sendMessage: (_id, text) => terminal.type(text),
		input: (chunk) => {
			const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown; text?: unknown };
			if (c.type === "user_message" && typeof c.text === "string") terminal.type(c.text);
			else if (c.type === "interrupt") terminal.interrupt();
			else if (c.type === "input" && typeof c.data === "string") terminal.write(c.data);
			else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") terminal.resize(c.cols, c.rows);
			else if (c.type === "close") session.cancel();
		},
	};
}

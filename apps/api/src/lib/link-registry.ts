import { removedBoxCall } from "./removed-box-ops.ts";
import {
	apiMethods,
	type ApiMethod,
	type BoxStats,
	fitsLinkFrame,
	type HostStats,
	LINK_MAX_FRAME_BYTES,
	LinkCloseCode,
	type LinkMessage,
	type LinkPreviousExit,
	type MethodParams,
	type MethodResult,
	type RunnerCapabilities,
	APPROVAL_TIMEOUT_MS,
	OWNER_GATED,
	controlErrorText,
	type RunnerControlState,
	runnerEvents,
	type RunnerEvent,
	runnerMethods,
	type RunnerMethod,
	runnerStreams,
	type RunnerStream,
} from "@yard/shared/protocol";
import { boxLoad, combineLoad, hostLoad, type LoadLevel, NORMAL_LOAD, RequestError, type RunnerLoad, settleLoad } from "@yard/shared";
import type { z } from "zod";

const DEFAULT_TIMEOUT_MS = 30_000;
/** A connection that sent something this recently is live: both ends ping every 10 s. */
const ANSWERING_MS = 25_000;
/** Machine readings kept per runner (one per 10 s pong): CPU is their mean, so one spike between normal readings is not load. */
const HOST_READINGS = 3;
/** Box snapshots kept per runner (a new one every 30 s): a box's CPU is their mean. */
const BOX_READINGS = 2;

/** The mean of the numbers that are there; null while fewer than `want` readings are kept, or fewer than `known` of them have a number. */
function mean(values: (number | null)[], want: number, known = 1): number | null {
	const numbers = values.filter((v): v is number => v !== null);
	return values.length < want || numbers.length < known ? null : numbers.reduce((a, b) => a + b, 0) / numbers.length;
}

/**
 * Why a runner's link last went away, as far as the API can tell: it stopped answering (`silent`), a call it should
 * have answered quickly timed out (`not_answering`), its process started again (`restarted`, `restarted_oom` when its
 * container was killed for memory), or the socket just closed (`closed`).
 */
export type LinkLoss = "silent" | "not_answering" | "closed" | "restarted" | "restarted_oom";
/** How long a loss is still the explanation for a turn that ends cut off: the 5 minutes a turn waits, and some. */
const LOSS_KEPT_MS = 10 * 60_000;

/** A workspace's load changed (`workspaceId`), or the machine's did, which concerns every workspace on the runner (`workspaceId: null`). */
export interface LoadChange {
	runnerId: string;
	workspaceId: string | null;
	level: LoadLevel;
}

/** The transport half of a connected runner. Implemented by the WebSocket route. */
export interface RunnerSocket {
	send(message: LinkMessage): void;
	close(code: number, reason: string): void;
}

interface Connection {
	runnerId: string;
	socket: RunnerSocket;
	capabilities: RunnerCapabilities;
	version: string;
	/** The runner process (`hello.instance`); absent from runners older than 0.5.0. */
	instance?: string;
	/** The link protocol the runner said in its hello (3 and up: hosting). */
	protocol: number;
	connectedAt: number;
	/** When the runner last sent anything, and how long its last ping took to come back. */
	lastFrameAt: number;
	rttMs: number | null;
	/** How busy the runner's machine was at its last pong; null until it says (or from a runner older than 0.8.1). */
	host: HostStats | null;
	/** The last machine readings and box snapshots (by workspace id), newest last. */
	hostReadings: HostStats[];
	boxReadings: Record<string, BoxStats[]>[];
	/** What was decided from them, with hysteresis: the machine, and each workspace's limits. */
	machineLoad: RunnerLoad;
	limitsLoad: Map<string, RunnerLoad>;
}

interface Pending {
	runnerId: string;
	resolve(value: unknown): void;
	reject(error: Error): void;
	timer: ReturnType<typeof setTimeout>;
}

/** A stream the API opened on a runner. */
export interface RunnerStreamHandle {
	sid: string;
	runnerId: string;
	write(chunk: unknown): void;
	close(): void;
	onData(listener: (chunk: unknown) => void): void;
	onEnd(listener: (info: { code?: number; error?: string }) => void): void;
}

/** How many chunks a stream keeps for a listener that has not been attached yet. */
const EARLY_CHUNKS_MAX = 64;

interface OpenStream {
	runnerId: string;
	data: ((chunk: unknown) => void)[];
	end: ((info: { code?: number; error?: string }) => void)[];
	seq: number;
	closed: boolean;
	/** Chunks that arrived before anyone listened: a runner handler may write while the stream is still opening (a terminal replays its scrollback on attach). */
	early: unknown[];
	/** How the runner ended the stream, when that happened before anyone listened. */
	ended: { code?: number; error?: string } | null;
}

type ApiHandler<M extends ApiMethod> = (
	runnerId: string,
	params: z.output<(typeof apiMethods)[M]["params"]>,
) => Promise<z.input<(typeof apiMethods)[M]["result"]>> | z.input<(typeof apiMethods)[M]["result"]>;

type EventHandler<E extends RunnerEvent> = (runnerId: string, payload: z.output<(typeof runnerEvents)[E]>) => void | Promise<void>;

/** What git on the runner refuses on purpose: the state of the checkout is in the way, nothing is broken. */
const GIT_REFUSALS = new Set(["upstream_diverged", "git_operation_in_progress", "uncommitted_changes", "no_upstream", "nothing_to_abort", "nothing_to_finish", "unresolved_conflicts", "detached_head"]);

/** What hosting on a runner refuses on purpose (docs/hosting.md): the app or the runner is not in a state to do it. */
const HOSTING_REFUSALS = new Set(["no_docker", "proxy_down", "not_on_branch", "hosting_off", "edge_runs_no_apps", "source_unavailable", "not_the_edge", "network_in_use"]);
/** What hosting refuses about the request itself (the data browser's checks among them). */
const HOSTING_BAD_REQUESTS = new Set(["refused", "unknown_table", "read_only", "not_a_database", "unsupported", "source_too_large"]);

/** Thrown when a runner cannot be reached or refuses a call; maps to an HTTP status for route handlers. */
export class RunnerCallError extends RequestError {
	constructor(
		code: string,
		message: string,
		/** What the runner sent along with the error (a failed git command's detail, since 0.55.0); redacted there. */
		public readonly detail?: Record<string, unknown>,
	) {
		// Local control: the owner of the runner's machine paused it, or did not (yet) allow this. Said in their words.
		const control = controlErrorText(code);
		super(
			control !== null || code === "runner_updating"
				? 409
				: code === "runner_offline" || code === "runner_elsewhere"
				? 409
				: code === "timeout"
					? 504
					: code === "not_found"
						? 404
						: code === "too_large"
						? 413
						: code === "invalid_path" || code === "invalid_params" || code === "not_a_file" || HOSTING_BAD_REQUESTS.has(code)
							? 400
							: GIT_REFUSALS.has(code) || HOSTING_REFUSALS.has(code)
								? 409
								: // git ran and said no (a push GitHub rejected, a token without access): its words are the answer. Not a
									// 502: proxies in front take that for their own gateway error and answer without CORS headers.
									code === "git_failed" || code === "github_workflow_permission"
									? 422
									: 502,
			code,
			control && control !== message ? `${control} ${message}` : message,
		);
	}
}

/**
 * A link message as the text frame that goes on the wire. Throws `too_large` for one the runner link cannot carry
 * (`LINK_MAX_FRAME_BYTES`): sent, it would close the runner's whole link, not fail one call.
 */
export function linkFrame(message: LinkMessage): string {
	const text = JSON.stringify(message);
	if (fitsLinkFrame(text)) return text;
	const what = message.type === "rpc.req" ? message.method : message.type === "event" ? message.name : null;
	console.warn(JSON.stringify({ tag: "runner_frame_too_large", type: message.type, chars: text.length, limitBytes: LINK_MAX_FRAME_BYTES, ...(what ? { what } : {}) }));
	throw new RunnerCallError("too_large", `This ${what ?? message.type} message is larger than the link to the computer carries (${LINK_MAX_FRAME_BYTES / 1024 / 1024} MB).`);
}

/**
 * Every connected runner, and the RPC plumbing to them. Held in memory, so
 * the API runs as a single process for now (see docs/roadmap.md).
 */
export class LinkRegistry {
	private readonly connections = new Map<string, Connection>();
	private readonly pending = new Map<string, Pending>();
	private readonly streams = new Map<string, OpenStream>();
	// biome-ignore lint/suspicious/noExplicitAny: handlers are stored type-erased and validated at dispatch
	private readonly apiHandlers = new Map<string, (runnerId: string, params: any) => unknown>();
	// biome-ignore lint/suspicious/noExplicitAny: as above
	private readonly eventHandlers = new Map<string, ((runnerId: string, payload: any) => unknown)[]>();
	private readonly statusListeners: ((runnerId: string, online: boolean) => void | Promise<void>)[] = [];
	private readonly loadListeners: ((change: LoadChange) => void | Promise<void>)[] = [];
	private readonly boxesListeners: ((runnerId: string, workspaceIds: string[]) => void | Promise<void>)[] = [];
	/** Why each runner's link last went away, and the process (`hello.instance`) that held it last. */
	private readonly losses = new Map<string, { cause: LinkLoss; at: number }>();
	private readonly instances = new Map<string, string>();
	private nextId = 1;

	/**
	 * Several API processes (`Cluster`): which process holds a runner held elsewhere, and how to call it there.
	 * Unset with one process.
	 */
	elsewhere: { holder: (runnerId: string) => string | undefined; call: (instanceId: string, runnerId: string, method: string, params: unknown, timeoutMs: number) => Promise<unknown> } | null = null;

	/** Connected to this process, or (with several processes) to another one. */
	isOnline(runnerId: string): boolean {
		return this.connections.has(runnerId) || !!this.elsewhere?.holder(runnerId);
	}

	/** Connected to this process itself. */
	isLocal(runnerId: string): boolean {
		return this.connections.has(runnerId);
	}

	capabilities(runnerId: string): RunnerCapabilities | null {
		return this.connections.get(runnerId)?.capabilities ?? null;
	}

	/** The runner's owner changed its local control (`runner.control`): kept with its capabilities. */
	setControl(runnerId: string, control: RunnerControlState): void {
		const conn = this.connections.get(runnerId);
		if (conn?.capabilities) conn.capabilities = { ...conn.capabilities, control };
	}

	/**
	 * How long to wait for a call: a runner whose owner answers approvals on the machine (local control) may hold a
	 * gated call for up to APPROVAL_TIMEOUT_MS, so the call waits at least that long (and a little more) for its answer.
	 */
	private timeoutFor(runnerId: string, method: string, timeoutMs: number): number {
		const level = this.capabilities(runnerId)?.control?.level;
		return level && level !== "org" && OWNER_GATED.has(method) ? Math.max(timeoutMs, APPROVAL_TIMEOUT_MS + 30_000) : timeoutMs;
	}

	/** The link protocol of the runner connected to this process, or null when it is not. */
	protocol(runnerId: string): number | null {
		return this.connections.get(runnerId)?.protocol ?? null;
	}

	/** The version of the runner connected to this process, or null when it is not. */
	version(runnerId: string): string | null {
		return this.connections.get(runnerId)?.version ?? null;
	}

	onStatus(listener:(runnerId: string, online: boolean) => void | Promise<void>): void {
		this.statusListeners.push(listener);
	}

	/** Called only when a load level changes: a workspace's own limits, or the machine (for every workspace on it). */
	onLoad(listener: (change: LoadChange) => void | Promise<void>): void {
		this.loadListeners.push(listener);
	}

	/** Called when a runner's snapshot of its boxes changed, with the workspaces whose numbers moved. */
	onBoxes(listener: (runnerId: string, workspaceIds: string[]) => void | Promise<void>): void {
		this.boxesListeners.push(listener);
	}

	/**
	 * Registers a runner's socket. A newer connection for the same runner replaces the old one: the same process
	 * reconnecting (the old socket may not have noticed it is dead yet), or one whose old connection went quiet.
	 * Another process on the same token while the current one still answers is refused instead, with the host that
	 * holds the link; otherwise the two would take turns replacing each other and neither would stay reachable.
	 */
	attach(runnerId: string, socket: RunnerSocket, info: { capabilities: RunnerCapabilities; version: string; instance?: string; protocol?: number; previousExit?: LinkPreviousExit | null }): { ok: true } | { ok: false; heldBy: string } {
		const previous = this.connections.get(runnerId);
		if (previous && previous.socket !== socket && previous.instance && info.instance && previous.instance !== info.instance && Date.now() - previous.lastFrameAt < ANSWERING_MS) {
			return { ok: false, heldBy: previous.capabilities.hostname };
		}
		// A new process: whatever else the old link's end looked like, the runner started again.
		const before = this.instances.get(runnerId);
		if (info.previousExit) this.losses.set(runnerId, { cause: info.previousExit.oomKilled ? "restarted_oom" : "restarted", at: Date.now() });
		else if (before && info.instance && before !== info.instance) this.losses.set(runnerId, { cause: "restarted", at: Date.now() });
		if (info.instance) this.instances.set(runnerId, info.instance);
		const { previousExit: _previousExit, ...kept } = info;
		if (previous && previous.socket !== socket) {
			this.failRunner(runnerId, "superseded");
			previous.socket.close(4009, "superseded by a newer connection");
		}
		this.connections.set(runnerId, { runnerId, socket, ...kept, protocol: info.protocol ?? 2, connectedAt: Date.now(), lastFrameAt: Date.now(), rttMs: null, host: null, hostReadings: [], boxReadings: [], machineLoad: NORMAL_LOAD, limitsLoad: new Map() });
		if (!previous) for (const l of this.statusListeners) void l(runnerId, true);
		return { ok: true };
	}

	/**
	 * The runner said something; `rttMs` when it was the answer to a ping, with `host` when it reports its machine
	 * and `boxes` when it reports its boxes against their limits.
	 */
	heard(runnerId: string, socket: RunnerSocket, rttMs?: number, host?: HostStats, boxes?: Record<string, BoxStats[]>): void {
		const conn = this.connections.get(runnerId);
		if (!conn || conn.socket !== socket) return;
		conn.lastFrameAt = Date.now();
		if (rttMs !== undefined) conn.rttMs = rttMs;
		if (host) {
			conn.host = host;
			conn.hostReadings = [...conn.hostReadings, host].slice(-HOST_READINGS);
		}
		// Every pong carries the runner's latest snapshot, which changes every 30 s: only a new one is a new reading.
		const previous = conn.boxReadings.at(-1);
		if (boxes && JSON.stringify(boxes) !== JSON.stringify(previous)) {
			conn.boxReadings = [...conn.boxReadings, boxes].slice(-BOX_READINGS);
			const moved = [...new Set([...Object.keys(boxes), ...Object.keys(previous ?? {})])].filter((id) => JSON.stringify(boxes[id]) !== JSON.stringify(previous?.[id]));
			if (moved.length) for (const l of this.boxesListeners) void l(runnerId, moved);
		}
		if (host || boxes) this.settle(conn);
	}

	/** Why the runner's link last went away, when that happened since `since` (and not too long ago). */
	lossCause(runnerId: string, since = 0): LinkLoss | null {
		const loss = this.losses.get(runnerId);
		return loss && loss.at >= since && Date.now() - loss.at <= LOSS_KEPT_MS ? loss.cause : null;
	}

	/** The machine as its kept readings say: CPU averaged, everything else as last read. */
	private smoothHost(conn: Connection): HostStats | null {
		const last = conn.hostReadings.at(-1);
		return last ? { ...last, cpuPercent: mean(conn.hostReadings.map((h) => h.cpuPercent), HOST_READINGS) } : null;
	}

	/** A workspace's boxes as the kept snapshots say: CPU averaged per box, memory as last read. */
	private smoothBoxes(conn: Connection, workspaceId: string): BoxStats[] {
		const latest = conn.boxReadings.at(-1)?.[workspaceId] ?? [];
		return latest.map((box) => ({ ...box, cpuPercent: mean(conn.boxReadings.map((r) => r[workspaceId]?.find((b) => b.container === box.container)?.cpuPercent ?? null), BOX_READINGS, BOX_READINGS) }));
	}

	/** Decides the levels again and tells the listeners what changed. */
	private settle(conn: Connection): void {
		const changes: LoadChange[] = [];
		const host = this.smoothHost(conn);
		const machine = settleLoad(conn.machineLoad.level, (slack) => hostLoad(host, conn.capabilities.cpus, slack));
		if (machine.level !== conn.machineLoad.level) changes.push({ runnerId: conn.runnerId, workspaceId: null, level: machine.level });
		conn.machineLoad = machine;
		const workspaces = new Set([...conn.limitsLoad.keys(), ...Object.keys(conn.boxReadings.at(-1) ?? {})]);
		for (const workspaceId of workspaces) {
			const was = conn.limitsLoad.get(workspaceId) ?? NORMAL_LOAD;
			const boxes = this.smoothBoxes(conn, workspaceId);
			const now = settleLoad(was.level, (slack) => boxLoad(boxes, slack));
			if (now.level !== was.level) changes.push({ runnerId: conn.runnerId, workspaceId, level: combineLoad(machine, now).level });
			if (now.level === "normal") conn.limitsLoad.delete(workspaceId);
			else conn.limitsLoad.set(workspaceId, now);
		}
		for (const change of changes) for (const l of this.loadListeners) void l(change);
	}

	/** How close a workspace on this runner is to a limit, the machine's or its own; null when the runner is not connected here. */
	load(runnerId: string, workspaceId: string): RunnerLoad | null {
		const conn = this.connections.get(runnerId);
		return conn ? combineLoad(conn.machineLoad, conn.limitsLoad.get(workspaceId) ?? NORMAL_LOAD) : null;
	}

	/** A workspace's boxes as last measured; null when the runner does not report them. */
	boxes(runnerId: string, workspaceId: string): BoxStats[] | null {
		const last = this.connections.get(runnerId)?.boxReadings.at(-1);
		return last ? (last[workspaceId] ?? []) : null;
	}

	/** How the link to a runner is doing, or null when it is not connected. */
	health(runnerId: string): { rttMs: number | null; quietMs: number; host: HostStats | null } | null {
		const conn = this.connections.get(runnerId);
		return conn ? { rttMs: conn.rttMs, quietMs: Date.now() - conn.lastFrameAt, host: conn.host } : null;
	}

	/** Drops a runner's connection (it was deleted, or its token revoked). */
	disconnect(runnerId: string, reason: string): void {
		this.connections.get(runnerId)?.socket.close(4003, reason);
	}

	/**
	 * Gives up on a runner that is connected but not answering: the socket is
	 * closed with a code the runner reconnects on, so it is shown offline now
	 * rather than when the silence check gets to it.
	 */
	drop(runnerId: string, reason: string, code: number = LinkCloseCode.helloTimeout): void {
		this.connections.get(runnerId)?.socket.close(code, reason);
	}

	/** Called when a runner's socket closes, with its close code. Ignored if a newer socket already took over. */
	detach(runnerId: string, socket: RunnerSocket, closeCode?: number): void {
		if (this.connections.get(runnerId)?.socket !== socket) return;
		this.connections.delete(runnerId);
		this.losses.set(runnerId, { cause: closeCode === LinkCloseCode.silent ? "silent" : closeCode === LinkCloseCode.notAnswering ? "not_answering" : "closed", at: Date.now() });
		this.failRunner(runnerId, "runner_offline");
		for (const l of this.statusListeners) void l(runnerId, false);
	}

	private failRunner(runnerId: string, code: string): void {
		for (const [id, p] of this.pending) {
			if (p.runnerId !== runnerId) continue;
			clearTimeout(p.timer);
			this.pending.delete(id);
			p.reject(new RunnerCallError("runner_offline", "The computer disconnected."));
		}
		for (const [sid, stream] of this.streams) {
			if (stream.runnerId !== runnerId) continue;
			this.streams.delete(sid);
			stream.closed = true;
			for (const l of stream.end) l({ error: code });
		}
	}

	/**
	 * The GitHub host (`GITHUB_WEB_URL`). Every GitHub token sent to a runner (`auth` on git calls, `github` on turns
	 * and terminals) carries it, and `askpass.sh` in the box hands the token to that host only.
	 */
	gitHost: string | null = null;

	private withGitHost(params: unknown): unknown {
		if (!this.gitHost || !params || typeof params !== "object") return params;
		const p = params as { auth?: { token?: string; host?: string }; github?: { token?: string; host?: string } };
		const stamp = (v: { token?: string; host?: string } | undefined) => (v?.token && !v.host ? { ...v, host: this.gitHost! } : v);
		if (!p.auth?.token && !p.github?.token) return params;
		return { ...p, ...(p.auth ? { auth: stamp(p.auth) } : {}), ...(p.github ? { github: stamp(p.github) } : {}) };
	}

	private request(runnerId: string, method: string, rawParams: unknown, askedMs: number, id = `a${this.nextId++}`): Promise<{ id: string; result: unknown }> {
		const params = this.withGitHost(rawParams);
		const timeoutMs = this.timeoutFor(runnerId, method, askedMs);
		// Held by another API process: the call goes there (not for streams, whose frames must stay on one process).
		const holder = this.connections.has(runnerId) ? undefined : this.elsewhere?.holder(runnerId);
		if (holder && this.elsewhere) {
			return this.elsewhere.call(holder, runnerId, method, params, timeoutMs).then(
				(result) => ({ id, result }),
				(err: { code?: string; message?: string }) => Promise.reject(new RunnerCallError(err.code ?? "runner_error", err.message ?? "The call to the computer failed.")),
			);
		}
		return new Promise((resolve, reject) => {
			const conn = this.connections.get(runnerId);
			if (!conn) return reject(new RunnerCallError("runner_offline", "The computer for this workspace is offline."));
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new RunnerCallError("timeout", `The computer did not answer ${method} in time.`));
			}, timeoutMs);
			this.pending.set(id, { runnerId, resolve: (result) => resolve({ id, result }), reject, timer });
			try {
				conn.socket.send({ type: "rpc.req", id, method, params });
			} catch (err) {
				// Too large for the link (`linkFrame`): this call fails, the runner's link stays up.
				clearTimeout(timer);
				this.pending.delete(id);
				reject(err instanceof RunnerCallError ? err : new RunnerCallError("runner_error", String(err)));
			}
		});
	}

	/** Calls a method on a runner. Params and result are validated against the protocol. */
	async call<M extends RunnerMethod>(
		runnerId: string,
		method: M,
		params: MethodParams<typeof runnerMethods, M>,
		options: { timeoutMs?: number } = {},
	): Promise<MethodResult<typeof runnerMethods, M>> {
		const { result } = await this.request(runnerId, method, params, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
		const parsed = runnerMethods[method].result.safeParse(result);
		if (!parsed.success) throw new RunnerCallError("invalid_result", `The computer returned an unexpected result for ${method}.`);
		return parsed.data as MethodResult<typeof runnerMethods, M>;
	}

	/** Opens a bidirectional stream on a runner (terminal, agent turn, login). */
	async openStream<S extends RunnerStream>(runnerId: string, method: S, params: z.input<(typeof runnerStreams)[S]>, options: { timeoutMs?: number } = {}): Promise<RunnerStreamHandle> {
		const conn = this.connections.get(runnerId);
		if (!conn && this.elsewhere?.holder(runnerId)) throw new RunnerCallError("runner_elsewhere", "This computer is connected to another API process; open this workspace again to be routed there.");
		if (!conn) throw new RunnerCallError("runner_offline", "The computer for this workspace is offline.");
		// The stream is registered under its id before the request leaves, so no early chunk is lost.
		const sid = `a${this.nextId++}`;
		const state: OpenStream = { runnerId, data: [], end: [], seq: 0, closed: false, early: [], ended: null };
		this.streams.set(sid, state);
		try {
			await this.request(runnerId, method, params, options.timeoutMs ?? DEFAULT_TIMEOUT_MS, sid);
		} catch (err) {
			this.streams.delete(sid);
			throw err;
		}
		return {
			sid,
			runnerId,
			write: (chunk) => {
				if (!state.closed) this.connections.get(runnerId)?.socket.send({ type: "stream.data", sid, seq: state.seq++, chunk });
			},
			close: () => {
				if (state.closed) return;
				state.closed = true;
				this.streams.delete(sid);
				this.connections.get(runnerId)?.socket.send({ type: "stream.end", sid });
			},
			onData: (listener) => {
				state.data.push(listener);
				for (const chunk of state.early.splice(0)) listener(chunk);
			},
			onEnd: (listener) => {
				state.end.push(listener);
				if (state.ended) listener(state.ended);
			},
		};
	}

	/** Handles a method runners may call on the API. */
	handle<M extends ApiMethod>(method: M, handler: ApiHandler<M>): void {
		this.apiHandlers.set(method, handler);
	}

	/** Subscribes to an event runners emit. */
	on<E extends RunnerEvent>(name: E, handler: EventHandler<E>): void {
		const list = this.eventHandlers.get(name) ?? [];
		list.push(handler);
		this.eventHandlers.set(name, list);
	}

	/** Dispatches one frame received from a runner. */
	async receive(runnerId: string, message: LinkMessage): Promise<void> {
		const conn = this.connections.get(runnerId);
		if (!conn) return;
		switch (message.type) {
			case "rpc.res": {
				const p = this.pending.get(message.id);
				if (!p || p.runnerId !== runnerId) return;
				this.pending.delete(message.id);
				clearTimeout(p.timer);
				if (message.ok) p.resolve(message.result);
				else p.reject(new RunnerCallError(message.error?.code ?? "runner_error", message.error?.message ?? "The computer reported an error.", message.error?.detail));
				return;
			}
			case "rpc.req": {
				const def = (apiMethods as Record<string, { params: z.ZodType }>)[message.method];
				const handler = this.apiHandlers.get(message.method);
				const reply = (ok: boolean, body: unknown) =>
					conn.socket.send(ok ? { type: "rpc.res", id: message.id, ok: true, result: body } : { type: "rpc.res", id: message.id, ok: false, error: body as { code: string; message: string } });
				if (!def || !handler) return reply(false, { code: "unknown_method", message: `unknown method ${message.method}` });
				const params = def.params.safeParse(message.params);
				// An older runner's `yard` still has commands that are gone: it is told to update, not "invalid params".
				const gone = message.method === "box.call" && !params.success ? removedBoxCall(message.params) : null;
				if (gone) return reply(true, gone);
				if (!params.success) return reply(false, { code: "invalid_params", message: params.error.issues[0]?.message ?? "invalid params" });
				try {
					reply(true, await handler(runnerId, params.data));
				} catch (err) {
					const code = err instanceof RequestError ? err.code : "internal";
					if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "runner_request_failed", method: message.method, error: String(err) }));
					reply(false, { code, message: err instanceof Error ? err.message : String(err) });
				}
				return;
			}
			case "stream.data": {
				const stream = this.streams.get(message.sid);
				if (stream?.runnerId !== runnerId) return;
				if (stream.data.length === 0) {
					// Nobody is listening yet (the open request has not returned): keep a bounded backlog for the first listener.
					if (stream.early.length < EARLY_CHUNKS_MAX) stream.early.push(message.chunk);
				} else for (const l of stream.data) l(message.chunk);
				return;
			}
			case "stream.end": {
				const stream = this.streams.get(message.sid);
				if (stream?.runnerId !== runnerId) return;
				this.streams.delete(message.sid);
				stream.closed = true;
				stream.ended = { code: message.code, error: message.error };
				for (const l of stream.end) l(stream.ended);
				return;
			}
			case "event": {
				const schema = (runnerEvents as Record<string, z.ZodType>)[message.name];
				if (!schema) return;
				const payload = schema.safeParse(message.payload);
				if (!payload.success) return;
				for (const handler of this.eventHandlers.get(message.name) ?? []) {
					try {
						await handler(runnerId, payload.data);
					} catch (err) {
						console.error(JSON.stringify({ tag: "runner_event_failed", event: message.name, error: String(err) }));
					}
				}
				return;
			}
			default:
				return;
		}
	}
}

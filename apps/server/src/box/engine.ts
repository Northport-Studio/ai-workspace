import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExecHandle } from "./driver.ts";

/**
 * The Docker Engine API over its unix socket, for the calls the runner makes all the time: a command in a box
 * (`docker exec`) and a box's numbers (`docker stats`). Each was a `docker` process; here it is a request to the
 * daemon. Whatever the socket cannot do (it is not a unix one, it does not answer, the call is interactive) still goes
 * through the CLI: the caller hands a fallback, and nothing else changes.
 */

/** One box as `docker stats` reports it, read from either the CLI or the Engine API. */
export interface DockerStatsRow {
	name: string;
	cpuPercent: number | null;
	memBytes: number | null;
	memLimitBytes: number | null;
	netRxBytes: number | null;
	netTxBytes: number | null;
	pids: number | null;
}

/** A command for `POST /containers/{id}/exec`: what `docker exec` arguments say, as fields. */
export interface EngineExecPlan {
	container: string;
	cmd: string[];
	env: string[];
	workdir?: string;
	user?: string;
}

/**
 * `docker exec` arguments (`buildExecArgs`) as an Engine API command, so the CLI and the API run exactly the same
 * thing. Null for a flag it does not know: that call keeps the CLI.
 */
export function planFromExecArgs(args: string[]): EngineExecPlan | null {
	if (args[0] !== "exec") return null;
	const plan: EngineExecPlan = { container: "", cmd: [], env: [] };
	let i = 1;
	for (; i < args.length && args[i]!.startsWith("-"); i++) {
		const flag = args[i];
		if (flag === "-i") continue;
		const value = args[++i];
		if (value === undefined) return null;
		if (flag === "-u") plan.user = value;
		else if (flag === "-w") plan.workdir = value;
		else if (flag === "-e") plan.env.push(value);
		else return null;
	}
	if (i >= args.length) return null;
	plan.container = args[i]!;
	plan.cmd = args.slice(i + 1);
	return plan;
}

/**
 * The unix socket the `docker` CLI talks to, worked out as the CLI does: `DOCKER_HOST`, else the current context
 * (`DOCKER_CONTEXT` or `currentContext` in its config), else `/var/run/docker.sock`. Null when the CLI talks to
 * something else (tcp, ssh, a Windows pipe): then every call goes through the CLI.
 */
export function dockerSocket(env: Record<string, string | undefined> = process.env, home = homedir(), platform = process.platform): string | null {
	const unix = (host: unknown) => (typeof host === "string" && host.startsWith("unix://") ? host.slice("unix://".length) : null);
	const host = env.DOCKER_HOST?.trim();
	if (host) return unix(host);
	if (platform === "win32") return null;
	const configDir = env.DOCKER_CONFIG?.trim() || join(home, ".docker");
	let context = env.DOCKER_CONTEXT?.trim();
	if (!context) {
		try {
			context = (JSON.parse(readFileSync(join(configDir, "config.json"), "utf8")) as { currentContext?: string }).currentContext;
		} catch {
			// No config: the default context.
		}
	}
	if (context && context !== "default") {
		try {
			const meta = JSON.parse(readFileSync(join(configDir, "contexts", "meta", createHash("sha256").update(context).digest("hex"), "meta.json"), "utf8")) as { Endpoints?: { docker?: { Host?: string } } };
			return unix(meta.Endpoints?.docker?.Host);
		} catch {
			return null;
		}
	}
	return "/var/run/docker.sock";
}

/**
 * Splits Docker's multiplexed stream (a non-TTY exec's output): frames of an 8-byte header (stream type, three zero
 * bytes, big-endian payload length) and the payload. Type 2 is stderr; 1 (and 0) stdout. Chunks may cut a frame anywhere.
 */
export class Demuxer {
	private pending: Uint8Array = new Uint8Array(0);

	constructor(private readonly emit: (stream: "stdout" | "stderr", payload: Uint8Array) => void) {}

	push(chunk: Uint8Array): void {
		let buf = this.pending.length ? concat(this.pending, chunk) : chunk;
		while (buf.length >= 8) {
			const size = ((buf[4]! << 24) >>> 0) + (buf[5]! << 16) + (buf[6]! << 8) + buf[7]!;
			if (buf.length < 8 + size) break;
			if (size > 0) this.emit(buf[0] === 2 ? "stderr" : "stdout", buf.slice(8, 8 + size));
			buf = buf.subarray(8 + size);
		}
		this.pending = buf.length ? buf.slice() : new Uint8Array(0);
	}
}

const concat = (a: Uint8Array, b: Uint8Array) => {
	const out = new Uint8Array(a.length + b.length);
	out.set(a);
	out.set(b, a.length);
	return out;
};

/** `docker stats`'s numbers from `GET /containers/{id}/stats?stream=false`, computed as the CLI computes them. Null for a stopped box. */
export function statsRow(name: string, s: EngineStats): DockerStatsRow | null {
	if (!s.read || s.read.startsWith("0001-")) return null;
	const cpu = s.cpu_stats;
	const pre = s.precpu_stats;
	const cpuDelta = (cpu?.cpu_usage?.total_usage ?? 0) - (pre?.cpu_usage?.total_usage ?? 0);
	const systemDelta = (cpu?.system_cpu_usage ?? 0) - (pre?.system_cpu_usage ?? 0);
	const online = cpu?.online_cpus || cpu?.cpu_usage?.percpu_usage?.length || 0;
	const cpuPercent = systemDelta > 0 && cpuDelta > 0 ? (cpuDelta / systemDelta) * online * 100 : 0;
	const mem = s.memory_stats;
	// The CLI leaves out the page cache the kernel can drop: `inactive_file` (cgroup v2) or `total_inactive_file` (v1).
	const inactive = mem?.stats?.inactive_file ?? mem?.stats?.total_inactive_file ?? 0;
	const memBytes = mem?.usage === undefined ? null : inactive < mem.usage ? mem.usage - inactive : mem.usage;
	const nets = Object.values(s.networks ?? {});
	return {
		name,
		cpuPercent: Math.round(cpuPercent * 100) / 100,
		memBytes,
		memLimitBytes: mem?.limit ?? null,
		netRxBytes: s.networks ? nets.reduce((sum, n) => sum + (n.rx_bytes ?? 0), 0) : null,
		netTxBytes: s.networks ? nets.reduce((sum, n) => sum + (n.tx_bytes ?? 0), 0) : null,
		pids: s.pids_stats?.current ?? null,
	};
}

/** The part of the Engine API's stats document `statsRow` reads. */
export interface EngineStats {
	read?: string;
	cpu_stats?: { cpu_usage?: { total_usage?: number; percpu_usage?: number[] }; system_cpu_usage?: number; online_cpus?: number };
	precpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number };
	memory_stats?: { usage?: number; limit?: number; stats?: { inactive_file?: number; total_inactive_file?: number } };
	networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
	pids_stats?: { current?: number };
}

/** A request that never reached the daemon: the caller may still use the CLI, since nothing ran. */
class Unreachable extends Error {}

/** How long a failed ping keeps every call on the CLI before the socket is tried again. */
const RECHECK_MS = 60_000;

export class DockerEngine {
	private probe: Promise<boolean> | null = null;
	private failedAt = 0;

	constructor(readonly socket: string | null) {}

	/** Whether the daemon answers on the socket (`GET /_ping`). Remembered; asked again a minute after a failure. */
	reachable(): Promise<boolean> {
		if (!this.socket) return Promise.resolve(false);
		if (!this.probe || (this.failedAt && Date.now() - this.failedAt > RECHECK_MS)) {
			this.failedAt = 0;
			this.probe = this.request("GET", "/_ping", undefined, 3_000)
				.then(async (res) => res.ok && (await res.text()).trim() === "OK")
				.catch(() => false)
				.then((ok) => {
					if (!ok) this.failedAt = Date.now();
					return ok;
				});
		}
		return this.probe;
	}

	/** The socket stopped answering (the daemon restarted): ping again before the next call. */
	private lost(): void {
		this.probe = null;
	}

	private async request(method: string, path: string, body?: unknown, timeoutMs = 20_000): Promise<Response> {
		try {
			return await fetch(`http://docker${path}`, {
				method,
				unix: this.socket ?? undefined,
				headers: body === undefined ? undefined : { "Content-Type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: AbortSignal.timeout(timeoutMs),
			});
		} catch (err) {
			if (err instanceof Error && err.name === "TimeoutError") throw err;
			throw new Unreachable(err instanceof Error ? err.message : String(err));
		}
	}

	/**
	 * `docker stats --no-stream` for these containers: the running ones among them, by name. One request per
	 * container, side by side; the daemon takes two samples about a second apart for the CPU figure, as the CLI's does.
	 * Throws when the daemon cannot be asked.
	 */
	async stats(names: string[]): Promise<DockerStatsRow[]> {
		const rows = await Promise.all(
			names.map(async (name) => {
				let res: Response;
				try {
					res = await this.request("GET", `/containers/${encodeURIComponent(name)}/stats?stream=false`);
				} catch (err) {
					if (err instanceof Unreachable) this.lost();
					throw err;
				}
				// No such container, or not running: `docker stats` would not list it either.
				if (res.status === 404 || res.status === 409) return null;
				if (!res.ok) throw new Error(`stats ${name}: ${res.status} ${await res.text()}`);
				return statsRow(name, (await res.json()) as EngineStats);
			}),
		);
		return rows.filter((row): row is DockerStatsRow => row !== null);
	}

	/**
	 * `docker exec` without a terminal: create the exec, start it on a raw connection (the daemon hijacks it and sends
	 * the multiplexed stream; `stdin` is written, then the write side closed for EOF), then read its exit code. When the
	 * socket does not answer, `fallback` (the CLI) runs instead and its handle is passed through.
	 *
	 * `kill` drops the connection, as killing the `docker exec` client does: `exited` says 128 + the signal.
	 */
	exec(plan: EngineExecPlan, stdin: string | undefined, fallback: () => ExecHandle): ExecHandle {
		const out = pipe();
		const err = pipe();
		let killed: number | null = null;
		let stopRun: (() => void) | null = null;
		let settle: (code: number) => void = () => {};
		const exited = new Promise<number>((resolve) => {
			settle = (code) => {
				out.close();
				err.close();
				resolve(code);
			};
		});
		const daemonError = (message: string) => {
			err.push(new TextEncoder().encode(`Error response from daemon: ${message.trim()}\n`));
			settle(1);
		};
		const useCli = () => {
			const handle = fallback();
			stopRun = () => handle.kill(killed ?? undefined);
			void Promise.all([forward(handle.stdout, out), forward(handle.stderr, err)]).then(async () => settle(await handle.exited));
		};
		void (async () => {
			const reachable = await this.reachable();
			if (killed !== null) return;
			if (!reachable) return useCli();
			let id: string;
			try {
				const created = await this.request("POST", `/containers/${encodeURIComponent(plan.container)}/exec`, {
					AttachStdin: stdin !== undefined,
					AttachStdout: true,
					AttachStderr: true,
					Tty: false,
					Cmd: plan.cmd,
					Env: plan.env,
					...(plan.workdir ? { WorkingDir: plan.workdir } : {}),
					...(plan.user ? { User: plan.user } : {}),
				});
				if (!created.ok) return daemonError(await errorMessage(created));
				id = ((await created.json()) as { Id: string }).Id;
			} catch (e) {
				if (e instanceof Unreachable) {
					this.lost();
					return killed === null ? useCli() : undefined;
				}
				return daemonError(e instanceof Error ? e.message : String(e));
			}
			if (killed !== null) return;
			const started = await this.start(id, stdin, out, err, (stop) => {
				stopRun = stop;
				if (killed !== null) stop();
			}).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
			if (killed !== null) return;
			if (started instanceof Error) return daemonError(started.message);
			settle(await this.exitCode(id));
		})();
		return {
			stdout: out.stream,
			stderr: err.stream,
			exited,
			kill: (signal) => {
				if (killed !== null) return;
				killed = signal ?? 15;
				if (stopRun) stopRun();
				settle(128 + killed);
			},
		};
	}

	/** `POST /exec/{id}/start` on a connection of its own, demultiplexed into `out` and `err` until the daemon closes it. */
	private start(id: string, stdin: string | undefined, out: Pipe, err: Pipe, onStop: (stop: () => void) => void): Promise<void> {
		const body = JSON.stringify({ Detach: false, Tty: false });
		const request = `POST /exec/${id}/start HTTP/1.1\r\nHost: docker\r\nContent-Type: application/json\r\nConnection: Upgrade\r\nUpgrade: tcp\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
		const demux = new Demuxer((stream, payload) => (stream === "stderr" ? err : out).push(payload));
		let head: Uint8Array | null = new Uint8Array(0);
		let failure: { status: number; body: string } | null = null;
		let toWrite = stdin === undefined ? null : Buffer.from(stdin, "utf8");
		return new Promise<void>((resolve, reject) => {
			const flush = (socket: { write(data: Uint8Array): number; shutdown(): void }) => {
				if (!toWrite) return;
				const wrote = toWrite.length ? socket.write(toWrite) : 0;
				toWrite = toWrite.subarray(Math.max(0, wrote));
				// All of stdin handed over: close the write side, which the process reads as end of input. On Bun 1.4 it is
				// `shutdown()` that sends only a FIN and keeps reading (`shutdown(true)` stops the reading side instead, and
				// `end()` closes both); the stdin test against the fake daemon catches a change.
				if (toWrite.length === 0) {
					toWrite = null;
					socket.shutdown();
				}
			};
			Bun.connect({
				unix: this.socket!,
				// Closing the write side after stdin must leave the read side open for the output.
				allowHalfOpen: true,
				socket: {
					open(socket) {
						socket.write(request);
					},
					data(socket, chunk) {
						if (failure) {
							failure.body += Buffer.from(chunk).toString("utf8");
							return;
						}
						if (head === null) return demux.push(chunk);
						head = concat(head, chunk);
						const end = Buffer.from(head).indexOf("\r\n\r\n");
						if (end < 0) return;
						const status = Number(Buffer.from(head.subarray(0, end)).toString("latin1").split(" ")[1]);
						const rest = head.subarray(end + 4);
						head = null;
						if (status !== 101 && status !== 200) {
							failure = { status, body: Buffer.from(rest).toString("utf8") };
							return;
						}
						if (rest.length) demux.push(rest);
						flush(socket);
					},
					drain(socket) {
						flush(socket);
					},
					// The daemon is done (the command ended): close our side too, which brings `close`.
					end(socket) {
						socket.end();
					},
					close() {
						if (failure) reject(new Error(errorText(failure.body) || `exec start failed: ${failure.status}`));
						else resolve();
					},
					error(_socket, e) {
						reject(e);
					},
				},
			})
				.then((socket) => onStop(() => socket.terminate()))
				.catch(reject);
		});
	}

	/** `GET /exec/{id}/json`: the exit code, once the daemon has it (it can lag the end of the stream a little). */
	private async exitCode(id: string): Promise<number> {
		for (let attempt = 0; attempt < 50; attempt++) {
			try {
				const res = await this.request("GET", `/exec/${id}/json`, undefined, 5_000);
				if (!res.ok) return 1;
				const info = (await res.json()) as { Running?: boolean; ExitCode?: number | null };
				if (!info.Running && typeof info.ExitCode === "number") return info.ExitCode;
			} catch {
				return 1;
			}
			await Bun.sleep(20);
		}
		return 1;
	}
}

/** What a failed Engine API call says (`{"message": …}`), for the error the CLI would print. */
async function errorMessage(res: Response): Promise<string> {
	return errorText(await res.text().catch(() => "")) || `${res.status} ${res.statusText}`;
}

function errorText(body: string): string {
	try {
		return String((JSON.parse(body) as { message?: string }).message ?? "");
	} catch {
		return body.trim();
	}
}

interface Pipe {
	stream: ReadableStream<Uint8Array>;
	push(chunk: Uint8Array): void;
	close(): void;
}

/** A readable stream fed by hand; pushes after `close` are dropped. */
function pipe(): Pipe {
	let controller!: ReadableStreamDefaultController<Uint8Array>;
	let closed = false;
	const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
	return {
		stream,
		push: (chunk) => {
			if (!closed) controller.enqueue(chunk);
		},
		close: () => {
			if (closed) return;
			closed = true;
			controller.close();
		},
	};
}

async function forward(from: ReadableStream<Uint8Array>, to: Pipe): Promise<void> {
	const reader = from.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			to.push(value);
		}
	} catch {
		// The process went away: `exited` says how.
	}
}

let shared: DockerEngine | null = null;

/** The engine for the socket the `docker` CLI uses, made once per process. */
export function dockerEngine(): DockerEngine {
	shared ??= new DockerEngine(dockerSocket());
	return shared;
}

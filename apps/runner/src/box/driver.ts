/**
 * A "box" is the isolated environment code runs in: one per workspace and
 * one per task container. The Docker driver is the real one. The process
 * driver runs commands directly on the host with no isolation and exists
 * only so tests can run where Docker is unavailable.
 */
export interface BoxSpec {
	/** `ws-<workspaceId>` or `ctr-<workspaceId>-<slug>`. */
	id: string;
	kind: "workspace" | "container";
	workspaceId: string;
	container: string | null;
	/** POSIX account the box runs as. */
	user: string;
	group: string;
	uid: number;
	gid: number;
	/** Workspace home on the host. A Docker box sees it at `/home/<user>` (and at this path too, see `buildRunArgs`). */
	home: string;
	/** Default working directory. */
	workdir: string;
	/** Host directory mounted at /run/yard (FIFOs, per-turn credentials). */
	runDir: string;
	gpu: boolean;
	/** The machine's `/dev/kvm` is handed to the box (an Android emulator); `gid` owns it on the host. Unset: no device. */
	kvm?: { gid: number };
	/** The host's X display to share with the box (desktop runners that opted in). */
	hostDisplay?: string;
	env: Record<string, string>;
	/** What the box calls itself. Unset: Docker's container id. */
	hostname?: string;
	limits: { memory?: string; cpus?: string; pids?: number; /** `/dev/shm`, as `--shm-size` takes it (`1024m`). */ shm?: string };
	/** The host's LXCFS directory (`/var/lib/lxcfs`), when it has one: `/proc`'s CPU and memory files in the box then show the box's limits. */
	lxcfs?: string;
	/**
	 * "Docker inside containers" is on for the workspace: the host directory with its Docker sidecar's socket, and the
	 * network the box shares with the sidecar (`docker-sidecar.ts`). Unset: the box has no Docker at all.
	 */
	docker?: { socketDir: string; network: string };
}

export interface ExecOptions {
	cwd?: string;
	env?: Record<string, string>;
	/** Written to stdin, which is then closed. */
	stdin?: string;
	/** Keep stdin open for interactive use. */
	interactive?: boolean;
	/**
	 * Run in a container of its own (a git job), not in the box: the box's user, files and network, but its own process
	 * namespace and no run directory, so nothing in the box can read the command's environment (a token) from `/proc`.
	 * The process driver has no namespaces and runs it in place.
	 */
	isolated?: boolean;
}

export interface ExecHandle {
	stdout: ReadableStream<Uint8Array>;
	stderr: ReadableStream<Uint8Array>;
	/** Present when `interactive` was requested. */
	write?(data: string | Uint8Array): void;
	/** Resolves once everything written so far has been handed to the process. */
	drain?(): Promise<void>;
	closeStdin?(): void;
	exited: Promise<number>;
	kill(signal?: number): void;
}

/** What a box's cgroup says about its memory: the limit (null: none), the peak since it started, and how many processes the kernel ended for memory. */
export interface BoxMemory {
	limitBytes: number | null;
	peakBytes: number | null;
	oomKills: number;
}

export interface BoxDriver {
	readonly name: "docker" | "process";
	/** Path, as seen inside the box, of the helper scripts (yard-pty.py, askpass.sh). */
	readonly toolsDir: string;
	/** Path, as seen inside the box, of the directory mounted from `spec.runDir`. */
	runPath(spec: BoxSpec): string;
	/** A host path under the workspace home as it should be shown inside the box: the working directory of terminals and agents. */
	boxPath(spec: BoxSpec, hostPath: string): string;
	ensure(spec: BoxSpec): Promise<void>;
	exec(spec: BoxSpec, argv: string[], options?: ExecOptions): ExecHandle;
	stop(id: string): Promise<void>;
	remove(id: string): Promise<void>;
	running(id: string): Promise<boolean>;
	/** Ids of boxes that exist from a previous run. */
	list(): Promise<string[]>;
	/** The box's memory as its cgroup sees it; null when it is not running or there is no cgroup to read (the process driver). Never starts a box. */
	memory(spec: BoxSpec): Promise<BoxMemory | null>;
	/** Changes a box's memory limit in place (`512m`), running or not, without restarting it. False when that cannot be done here. */
	setMemory(spec: BoxSpec, memory: string): Promise<boolean>;
}

export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
	/** Output was cut at the cap. */
	truncated: boolean;
}

async function drain(stream: ReadableStream<Uint8Array>, cap: number): Promise<{ text: string; truncated: boolean }> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (size < cap) {
			const take = Math.min(value.length, cap - size);
			chunks.push(value.subarray(0, take));
			size += take;
			if (take < value.length) truncated = true;
		} else {
			truncated = true;
		}
	}
	return { text: Buffer.concat(chunks).toString("utf8"), truncated };
}

/** Runs a command to completion and collects its output (capped). */
export async function runInBox(driver: BoxDriver, spec: BoxSpec, argv: string[], options: ExecOptions & { maxBytes?: number; timeoutMs?: number } = {}): Promise<RunResult> {
	const cap = options.maxBytes ?? 8 * 1024 * 1024;
	const handle = driver.exec(spec, argv, options);
	const timer = options.timeoutMs ? setTimeout(() => handle.kill(), options.timeoutMs) : null;
	const [out, err, code] = await Promise.all([drain(handle.stdout, cap), drain(handle.stderr, cap), handle.exited]);
	if (timer) clearTimeout(timer);
	return { code, stdout: out.text, stderr: err.text, truncated: out.truncated || err.truncated };
}

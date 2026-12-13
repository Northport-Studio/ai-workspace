/**
 * A "box" is the isolated environment code runs in: one per workspace and
 * one per task container. The Docker driver is the real one. The process
 * driver runs commands directly on the host with no isolation and exists
 * only so tests can run where Docker is unavailable.
 */
/**
 * A person's own uid in one workspace. Their terminals and agent turns run as it, with the workspace's group as
 * their primary group: shared files stay writable to them, while their own processes, credentials and box session
 * are not readable by another member (`docs/security.md` → Members inside a box).
 */
export interface BoxMember {
	/** Yard user id. */
	id: string;
	/** `ym-<workspace>-<person>`. */
	user: string;
	uid: number;
	/**
	 * `<members dir>/<user>` on the host: owned by the member, mode 0700. It holds `home/` (their `$HOME`: dotfiles,
	 * shell history, agent CLI state) and `run/` (this person's turn credentials and `yard` requests).
	 */
	dir: string;
}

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
	/** Host directory mounted at /run/yard (FIFOs, `yard run` output). Shared by everyone in the box: nothing secret goes here. */
	runDir: string;
	/** The workspace's member directories on the host (`membersDirOf`), mounted at `/home/members`. Unset: none (older specs, tests). */
	membersDir?: string;
	/** Who commands run as: this member's uid, with `gid` as its group. Unset: the workspace user. */
	member?: BoxMember;
	/** Every member uid of the workspace known here: a look at the box's processes (`background.ts`) looks as each of them too. */
	peers?: BoxMember[];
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
	/**
	 * A mod's `script` step (an `isolated` job, stricter): the box's image and user, but none of the workspace's files
	 * (only its own `/tmp`), capped memory and processes, and no network unless `network`. With `egressNetwork` (from
	 * `BoxDriver.egressNetwork`) its network is that one, whose only way out is the egress proxy. The process driver has
	 * no containers and runs it in place.
	 */
	sandbox?: { network: boolean; egressNetwork?: string };
}

/** A network whose only way out is a proxy listening on `gateway` (the host's address on it). */
export interface EgressNetwork {
	network: string;
	gateway: string;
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
	/** Direct mode: the PATH and HOME a command gets and the git it runs, for a failed command's detail. Docker boxes: absent. */
	describeEnv?(spec: BoxSpec): { path: string; home: string; git: string | null };
	/** A member's directory (`BoxMember.dir`) as the box sees it: `home/` and `run/` are under it. */
	memberDir(spec: BoxSpec, member: BoxMember): string;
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
	/**
	 * The workspace's egress network for a sandbox job that may use the network: no route out, only the host's address
	 * on it, where the egress proxy listens. Absent where jobs have no network of their own (the process driver); it
	 * throws when it cannot be made, and the job does not run.
	 */
	egressNetwork?(spec: BoxSpec): Promise<EgressNetwork>;
}

export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
	/** Output was cut at the cap. */
	truncated: boolean;
	/** Stopped by `runInBox`'s `timeoutMs`, not ended by itself. */
	timedOut?: boolean;
	/** Stopped by `runInBox`'s `idleMs`: it printed nothing on stderr for that long. Set with `timedOut`. */
	stalled?: boolean;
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

/** The same box, its commands run as `member` (or as the workspace user, for null). */
export const asMember = (spec: BoxSpec, member: BoxMember | null | undefined): BoxSpec => {
	const { member: _drop, ...rest } = spec;
	return member ? { ...rest, member } : rest;
};

/**
 * The environment every command run as a member gets on top of its own: git treats a repository another member (or
 * the workspace user) owns as safe, and makes what it creates group-writable whatever the umask.
 */
export const memberGitEnv = (): Record<string, string> => ({
	GIT_CONFIG_COUNT: "2",
	GIT_CONFIG_KEY_0: "safe.directory",
	GIT_CONFIG_VALUE_0: "*",
	GIT_CONFIG_KEY_1: "core.sharedRepository",
	GIT_CONFIG_VALUE_1: "group",
});

/**
 * Where a member's `yard` requests from one box go (they carry the box session): their own run directory, never the
 * shared one, in a folder of that box's own. A member's directory is the workspace's and is mounted in every box, so
 * one folder for all of them would be swept by the relay of each box they work in, and the first to look would send
 * the request as from its own box: refused there ("Yard does not know this box's session").
 */
export const memberCliDir = (spec: Pick<BoxSpec, "id">): string => `run/cli/${spec.id}`;

/**
 * What the `yard` command in a process needs besides its box session: the shared run directory (`yard run` output)
 * and, for a member, their private request directory.
 */
export const boxCliEnv = (driver: Pick<BoxDriver, "runPath" | "memberDir">, spec: BoxSpec): Record<string, string> => ({
	YARD_RUN_DIR: driver.runPath(spec),
	...(spec.member ? { YARD_CLI_DIR: `${driver.memberDir(spec, spec.member)}/${memberCliDir(spec)}` } : {}),
});

/** Every command in a box starts with umask 002: files and directories anyone makes stay writable to the workspace group. */
export const withSharedUmask = (argv: string[]): string[] => ["sh", "-c", 'umask 002; exec "$@"', "sh", ...argv];

/** Runs a command to completion and collects its output (capped). */
export async function runInBox(
	driver: BoxDriver,
	spec: BoxSpec,
	argv: string[],
	options: ExecOptions & {
		maxBytes?: number;
		timeoutMs?: number;
		/** Stops the command once it has printed nothing on stderr for this long (git's `--progress` lines): stuck, not slow. */
		idleMs?: number;
		onStderr?: (text: string) => void;
	} = {},
): Promise<RunResult> {
	const cap = options.maxBytes ?? 8 * 1024 * 1024;
	const handle = driver.exec(spec, argv, options);
	let timedOut = false;
	let stalled = false;
	const timer = options.timeoutMs
		? setTimeout(() => {
				timedOut = true;
				handle.kill();
			}, options.timeoutMs)
		: null;
	let idle: ReturnType<typeof setTimeout> | null = null;
	const stillGoing = () => {
		if (!options.idleMs) return;
		if (idle) clearTimeout(idle);
		idle = setTimeout(() => {
			timedOut = stalled = true;
			handle.kill();
		}, options.idleMs);
	};
	stillGoing();
	// `onStderr` sees stderr as it comes (git's progress lines), while it is collected as usual.
	let stderr = handle.stderr;
	let watching: Promise<void> = Promise.resolve();
	if (options.onStderr || options.idleMs) {
		const [kept, watched] = handle.stderr.tee();
		stderr = kept;
		const listener = options.onStderr;
		watching = (async () => {
			const decoder = new TextDecoder();
			const reader = watched.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) {
					// stderr closed: it is ending, not stuck.
					if (idle) clearTimeout(idle);
					break;
				}
				stillGoing();
				try {
					listener?.(decoder.decode(value, { stream: true }));
				} catch {
					// A listener's failure never fails the command.
				}
			}
		})().catch(() => {});
	}
	const [out, err, code] = await Promise.all([drain(handle.stdout, cap), drain(stderr, cap), handle.exited, watching]);
	if (timer) clearTimeout(timer);
	if (idle) clearTimeout(idle);
	return { code, stdout: out.text, stderr: err.text, truncated: out.truncated || err.truncated, ...(timedOut ? { timedOut } : {}), ...(stalled ? { stalled } : {}) };
}

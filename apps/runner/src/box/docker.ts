import { createHash, randomBytes } from "node:crypto";
import { chmodSync, chownSync, mkdirSync } from "node:fs";
import { safeMkdir, safeOverwrite } from "../fs/safe.ts";
import { tmpdir } from "node:os";
import { dirname, join, win32 } from "node:path";
import type { HostExec } from "../exec.ts";
import { layoutVersion, RUNTIME_DIR, USER_HOME_DIR, userHomeDir } from "../fs/layout.ts";
import { ensureDir } from "../fs/ops.ts";
import { dataDirProblem } from "../data-dir-mount.ts";
import { log } from "../log.ts";
import { createNetwork } from "../net-pool.ts";
import { RpcError } from "../rpc.ts";
import { BOX_TOOLS_MARKER, boxContextHash, materializeBoxTools } from "./context.ts";
import { type BoxDriver, type BoxMember, type BoxMemory, type BoxSpec, type EgressNetwork, type ExecHandle, type ExecOptions, memberGitEnv, runInBox, withSharedUmask } from "./driver.ts";
import { DOCKER_HOST, DOCKER_SOCKET_DIR } from "./docker-sidecar.ts";
import { type DockerEngine, dockerEngine, planFromExecArgs } from "./engine.ts";
import { cgroupMemoryScript, parseCgroupMemory } from "./oom.ts";

export const containerName = (id: string) => `yard-${id}`;

/** Bumped when the mounts or settings of a box change: a box made with another layout is replaced, not reused. */
export const BOX_LAYOUT = "6";
/** The label a box is made with: a home moved to layout v2 mounts its `$HOME` from `.yard/runtime/userhome`, so its box is made again. */
export const boxLayout = (spec: Pick<BoxSpec, "home">) => (layoutVersion(spec.home) === 2 ? `${BOX_LAYOUT}-v2` : BOX_LAYOUT);

/**
 * Whether a host path is a Windows one (`C:\…`, `C:/…` or `\\server\share`): the runner runs natively on Windows
 * with Docker Desktop. Decided from the path, not `process.platform`, so it is the same in tests on Linux.
 */
export const isWindowsPath = (path: string) => /^[A-Za-z]:[\\/]|^\\\\/.test(path);

/** `join` for paths under a box's host directories, with the separators of the host they are on. */
const hostJoin = (spec: Pick<BoxSpec, "home">, ...parts: string[]) => (isWindowsPath(spec.home) ? win32.join(...parts) : join(...parts));

/** The box user's `$HOME`. Never the host's path: nothing inside should look like the machine it runs on. */
export const boxHome = (spec: Pick<BoxSpec, "user">) => `/home/${spec.user}`;
/** Where the workspace's member directories are inside the box (`BoxSpec.membersDir`). */
export const BOX_MEMBERS = "/home/members";
/** A member's directory inside the box: `home/` is their `$HOME`, `run/` their private run directory. */
export const boxMemberDir = (member: Pick<BoxMember, "user">) => `${BOX_MEMBERS}/${member.user}`;
/** Where the workspace itself is inside the box: `~/workspace`, apart from the dotfiles tools leave in `$HOME`. */
export const boxWorkspace = (spec: Pick<BoxSpec, "user">) => `${boxHome(spec)}/workspace`;

/**
 * What follows `root` in `path` with `/` separators ("" for `root` itself), or null when `path` is not inside it.
 * Windows paths compare case-insensitively, with `\` or `/` as the separator.
 */
function under(root: string, path: string): string | null {
	if (!isWindowsPath(root)) return path === root ? "" : path.startsWith(`${root}/`) ? path.slice(root.length) : null;
	const base = root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
	const slashed = path.replace(/\\/g, "/").replace(/\/+$/, "");
	const lower = slashed.toLowerCase();
	if (lower === base) return "";
	return lower.startsWith(`${base}/`) ? slashed.slice(base.length) : null;
}

/**
 * A host path under the workspace home, as people and agents see it inside the box. On Windows the run directory is
 * translated too (`/run/yard`): there no host path is valid inside the box. Anything else is returned unchanged.
 */
export function toBoxPath(spec: Pick<BoxSpec, "user" | "home"> & Partial<Pick<BoxSpec, "runDir" | "membersDir">>, hostPath: string): string {
	const inHome = under(spec.home, hostPath);
	if (inHome !== null) return boxWorkspace(spec) + inHome;
	// Member directories are only mounted at `/home/members`, on every host.
	if (spec.membersDir) {
		const inMembers = under(spec.membersDir, hostPath);
		if (inMembers !== null) return BOX_MEMBERS + inMembers;
	}
	if (spec.runDir && isWindowsPath(spec.runDir)) {
		const inRun = under(spec.runDir, hostPath);
		if (inRun !== null) return `/run/yard${inRun}`;
	}
	return hostPath;
}

/**
 * `docker run` arguments for a box. The box runs as the workspace uid with
 * every capability dropped, cannot gain privileges, and sees only the
 * workspace home and its run directory. The Docker socket is never mounted.
 *
 * The workspace home is mounted at `~/workspace` (`/home/<user>/workspace`),
 * where terminals and agents work, with the user's own `$HOME` around it
 * (`.yard/userhome` on the host) so tool caches and dotfiles stay out of the
 * workspace. It is also mounted at the path it has on the host, which the
 * runner uses for its own commands and which keeps the absolute pointers git
 * writes into worktrees valid whichever way they were created. On Windows that
 * mount cannot exist (a `C:\…` path is no target inside a Linux box), so host
 * paths are translated for the box instead (`buildExecArgs`).
 */
/** The settings a box is created with and keeps for life: when they change, a stopped box is replaced instead of started again. */
export const boxShape = (spec: Pick<BoxSpec, "gpu" | "limits" | "hostname" | "hostDisplay" | "lxcfs" | "docker" | "kvm">) =>
	[spec.gpu ? "gpu" : "", spec.limits.memory ?? "", spec.limits.cpus ?? "", spec.hostname ?? "", spec.hostDisplay ?? "", spec.limits.shm ?? "", spec.lxcfs ? "lxcfs" : "", spec.docker ? "docker" : "", "net1", ...(spec.kvm ? ["kvm"] : [])].join("/");

/**
 * The bridge network of a workspace's boxes. Every workspace has its own, so a box cannot reach another workspace's (or
 * org's) boxes: Docker isolates bridges from one another. Its Linux bridge is named `yardb<hash>` (at most 15
 * characters), which is what the metadata block matches (`box/metadata-block.ts`).
 */
export const boxNetwork = (workspaceId: string) => `yard-box-${workspaceId}`;
export const boxBridge = (workspaceId: string) => `${BOX_BRIDGE_PREFIX}${createHash("sha256").update(workspaceId).digest("hex").slice(0, 10)}`;
export const BOX_BRIDGE_PREFIX = "yardb";
/**
 * The workspace's egress network, for a mod's script job that may use the network: `--internal` (Docker gives it no
 * route out), so the job reaches only the host's address on it, where the runner's egress proxy listens. Its bridge is
 * a `yardb…` one too, so the metadata block covers it.
 */
export const egressNetworkName = (workspaceId: string) => `yard-egress-${workspaceId}`;
export const egressBridge = (workspaceId: string) => boxBridge(`egress:${workspaceId}`);

/** The files LXCFS fakes for a container: `/proc` then reports the box's CPUs, memory and load, not the machine's. */
export const LXCFS_PROC_FILES = ["cpuinfo", "meminfo", "stat", "loadavg"] as const;

/**
 * Whether `docker run` failed because the daemon found a directory where the runner wrote `etc/passwd` or `etc/group`.
 * The daemon makes a missing bind source as an empty directory, so this is what a run directory the daemon cannot see
 * looks like: the runner is in a container (or another mount namespace) and its data directory is not at the same path on the Docker host.
 */
export const hostPathMismatch = (stderr: string) => /\/etc\/(passwd|group)\b[^\n]*not a directory|mount a directory onto a file/i.test(stderr);

/** For a box that failed because the host cannot see its run directory, which the start-up check (`data-dir-mount.ts`) missed. */
export const dataDirNotOnHost = (runDir: string, dataDir: string) =>
	`Docker cannot see this runner's files at ${runDir}: RUNNER_DATA_DIR is ${dataDir}, which is not at the same path on the Docker host. ` +
	"With the compose file, remove RUNNER_DATA_DIR to use /var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2 " +
	"(only /var/lib/yard is mounted); otherwise mount the data directory at the same path inside and outside the runner's container.";

/** What Docker reports as a box's memory limit (`HostConfig.Memory`): bytes, 0 for none. */
export const memoryBytes = (spec: Pick<BoxSpec, "limits">) => (spec.limits.memory ? Number.parseInt(spec.limits.memory, 10) * 1024 * 1024 : 0);

/**
 * Processes and threads a box may run at once: a guard against a fork bomb, not a budget. Chromium alone runs about
 * 1,100 threads for one browser test file, so 2048 crashed a box's browsers as soon as two ran side by side.
 */
export const BOX_PIDS_LIMIT = 8192;
/**
 * A machine that runs out of memory kills a build or a test in a box before the runner (`oom_score_adj` -500 in its
 * compose files and service unit), whose death cuts off every turn on it. Docker cannot change it on a running box:
 * a box made before it gets it the next time it is made.
 */
export const BOX_OOM_SCORE_ADJ = 500;

/** The box's `/etc/passwd`: the workspace user and every member uid known when it was written, so `whoami` and `~` work for each. */
export function boxPasswd(spec: Pick<BoxSpec, "user" | "uid" | "gid" | "member" | "peers">): string {
	const lines = ["root:x:0:0:root:/root:/bin/sh", `${spec.user}:x:${spec.uid}:${spec.gid}:Yard workspace:${boxHome(spec)}:/bin/bash`];
	const seen = new Set<number>([0, spec.uid]);
	for (const m of [...(spec.peers ?? []), ...(spec.member ? [spec.member] : [])]) {
		if (seen.has(m.uid)) continue;
		seen.add(m.uid);
		lines.push(`${m.user}:x:${m.uid}:${spec.gid}:Yard member:${boxMemberDir(m)}/home:/bin/bash`);
	}
	return `${lines.join("\n")}\n`;
}

/** `owner` is the data directory's instance id (`data-dir-owner.ts`), so runners sharing one Docker host never take each other's boxes. */
export function buildRunArgs(spec: BoxSpec, image: string, owner?: string, org?: string): string[] {
	const windows = isWindowsPath(spec.home);
	const args = [
		"run",
		"-d",
		"--name",
		containerName(spec.id),
		"--init",
		"--user",
		`${spec.uid}:${spec.gid}`,
		"--cap-drop",
		"ALL",
		"--security-opt",
		"no-new-privileges",
		"--pids-limit",
		String(spec.limits.pids ?? BOX_PIDS_LIMIT),
		"--oom-score-adj",
		String(BOX_OOM_SCORE_ADJ),
		"--label",
		`yard.box=${spec.id}`,
		"--label",
		`yard.workspace=${spec.workspaceId}`,
		"--label",
		`yard.kind=${spec.kind}`,
		"--label",
		`yard.layout=${boxLayout(spec)}`,
		"--label",
		`yard.shape=${boxShape(spec)}`,
		...(owner ? ["--label", `yard.runner=${owner}`] : []),
		...(org ? ["--label", `yard.org=${org}`] : []),
		"-e",
		`HOME=${boxHome(spec)}`,
		"-e",
		`USER=${spec.user}`,
		"-w",
		toBoxPath(spec, spec.workdir),
		"-v",
		`${hostJoin(spec, spec.home, userHomeDir(spec.home))}:${boxHome(spec)}`,
		"-v",
		`${spec.home}:${boxWorkspace(spec)}`,
		...(windows ? [] : ["-v", `${spec.home}:${spec.home}`]),
		"-v",
		`${spec.runDir}:/run/yard`,
		// The workspace account exists inside the box too, so `whoami`, ssh and `~` behave.
		"-v",
		`${hostJoin(spec, spec.runDir, "etc", "passwd")}:/etc/passwd:ro`,
		"-v",
		`${hostJoin(spec, spec.runDir, "etc", "group")}:/etc/group:ro`,
		"--tmpfs",
		"/tmp:exec,mode=1777",
		// Each member's own home and run directory (0700, their uid): the runner owns the directory around them.
		...(spec.membersDir ? ["-v", `${spec.membersDir}:${BOX_MEMBERS}`] : []),
	];
	if (spec.hostname) args.push("--hostname", spec.hostname);
	// Swap is capped with memory: past the limit the kernel reclaims inside the box (or ends its largest process)
	// instead of pushing the whole machine into swap.
	if (spec.limits.memory) args.push("--memory", spec.limits.memory, "--memory-swap", spec.limits.memory);
	if (spec.limits.cpus) args.push("--cpus", spec.limits.cpus);
	// Docker's 64 MB `/dev/shm` makes Chromium and parallel test runners crash or fall back to slow paths.
	if (spec.limits.shm) args.push("--shm-size", spec.limits.shm);
	// With LXCFS on the host, `/proc` in the box reports the box's limits (`free`, `top`, `nproc` in older tools).
	if (spec.lxcfs) for (const file of LXCFS_PROC_FILES) args.push("-v", `${join(spec.lxcfs, "proc", file)}:/proc/${file}:ro`);
	if (spec.gpu) args.push("--gpus", "all", "-e", "NVIDIA_DRIVER_CAPABILITIES=all");
	// Hardware virtualisation for an Android emulator: the device and its group, no capability or privilege added.
	if (spec.kvm) args.push("--device", "/dev/kvm", "--group-add", String(spec.kvm.gid));
	// Docker inside containers: the workspace sidecar's socket and network, and nothing else. The box keeps every
	// restriction above; what it starts runs in the sidecar, never on this host's Docker.
	if (spec.docker) args.push("-v", `${spec.docker.socketDir}:${DOCKER_SOCKET_DIR}`, "--network", spec.docker.network, "-e", `DOCKER_HOST=${DOCKER_HOST}`);
	// Otherwise the workspace's own bridge, never Docker's default one that every other workspace's boxes share.
	else args.push("--network", boxNetwork(spec.workspaceId));
	// Opt-in on desktop runners: windows opened in the box appear on the machine's own screen. Windows has no X11 socket.
	if (spec.hostDisplay && !windows) args.push("-v", "/tmp/.X11-unix:/tmp/.X11-unix", "-e", `DISPLAY=${spec.hostDisplay}`);
	for (const [key, value] of Object.entries(spec.env)) args.push("-e", `${key}=${value}`);
	args.push(image, "sleep", "infinity");
	return args;
}

/**
 * A git job (`ExecOptions.isolated`): `docker run --rm` of the box's image as the box's user, with the box's files and
 * network, the runner's own tools read-only at `/opt/yard` (an older image may lack one), and nothing else: no run
 * directory (sign-ins, sessions), no Docker socket, its own process namespace. A process in the box cannot see it,
 * so the token in its environment stays out of `/proc` there. Variables are named here and their values handed to the
 * `docker` process's own environment, so a token is never on a command line either.
 */
export function buildJobArgs(spec: BoxSpec, image: string, tools: string, name: string, argv: string[], options: ExecOptions = {}): string[] {
	if (options.sandbox) return buildSandboxArgs(spec, image, name, argv, options, options.sandbox);
	const args = [
		"run",
		"--rm",
		"--name",
		name,
		// For a member, as their uid with their `$HOME`, as `buildExecArgs` runs their commands (one uid per member).
		"--user",
		`${spec.member ? spec.member.uid : spec.uid}:${spec.gid}`,
		"--cap-drop",
		"ALL",
		"--security-opt",
		"no-new-privileges",
		"--pids-limit",
		"256",
		"--label",
		`yard.job=${spec.id}`,
		"--label",
		`yard.workspace=${spec.workspaceId}`,
		"-e",
		`HOME=${spec.member ? `${boxMemberDir(spec.member)}/home` : boxHome(spec)}`,
		"-e",
		`USER=${spec.member ? spec.member.user : spec.user}`,
		"-w",
		options.cwd ?? spec.workdir,
		"-v",
		`${hostJoin(spec, spec.home, userHomeDir(spec.home))}:${boxHome(spec)}`,
		"-v",
		`${spec.home}:${boxWorkspace(spec)}`,
		"-v",
		`${spec.home}:${spec.home}`,
		"-v",
		`${hostJoin(spec, spec.runDir, "etc", "passwd")}:/etc/passwd:ro`,
		"-v",
		`${hostJoin(spec, spec.runDir, "etc", "group")}:/etc/group:ro`,
		"-v",
		`${tools}:/opt/yard:ro`,
		"--tmpfs",
		"/tmp:exec,mode=1777",
		...(spec.membersDir ? ["-v", `${spec.membersDir}:${BOX_MEMBERS}`] : []),
		"--network",
		spec.docker ? spec.docker.network : boxNetwork(spec.workspaceId),
	];
	if (options.interactive || options.stdin !== undefined) args.push("-i");
	if (spec.member) for (const [key, value] of Object.entries(memberGitEnv())) args.push("-e", `${key}=${value}`);
	for (const key of Object.keys(options.env ?? {})) args.push("-e", key);
	// Files a job writes stay the group's, as in the box (`withSharedUmask`).
	args.push(image, ...withSharedUmask(argv));
	return args;
}

/**
 * A mod's script job (`ExecOptions.sandbox`): the box's image as its user, with no workspace files, no tools, no
 * Docker socket, a small `/tmp` of its own, 512 MB and 64 processes, and `--network none` unless the mod lists hosts;
 * then the egress network (`egressNetwork`), whose only way out is the egress proxy.
 */
export function buildSandboxArgs(spec: BoxSpec, image: string, name: string, argv: string[], options: ExecOptions, sandbox: NonNullable<ExecOptions["sandbox"]>): string[] {
	const args = [
		"run",
		"--rm",
		"--name",
		name,
		"--user",
		`${spec.uid}:${spec.gid}`,
		"--cap-drop",
		"ALL",
		"--security-opt",
		"no-new-privileges",
		"--pids-limit",
		"64",
		"--memory",
		"512m",
		"--memory-swap",
		"512m",
		"--read-only",
		"--tmpfs",
		"/tmp:exec,mode=1777,size=64m",
		"--label",
		`yard.job=${spec.id}`,
		"--label",
		`yard.workspace=${spec.workspaceId}`,
		"-e",
		"HOME=/tmp",
		"-w",
		"/tmp",
		"--network",
		sandbox.network ? (sandbox.egressNetwork ?? (spec.docker ? spec.docker.network : boxNetwork(spec.workspaceId))) : "none",
	];
	if (options.stdin !== undefined) args.push("-i");
	for (const key of Object.keys(options.env ?? {})) args.push("-e", key);
	args.push(image, ...argv);
	return args;
}

export function buildExecArgs(spec: BoxSpec, argv: string[], options: ExecOptions = {}): string[] {
	const args = ["exec"];
	if (options.interactive || options.stdin !== undefined) args.push("-i");
	// On Linux the workspace is also mounted at its host path, so host paths are passed as they are (and git keeps
	// writing host paths into worktree pointers). On Windows it is not: each path under the home or the run directory
	// is translated, the working directory and any argument or variable that starts with one.
	const windows = isWindowsPath(spec.home);
	// Member directories are never mounted at their host path: a path under them is translated on every host.
	const box = (value: string) => (windows || (spec.membersDir && under(spec.membersDir, value) !== null) ? toBoxPath(spec, value) : value);
	// A member's command runs as their uid, with the workspace group, their own `$HOME` and git settings for a
	// repository someone else of the workspace owns.
	if (spec.member) {
		args.push("-u", `${spec.member.uid}:${spec.gid}`, "-e", `HOME=${boxMemberDir(spec.member)}/home`, "-e", `USER=${spec.member.user}`);
		for (const [key, value] of Object.entries(memberGitEnv())) args.push("-e", `${key}=${value}`);
	}
	args.push("-w", box(options.cwd ?? spec.workdir));
	for (const [key, value] of Object.entries(options.env ?? {})) args.push("-e", `${key}=${box(value)}`);
	args.push(containerName(spec.id), ...withSharedUmask(argv.map(box)));
	return args;
}

export class DockerDriver implements BoxDriver {
	readonly name = "docker" as const;
	readonly toolsDir = "/opt/yard";
	/** Box id → the container whose tools were checked (and brought up to date) by this process. */
	private readonly toolsChecked = new Map<string, string>();
	/** This runner's tools, written out once for `docker cp`. */
	private toolsCopy: Promise<string> | null = null;

	constructor(
		private readonly image: string,
		private readonly exec0: HostExec,
		/** This data directory's instance id; boxes labelled with another are another runner's and never touched. */
		private readonly owner?: string,
		/** Why the host cannot see the data directory, found at start-up: every box is refused with it. */
		private readonly problem: () => string | null = dataDirProblem,
		/** The data directory, named in the message when `docker run` fails for want of it. */
		private readonly dataDir = "",
		/** The org of a session sharing this process: boxes carry `yard.org=<id>`. */
		private readonly org?: string,
		/** The Docker Engine API, for commands that need no terminal (`engine.ts`). Null: always the CLI. */
		private readonly engine: DockerEngine | null = dockerEngine(),
	) {}

	/** Whether a box's `yard.runner` label names another runner. A box without one (made before the label) counts as ours. */
	private foreign(label: string | undefined): boolean {
		const value = (label ?? "").trim();
		return !!this.owner && value !== "" && value !== "<no value>" && value !== this.owner;
	}

	/** The `yard.runner` label of a box, or null when there is no such box. */
	private async ownerOf(id: string): Promise<string | null> {
		const res = await this.exec0(["docker", "inspect", "-f", '{{index .Config.Labels "yard.runner"}}', containerName(id)]);
		return res.code === 0 ? res.stdout.trim() : null;
	}

	runPath(): string {
		return "/run/yard";
	}

	boxPath(spec: BoxSpec, hostPath: string): string {
		return toBoxPath(spec, hostPath);
	}

	memberDir(_spec: BoxSpec, member: BoxMember): string {
		return boxMemberDir(member);
	}

	async running(id: string): Promise<boolean> {
		const res = await this.exec0(["docker", "inspect", "-f", "{{.State.Running}}", containerName(id)]);
		return res.code === 0 && res.stdout.trim() === "true";
	}

	/**
	 * The run directory belongs to the box user and is shared with the workspace's members (FIFOs, `yard run` output;
	 * sticky, so nobody removes what another made); nothing secret goes in it. The account files in it are root-owned
	 * and mounted read-only, rewritten in place so a running box sees members added since it started.
	 */
	private prepareRunDir(spec: BoxSpec): void {
		mkdirSync(join(spec.runDir, "etc"), { recursive: true });
		try {
			chownSync(spec.runDir, spec.uid, spec.gid);
			chmodSync(spec.runDir, 0o3770);
		} catch {
			// Not root (development): the box user may not be able to write here.
		}
		if (spec.membersDir) {
			mkdirSync(spec.membersDir, { recursive: true });
			chmodSync(spec.membersDir, 0o711);
		}
		// The box user owns the run directory and can swap `etc` for a symlink: written through the jail, never by path.
		safeMkdir(spec.runDir, "etc");
		safeOverwrite(spec.runDir, "etc/passwd", boxPasswd(spec), 0o644);
		safeOverwrite(spec.runDir, "etc/group", `root:x:0:\n${spec.group}:x:${spec.gid}:\n`, 0o644);
	}

	async ensure(spec: BoxSpec): Promise<void> {
		// `docker run` would fail anyway, with a less helpful message, after the run directory was written for nothing.
		const problem = this.problem();
		if (problem) throw new RpcError("box_mounts_unseen", problem);
		this.prepareRunDir(spec);
		// `$HOME` inside the box. Made through the jail (the home belongs to the workspace user, who could have put a
		// link where it goes) and given to that user, or Docker would create it as root.
		const userHome = userHomeDir(spec.home);
		if (userHome !== USER_HOME_DIR) ensureDir(spec.home, RUNTIME_DIR, { uid: spec.uid, gid: spec.gid, chown: process.getuid?.() === 0 });
		ensureDir(spec.home, userHome, { uid: spec.uid, gid: spec.gid, chown: process.getuid?.() === 0 });
		// The workspace is mounted at `~/workspace` inside that home: made here for the same reason, or Docker creates the
		// mount point as root and a move of this workspace to another runner cannot unpack it there.
		ensureDir(spec.home, `${userHome}/workspace`, { uid: spec.uid, gid: spec.gid, chown: process.getuid?.() === 0 });
		const state = await this.exec0(["docker", "inspect", "-f", '{{.State.Running}}|{{index .Config.Labels "yard.layout"}}|{{index .Config.Labels "yard.shape"}}|{{.Image}}|{{index .Config.Labels "yard.runner"}}|{{.HostConfig.Memory}}|{{.Id}}|{{index .Config.Labels "yard.box-context"}}|{{.HostConfig.PidsLimit}}', containerName(spec.id)]);
		if (state.code === 0) {
			const [running, layout, shape, image, owner, memory, container, context, pids] = state.stdout.trim().split("|");
			// Another runner on this Docker host has a box by this name: it is that runner's, with that runner's files mounted.
			if (this.foreign(owner)) throw new RpcError("box_owned_elsewhere", "Another runner on this machine has a box for this workspace. Two runners must not serve the same workspace.");
			if (layout === boxLayout(spec)) {
				await this.raisePids(spec, pids);
				// A running box keeps what it was started with until it stops; changed limits and a rebuilt image apply from its
				// next start. Its tools do not wait for that: agents are told to use the commands this runner knows.
				if (running === "true") return this.syncTools(spec, container ?? "", context ?? "");
				// A limit raised for a check run (`docker update`) and never put back counts as another shape.
				if (shape === boxShape(spec) && Number(memory ?? 0) === memoryBytes(spec) && (await this.isCurrentImage(image ?? ""))) {
					const started = await this.exec0(["docker", "start", containerName(spec.id)]);
					if (started.code === 0) return this.syncTools(spec, container ?? "", context ?? "");
				}
			}
			// Left over from an older runner, made with other settings or from an older image, or it will not start: make a new one. Nothing is lost, the files live in the mounted home.
			await this.exec0(["docker", "rm", "-f", containerName(spec.id)]);
		}
		if (!spec.docker) await this.ensureBoxNetwork(spec.workspaceId);
		const run = await this.exec0(["docker", ...buildRunArgs(spec, this.image, this.owner, this.org)]);
		if (run.code !== 0) {
			if (hostPathMismatch(run.stderr)) {
				// Created but never started: removed, so a later try with a fixed data directory starts clean.
				await this.exec0(["docker", "rm", "-f", containerName(spec.id)]);
				throw new RpcError("box_mounts_unseen", dataDirNotOnHost(spec.runDir, this.dataDir || dirname(dirname(spec.runDir))));
			}
			throw new Error(`could not start box ${spec.id}: ${run.stderr.trim()}`);
		}
		// The image may itself be older than this runner: its rebuild runs in the background and can fail, and a
		// registry or GPU image is never rebuilt here.
		const made = await this.exec0(["docker", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "yard.box-context"}}', containerName(spec.id)]);
		const [container, context] = made.stdout.trim().split("|");
		if (made.code === 0) await this.syncTools(spec, container ?? "", context ?? "");
	}

	/**
	 * Brings the tools in a running box (`/opt/yard`: yard-canvas, yard, yard-shot…) up to this runner's own copies
	 * when the box's image was built from another context: `docker cp`, which needs no restart and nothing from the
	 * box. `context` is the image's `yard.box-context` label; tools copied in earlier say theirs in the marker file.
	 * Asked once per container and runner process, and never fatal: the box works, with the tools it has.
	 */
	private async syncTools(spec: BoxSpec, container: string, context: string): Promise<void> {
		if (!container || this.toolsChecked.get(spec.id) === container) return;
		this.toolsChecked.set(spec.id, container);
		try {
			const current = await boxContextHash();
			if (context.trim() === current) return;
			const marker = await this.exec0(["docker", "exec", containerName(spec.id), "cat", `${this.toolsDir}/${BOX_TOOLS_MARKER}`]);
			if (marker.code === 0 && marker.stdout.trim() === current) return;
			this.toolsCopy ??= materializeBoxTools(join(this.dataDir || tmpdir(), "box-tools"));
			const from = await this.toolsCopy;
			const copied = await this.exec0(["docker", "cp", `${from}/.`, `${containerName(spec.id)}:${this.toolsDir}/`]);
			if (copied.code !== 0) throw new Error(copied.stderr.trim() || `docker cp exited ${copied.code}`);
			log.info("box_tools_updated", { box: spec.id, context: current, note: "the box's image is older than this runner; its tools were replaced" });
		} catch (err) {
			log.warn("box_tools_update_failed", { box: spec.id, error: err instanceof Error ? err.message : String(err) });
		}
	}

	/**
	 * Raises the task limit of a box made with a lower one (2048 before boxes got `BOX_PIDS_LIMIT`) to what the box is
	 * made with now. `docker update` changes it in place, running or stopped, so the box keeps its processes and is not
	 * replaced. Never lowered: a box already running more tasks would fail to fork. Never fatal.
	 */
	private async raisePids(spec: BoxSpec, current: string | undefined): Promise<void> {
		const has = Number.parseInt(current ?? "", 10);
		const wanted = spec.limits.pids ?? BOX_PIDS_LIMIT;
		// Unknown (an older Docker), or no limit at all (0 or -1): nothing to raise.
		if (!Number.isFinite(has) || has <= 0 || has >= wanted) return;
		const res = await this.exec0(["docker", "update", "--pids-limit", String(wanted), containerName(spec.id)]);
		if (res.code === 0) log.info("box_pids_raised", { box: spec.id, from: has, to: wanted });
		else log.warn("box_pids_raise_failed", { box: spec.id, from: has, to: wanted, error: res.stderr.trim() });
	}

	/** Creates the workspace's box network (`boxNetwork`) unless it is there. */
	private async ensureBoxNetwork(workspaceId: string): Promise<void> {
		const name = boxNetwork(workspaceId);
		if ((await this.exec0(["docker", "network", "inspect", "--format", "{{.Id}}", name])).code === 0) return;
		const labels = ["--label", "yard.box-network=1", "--label", `yard.workspace=${workspaceId}`, ...(this.owner ? ["--label", `yard.runner=${this.owner}`] : []), ...(this.org ? ["--label", `yard.org=${this.org}`] : [])];
		let made: { code: number; stderr: string };
		try {
			made = await createNetwork((args) => this.exec0(["docker", ...args]), name, ["--driver", "bridge", "-o", `com.docker.network.bridge.name=${boxBridge(workspaceId)}`, ...labels]);
		} catch (err) {
			throw new Error(`could not create the box network ${name}: ${err instanceof Error ? err.message : String(err)}`);
		}
		// Another start may have made it in between.
		if (made.code !== 0 && !/already exists/i.test(made.stderr)) throw new Error(`could not create the box network ${name}: ${made.stderr.trim()}`);
	}

	/**
	 * Creates the workspace's egress network (`egressNetworkName`, `--internal`) unless it is there, and answers it with
	 * the host's address on it (its gateway), where the egress proxy listens. Throws when it cannot be made or has no
	 * IPv4 gateway: the script job then does not run, rather than run with the box's whole network.
	 */
	async egressNetwork(spec: BoxSpec): Promise<EgressNetwork> {
		if (isWindowsPath(spec.home)) throw new Error("a script that uses the network cannot be kept to its listed hosts on this computer (Windows boxes)");
		const name = egressNetworkName(spec.workspaceId);
		const inspect = () => this.exec0(["docker", "network", "inspect", "--format", "{{range .IPAM.Config}}{{.Gateway}} {{end}}", name]);
		let found = await inspect();
		if (found.code !== 0) {
			const labels = ["--label", "yard.egress-network=1", "--label", `yard.workspace=${spec.workspaceId}`, ...(this.owner ? ["--label", `yard.runner=${this.owner}`] : []), ...(this.org ? ["--label", `yard.org=${this.org}`] : [])];
			let made: { code: number; stderr: string };
			try {
				made = await createNetwork((args) => this.exec0(["docker", ...args]), name, ["--driver", "bridge", "--internal", "-o", `com.docker.network.bridge.name=${egressBridge(spec.workspaceId)}`, ...labels]);
			} catch (err) {
				throw new Error(`could not create the egress network ${name}: ${err instanceof Error ? err.message : String(err)}`);
			}
			if (made.code !== 0 && !/already exists/i.test(made.stderr)) throw new Error(`could not create the egress network ${name}: ${made.stderr.trim()}`);
			found = await inspect();
		}
		const gateway = found.stdout.split(/\s+/).find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
		if (found.code !== 0 || !gateway) throw new Error(`the egress network ${name} has no IPv4 gateway for the proxy`);
		return { network: name, gateway };
	}

	/** Whether a box made from image `id` runs the image boxes are made from now. When that cannot be told, it does. */
	private async isCurrentImage(id: string): Promise<boolean> {
		const current = await this.exec0(["docker", "image", "inspect", "-f", "{{.Id}}", this.image]);
		return current.code !== 0 || !id || current.stdout.trim() === id;
	}

	exec(spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
		// Windows paths are translated for `docker exec` only; a job there runs in the box as before.
		if ((options.isolated || options.sandbox) && !isWindowsPath(spec.home)) return this.job(spec, argv, options);
		const args = buildExecArgs(spec, argv, options);
		// A command that only runs and ends (file reads and writes, git, `ps`, the cgroup's numbers) is a request to the
		// daemon's socket; a terminal or agent keeps its `docker exec` process, which lives as long as it does anyway.
		const plan = options.interactive || !this.engine ? null : planFromExecArgs(args);
		if (plan && this.engine) return this.engine.exec(plan, options.stdin, () => this.cliExec(args, options));
		return this.cliExec(args, options);
	}

	/** `docker exec` as a process: interactive commands, and every command when the Engine API's socket does not answer. */
	private cliExec(args: string[], options: ExecOptions): ExecHandle {
		const interactive = !!options.interactive;
		const proc = Bun.spawn(["docker", ...args], {
			stdout: "pipe",
			stderr: "pipe",
			stdin: interactive || options.stdin !== undefined ? "pipe" : "ignore",
		});
		if (options.stdin !== undefined && proc.stdin) {
			proc.stdin.write(options.stdin);
			if (!interactive) void proc.stdin.end();
		}
		return {
			stdout: proc.stdout as ReadableStream<Uint8Array>,
			stderr: proc.stderr as ReadableStream<Uint8Array>,
			write: interactive ? (data) => void proc.stdin?.write(data) : undefined,
			drain: interactive ? async () => void (await proc.stdin?.flush()) : undefined,
			closeStdin: interactive ? () => void proc.stdin?.end() : undefined,
			exited: proc.exited,
			kill: (signal) => proc.kill(signal),
		};
	}

	/** A git job (`buildJobArgs`). Killing it removes its container, which a killed `docker run` client would leave running. */
	private job(spec: BoxSpec, argv: string[], options: ExecOptions): ExecHandle {
		const name = `yard-job-${randomBytes(6).toString("hex")}`;
		let proc: ReturnType<typeof Bun.spawn> | null = null;
		const started = (async () => {
			this.toolsCopy ??= materializeBoxTools(join(this.dataDir || tmpdir(), "box-tools"));
			const tools = await this.toolsCopy;
			proc = Bun.spawn(["docker", ...buildJobArgs(spec, this.image, tools, name, argv, options)], {
				env: { ...process.env, ...(options.env ?? {}) },
				stdout: "pipe",
				stderr: "pipe",
				stdin: options.stdin !== undefined ? "pipe" : "ignore",
			});
			if (options.stdin !== undefined && proc.stdin && typeof proc.stdin !== "number") {
				proc.stdin.write(options.stdin);
				void proc.stdin.end();
			}
			return proc;
		})();
		const stream = (pick: "stdout" | "stderr") =>
			new ReadableStream<Uint8Array>({
				async start(controller) {
					try {
						const reader = ((await started)[pick] as ReadableStream<Uint8Array>).getReader();
						for (;;) {
							const { done, value } = await reader.read();
							if (done) break;
							controller.enqueue(value);
						}
					} catch {
						// The job could not start: `exited` says so.
					}
					controller.close();
				},
			});
		return {
			stdout: stream("stdout"),
			stderr: stream("stderr"),
			exited: started.then((p) => p.exited).catch(() => 127),
			kill: (signal) => {
				(proc as { kill(signal?: number): void } | null)?.kill(signal);
				void this.exec0(["docker", "rm", "-f", name]);
			},
		};
	}

	/** Read inside the box, where `/sys/fs/cgroup` is the box's own cgroup (v2). A stopped box answers nothing: `docker exec` refuses it. */
	async memory(spec: BoxSpec): Promise<BoxMemory | null> {
		const res = await runInBox(this, spec, ["sh", "-c", cgroupMemoryScript()], { timeoutMs: 10_000, maxBytes: 64 * 1024 });
		return res.code === 0 ? parseCgroupMemory(res.stdout) : null;
	}

	/** `docker update`: memory and swap together, as `buildRunArgs` sets them. The box keeps running. */
	async setMemory(spec: BoxSpec, memory: string): Promise<boolean> {
		const res = await this.exec0(["docker", "update", "--memory", memory, "--memory-swap", memory, containerName(spec.id)]);
		return res.code === 0;
	}

	async stop(id: string): Promise<void> {
		if (this.owner && this.foreign((await this.ownerOf(id)) ?? "")) return;
		await this.exec0(["docker", "stop", "-t", "5", containerName(id)]);
	}

	async remove(id: string): Promise<void> {
		if (this.owner && this.foreign((await this.ownerOf(id)) ?? "")) return;
		const ws = await this.exec0(["docker", "inspect", "-f", '{{index .Config.Labels "yard.workspace"}}', containerName(id)]);
		await this.exec0(["docker", "rm", "-f", containerName(id)]);
		const workspaceId = ws.code === 0 ? ws.stdout.trim() : "";
		if (workspaceId && workspaceId !== "<no value>") await this.releaseBoxNetwork(workspaceId);
	}

	/**
	 * Removes the workspace's box network once no box of it is left (running or stopped: a stopped box starts on it
	 * again), so its subnet is free. The next box made creates it again. Never fails the removal.
	 */
	private async releaseBoxNetwork(workspaceId: string): Promise<void> {
		const left = await this.exec0(["docker", "ps", "-a", "-q", "--filter", "label=yard.box", "--filter", `label=yard.workspace=${workspaceId}`]);
		if (left.code !== 0 || left.stdout.trim()) return;
		// The egress network goes with it (a script job still on it keeps it until the next removal).
		await this.exec0(["docker", "network", "rm", egressNetworkName(workspaceId)]);
		const r = await this.exec0(["docker", "network", "rm", boxNetwork(workspaceId)]);
		if (r.code === 0) log.info("box_network_removed", { workspaceId, network: boxNetwork(workspaceId) });
	}

	/** This runner's boxes: one labelled with another runner's instance id is left out. */
	async list(): Promise<string[]> {
		const res = await this.exec0(["docker", "ps", "-a", "--filter", "label=yard.box", "--format", '{{.Label "yard.box"}}|{{.Label "yard.runner"}}']);
		if (res.code !== 0) return [];
		return res.stdout
			.split("\n")
			.map((l) => l.trim())
			.filter(Boolean)
			.flatMap((line) => {
				const [id, owner] = line.split("|");
				return id && !this.foreign(owner) ? [id] : [];
			});
	}
}

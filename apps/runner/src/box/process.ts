import { chmodSync, chownSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { layoutVersion, RUNTIME_DIR, userHomeDir } from "../fs/layout.ts";
import { ensureDir } from "../fs/ops.ts";
import { safeRead, safeWrite } from "../fs/safe.ts";
import { type BoxDriver, type BoxMember, type BoxMemory, type BoxSpec, type ExecHandle, type ExecOptions, memberGitEnv, withSharedUmask } from "./driver.ts";
import { KILLS_DIR } from "./kills.ts";
import { compiled } from "../compiled.ts";
import { launcherDir } from "../windows/launchers.ts";
import { windowsProcesses } from "../windows/procs.ts";
import { killTreeArgv, type WindowsBoxContext, whichWindows, windowsBoxEnv, windowsCommand } from "../windows/exec.ts";
import { grantArgv, programRoot, readableByAll, safeDirectoryEnv, sharedFor } from "../windows/account.ts";
import { runAsEnv } from "../windows/runas.ts";
import { OOM_DIR, parseCgroupMemory } from "./oom.ts";

/**
 * Runs "box" commands as plain host processes in the workspace home: no
 * container. This is what tests use, and what a runner installed in
 * `direct` mode uses on purpose.
 *
 * NO CONTAINER ISOLATION: what an agent or a repository script runs sees
 * the machine's network, devices and installed tools. With `asWorkspaceUser`
 * (root on Linux) each command at least runs as the workspace's own POSIX
 * user, so one workspace cannot read another's files or the runner's;
 * without it everything runs as the account that started the runner.
 * `loadConfig` refuses this driver unless it was asked for explicitly.
 */
export interface ProcessDriverOptions {
	/** Drop to `spec.uid:spec.gid` with `setpriv` before running anything. Needs root. */
	asWorkspaceUser?: boolean;
	/** Where the helper scripts are. A compiled runner unpacks them here; from a checkout they are read from `docker/box`. */
	toolsDir?: string;
	/**
	 * Tests only: each box gets a stand-in cgroup in its run directory (`cgroup/memory.*`, a 256 MB limit) that
	 * `memory()` reads, and its bash commands run with the memory-kill hook pointed at it. A command (or `raiseOomKill`)
	 * that raises its `oom_kill` count looks to the runner like the kernel ending a process for memory.
	 */
	fakeMemory?: boolean;
	/**
	 * Direct mode on Windows: where Git Bash, Python and the launchers are. Commands then get a Windows environment and
	 * are translated for Windows (`windows/exec.ts`); there is no umask and no `setpriv`.
	 */
	windows?: WindowsBoxContext;
	/** The platform it runs on; tests pass `win32` to check what a Windows runner does. */
	platform?: NodeJS.Platform;
}

/** The stand-in cgroup of `fakeMemory`, under a box's run directory. */
export const FAKE_CGROUP_DIR = "cgroup";
const FAKE_LIMIT = 256 * 1024 * 1024;

/** `setpriv` arguments that turn the runner's root into the workspace user, with no supplementary groups and no way back. */
export const dropPrivileges = (uid: number, gid: number) => ["setpriv", `--reuid=${uid}`, `--regid=${gid}`, "--clear-groups", "--no-new-privs", "--"];

/** What a locally installed browser needs to start (and record: Playwright's ffmpeg under PLAYWRIGHT_BROWSERS_PATH). Everything else of the runner's environment stays out. */
function browserEnv(): Record<string, string> {
	const out: Record<string, string> = {};
	for (const key of ["LD_LIBRARY_PATH", "NODE_PATH", "CHROMIUM_PATH", "PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH", "PLAYWRIGHT_BROWSERS_PATH", "FONTCONFIG_SYSROOT", "DISPLAY"]) {
		const value = process.env[key];
		if (value) out[key] = value;
	}
	return out;
}

/**
 * The folder a command starts in, checked first: a missing one makes the spawn fail as
 * "ENOENT: no such file or directory, uv_spawn '<program>'", which blames a program that is installed.
 */
export function existingCwd(cwd: string, program: string | undefined): string {
	if (!existsSync(cwd)) throw new Error(`the folder ${cwd} does not exist (running ${program ?? "a command"})`);
	return cwd;
}

export class ProcessDriver implements BoxDriver {
	readonly name = "process" as const;
	readonly toolsDir: string;
	private readonly asWorkspaceUser: boolean;
	private readonly fakeMemory: boolean;
	private readonly windows: WindowsBoxContext | null;
	private readonly platform: NodeJS.Platform;
	private readonly binDir: string | null;
	private readonly live = new Set<string>();

	constructor(unsafeNoIsolation: boolean, options: ProcessDriverOptions = {}) {
		if (!unsafeNoIsolation) throw new Error("the process driver has no isolation and is disabled");
		this.toolsDir = options.toolsDir ?? join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..", "docker", "box");
		this.asWorkspaceUser = !!options.asWorkspaceUser;
		this.fakeMemory = !!options.fakeMemory;
		this.windows = options.windows ?? null;
		this.platform = options.platform ?? process.platform;
		// Direct mode: the launchers `up` wrote (`yard`, `yard-canvas`, `yard-shot`, …) come first on every command's PATH,
		// as `/opt/yard/bin` does in a box. Tests run the tools from the checkout and have none.
		this.binDir = options.toolsDir && existsSync(launcherDir(options.toolsDir)) ? launcherDir(options.toolsDir) : null;
	}

	runPath(spec: BoxSpec): string {
		return spec.runDir;
	}

	/** The PATH every POSIX command gets: the launchers first, then the runner's own. */
	private posixPath(): string {
		return this.binDir ? `${this.binDir}:${process.env.PATH ?? ""}` : (process.env.PATH ?? "");
	}

	/** The PATH and HOME a command of this box gets, and the git it runs: what a failed git command's detail names. */
	describeEnv(spec: BoxSpec): { path: string; home: string; git: string | null } {
		const home = spec.member ? join(spec.member.dir, "home") : join(spec.home, userHomeDir(spec.home));
		if (this.windows) {
			const env = windowsBoxEnv(this.windows, home);
			const path = env.PATH ?? "";
			return { path, home, git: whichWindows("git", path, env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD") };
		}
		const path = this.posixPath();
		return { path, home, git: Bun.which("git", { PATH: path }) };
	}

	boxPath(_spec: BoxSpec, hostPath: string): string {
		return hostPath;
	}

	memberDir(_spec: BoxSpec, member: BoxMember): string {
		return member.dir;
	}

	async ensure(spec: BoxSpec): Promise<void> {
		mkdirSync(spec.runDir, { recursive: true });
		if (layoutVersion(spec.home) === 2) ensureDir(spec.home, RUNTIME_DIR, { uid: spec.uid, gid: spec.gid, chown: this.asWorkspaceUser });
		ensureDir(spec.home, userHomeDir(spec.home), { uid: spec.uid, gid: spec.gid, chown: this.asWorkspaceUser });
		if (this.asWorkspaceUser) {
			try {
				chownSync(spec.runDir, spec.uid, spec.gid);
				// Shared with the workspace's members, as in a Docker box.
				chmodSync(spec.runDir, 0o3770);
			} catch {
				// Not root after all: commands then run as this account, which owns the directory already.
			}
		}
		if (this.fakeMemory && !existsSync(join(spec.runDir, FAKE_CGROUP_DIR, "memory.events"))) {
			mkdirSync(join(spec.runDir, FAKE_CGROUP_DIR), { recursive: true });
			writeFileSync(join(spec.runDir, FAKE_CGROUP_DIR, "memory.events"), "oom 0\noom_kill 0\n");
			writeFileSync(join(spec.runDir, FAKE_CGROUP_DIR, "memory.peak"), `${FAKE_LIMIT - 4096}\n`);
			writeFileSync(join(spec.runDir, FAKE_CGROUP_DIR, "pids.events"), "max 0\n");
			writeFileSync(join(spec.runDir, FAKE_CGROUP_DIR, "pids.max"), "8192\n");
		}
		// A box that starts gets its workspace's limit, as `docker run` gives it.
		if (this.fakeMemory && !this.live.has(spec.id)) writeFileSync(join(spec.runDir, FAKE_CGROUP_DIR, "memory.max"), `${spec.limits.memory ? Number.parseInt(spec.limits.memory, 10) * 1024 * 1024 : FAKE_LIMIT}\n`);
		this.live.add(spec.id);
	}

	exec(spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
		if (this.windows) return this.execWindows(this.windows, spec, argv, options);
		// The POSIX path wraps every command in `sh -c`, which Windows does not have (PowerShell has no `sh` on Path).
		if (this.platform === "win32") throw new Error("this runner has no Windows tools (Git Bash, Python, tar) set up: run \"yard runner up\" again");
		const interactive = !!options.interactive;
		// A member's command drops to their uid (with the workspace group) and gets their own `$HOME`.
		const who = spec.member ? { uid: spec.member.uid, HOME: join(spec.member.dir, "home"), USER: spec.member.user, ...memberGitEnv() } : { uid: spec.uid, HOME: join(spec.home, userHomeDir(spec.home)), USER: spec.user };
		const { uid, ...whoEnv } = who;
		const command = withSharedUmask(this.withBun(argv));
		const cwd = existingCwd(options.cwd ?? spec.workdir, argv[0]);
		const proc = Bun.spawn(this.asWorkspaceUser ? [...dropPrivileges(uid, spec.gid), ...command] : command, {
			cwd,
			env: { PATH: this.posixPath(), LANG: "C.UTF-8", ...browserEnv(), ...this.oomEnv(spec), ...spec.env, ...whoEnv, ...options.env },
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

	/**
	 * `bun <tool>.ts` (yard-shot, yard-acp, yard-check) on a direct-mode machine without Bun: the compiled runner is Bun,
	 * and runs it with `BUN_BE_BUN=1`.
	 */
	private withBun(argv: string[]): string[] {
		if (argv[0] !== "bun" || !this.binDir || !compiled || Bun.which("bun")) return argv;
		return ["env", "BUN_BE_BUN=1", process.execPath, ...argv.slice(1)];
	}

	/** Windows: no umask wrapper, no `setpriv`; a Windows environment with the workspace's home; kills end the whole tree. */
	private execWindows(ctx: WindowsBoxContext, spec: BoxSpec, argv: string[], options: ExecOptions): ExecHandle {
		const interactive = !!options.interactive;
		const home = spec.member ? join(spec.member.dir, "home") : join(spec.home, userHomeDir(spec.home));
		const base = windowsBoxEnv(ctx, home, { mkdirs: true });
		const env: Record<string, string> = { ...base, LANG: "C.UTF-8", ...browserEnv(), ...spec.env, USER: spec.member?.user ?? spec.user, ...(spec.member ? memberGitEnv() : {}), ...options.env };
		// The box's own PATH additions (none today) go before the Windows one rather than replacing it.
		if (spec.env.PATH || options.env?.PATH) env.PATH = [options.env?.PATH, spec.env.PATH, base.PATH].filter(Boolean).join(";");
		const command = windowsCommand(argv, ctx, env);
		const cwd = existingCwd(options.cwd ?? spec.workdir, command.argv[0]);
		// With workspace accounts: `yard __runas` starts the command as this workspace's own account and stands in for it
		// (`runas.ts`). No account free for it throws: it does not run as the owner instead.
		let spawnArgv = command.argv;
		let spawnEnv: Record<string, string> = { ...env, ...command.env };
		if (ctx.accounts && ctx.runner) {
			const workspace = spec.env.YARD_WORKSPACE || spec.id;
			const account = ctx.accounts.forWorkspace(workspace);
			const program = win32.isAbsolute(command.argv[0]!) ? command.argv[0]! : (whichWindows(command.argv[0]!, spawnEnv.PATH ?? "", spawnEnv.PATHEXT ?? ".COM;.EXE;.BAT;.CMD") ?? command.argv[0]!);
			const resolved = [program, ...command.argv.slice(1)];
			this.grantAccount(ctx, account.name, workspace, spec, resolved);
			spawnEnv = { ...spawnEnv, ...safeDirectoryEnv(spawnEnv), ...runAsEnv(account, resolved, !!command.verbatim) };
			spawnArgv = [ctx.runner, "__runas"];
		}
		const proc = Bun.spawn(spawnArgv, {
			cwd,
			env: spawnEnv,
			stdout: "pipe",
			stderr: "pipe",
			stdin: interactive || options.stdin !== undefined ? "pipe" : "ignore",
			windowsVerbatimArguments: command.verbatim,
			// GUI programs an agent starts (a game) must show their windows; the runner's console stays its own.
			windowsHide: false,
		});
		// What it and everything below it belong to: Windows cannot read the YARD_TURN/YARD_BOX tags from outside it.
		windowsProcesses.register(proc.pid, { box: env.YARD_BOX || spec.id, turn: env.YARD_TURN ?? "" });
		if (options.stdin !== undefined && proc.stdin) {
			proc.stdin.write(options.stdin);
			if (!interactive) void proc.stdin.end();
		}
		const killTree = () => {
			// TerminateProcess on the direct child alone would leave what it started (the agent's own children, a game) running.
			try {
				Bun.spawnSync(killTreeArgv(proc.pid), { stdout: "ignore", stderr: "ignore" });
			} catch {
				proc.kill();
			}
		};
		return {
			stdout: proc.stdout as ReadableStream<Uint8Array>,
			stderr: proc.stderr as ReadableStream<Uint8Array>,
			write: interactive ? (data) => void proc.stdin?.write(data) : undefined,
			drain: interactive ? async () => void (await proc.stdin?.flush()) : undefined,
			closeStdin: interactive ? () => void proc.stdin?.end() : undefined,
			exited: proc.exited,
			kill: () => killTree(),
		};
	}

	/** What the workspace account was granted already, this run: `icacls` once per folder. */
	private readonly granted = new Set<string>();

	/**
	 * Grants the workspace account what this command needs, and nothing of the owner's beyond it: change on the
	 * workspace's folders (its home, members, run folder), read and run on the runner's tools and on the program itself
	 * (an agent CLI installed in the owner's profile), and the folders the owner approved.
	 */
	private grantAccount(ctx: WindowsBoxContext, name: string, workspace: string, spec: BoxSpec, argv: string[]): void {
		const want: { path: string; rights: "M" | "RX"; folder?: boolean }[] = [
			{ path: spec.home, rights: "M" },
			{ path: `${spec.home}.members`, rights: "M" },
			{ path: spec.runDir, rights: "M" },
			{ path: ctx.toolsDir, rights: "RX" },
			...(ctx.dataDir ? [{ path: win32.join(ctx.dataDir, "pylib"), rights: "RX" as const }] : []),
			...(ctx.runner ? [{ path: win32.dirname(ctx.runner), rights: "RX" as const }] : []),
			...[ctx.tools.python, ctx.tools.bash].map((p) => ({ path: programRoot(p), rights: "RX" as const })),
			{ path: programRoot(argv[0]!), rights: "RX" },
			// A script a program runs (`node …\node_modules\@openai\codex\bin\codex.js`): its package too.
			...argv.slice(1, 3).filter((a) => win32.isAbsolute(a) && /\.(c?js|mjs|py|ps1)$/i.test(a)).map((a) => ({ path: programRoot(a), rights: "RX" as const })),
			...sharedFor(ctx.shared ?? [], workspace).map((f) => ({ path: f.path, rights: f.write ? ("M" as const) : ("RX" as const) })),
		];
		for (const w of want) {
			const key = `${name}:${w.rights}:${win32.resolve(w.path).toLowerCase()}`;
			if (this.granted.has(key) || readableByAll(w.path, ctx.host) || !existsSync(w.path)) continue;
			const r = Bun.spawnSync(grantArgv(w.path, name, w.rights, w.folder ?? true), { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
			if (r.exitCode === 0) this.granted.add(key);
		}
	}

	async stop(id: string): Promise<void> {
		this.live.delete(id);
	}

	async remove(id: string): Promise<void> {
		this.live.delete(id);
	}

	async running(id: string): Promise<boolean> {
		return this.live.has(id);
	}

	async list(): Promise<string[]> {
		return [...this.live];
	}

	/** Null: there is no cgroup around a host process. With `fakeMemory`, the box's stand-in one. */
	async memory(spec: BoxSpec): Promise<BoxMemory | null> {
		if (!this.fakeMemory || !this.live.has(spec.id)) return null;
		const read = (name: string) => safeRead(spec.runDir, `${FAKE_CGROUP_DIR}/${name}`)?.toString("utf8") ?? "";
		return parseCgroupMemory(`${read("memory.events")}\n---\n${read("memory.max")}\n---\n${read("memory.peak")}`);
	}

	/** Only the stand-in cgroup's limit, with `fakeMemory`; a host process has none. */
	async setMemory(spec: BoxSpec, memory: string): Promise<boolean> {
		if (!this.fakeMemory || !this.live.has(spec.id)) return false;
		safeWrite(spec.runDir, `${FAKE_CGROUP_DIR}/memory.max`, `${Number.parseInt(memory, 10) * 1024 * 1024}\n`);
		return true;
	}

	/** Tests: the kernel ended a process in this box for memory, in `command` (null: outside any bash command). */
	raiseOomKill(spec: BoxSpec, command: string | null): void {
		const kills = (parseCgroupMemory(safeRead(spec.runDir, `${FAKE_CGROUP_DIR}/memory.events`)?.toString("utf8") ?? "")?.oomKills ?? 0) + 1;
		safeWrite(spec.runDir, `${FAKE_CGROUP_DIR}/memory.events`, `oom 0\noom_kill ${kills}\n`);
		if (command !== null) safeWrite(spec.runDir, `${OOM_DIR}/${Math.floor(Date.now() / 1000)}-${process.pid}${kills}.json`, JSON.stringify({ at: new Date().toISOString(), command, limitBytes: FAKE_LIMIT, peakBytes: FAKE_LIMIT - 4096, kills: 1 }));
	}

	/** With `fakeMemory`, bash commands carry the hook a real box has, pointed at the stand-in cgroup. */
	private oomEnv(spec: BoxSpec): Record<string, string> {
		if (!this.fakeMemory) return {};
		return { BASH_ENV: join(this.toolsDir, "yard-oom.sh"), YARD_OOM_CGROUP: join(spec.runDir, FAKE_CGROUP_DIR), YARD_OOM_RECORDS: join(spec.runDir, OOM_DIR), YARD_KILLS: join(spec.runDir, KILLS_DIR) };
	}
}

import { chownSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { USER_HOME_DIR } from "../fs/layout.ts";
import { ensureDir } from "../fs/ops.ts";
import type { BoxDriver, BoxSpec, ExecHandle, ExecOptions } from "./driver.ts";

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
}

/** `setpriv` arguments that turn the runner's root into the workspace user, with no supplementary groups and no way back. */
export const dropPrivileges = (uid: number, gid: number) => ["setpriv", `--reuid=${uid}`, `--regid=${gid}`, "--clear-groups", "--no-new-privs", "--"];

/** What a locally installed browser needs to start. Everything else of the runner's environment stays out. */
function browserEnv(): Record<string, string> {
	const out: Record<string, string> = {};
	for (const key of ["LD_LIBRARY_PATH", "NODE_PATH", "CHROMIUM_PATH", "PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH", "FONTCONFIG_SYSROOT", "DISPLAY"]) {
		const value = process.env[key];
		if (value) out[key] = value;
	}
	return out;
}

export class ProcessDriver implements BoxDriver {
	readonly name = "process" as const;
	readonly toolsDir: string;
	private readonly asWorkspaceUser: boolean;
	private readonly live = new Set<string>();

	constructor(unsafeNoIsolation: boolean, options: ProcessDriverOptions = {}) {
		if (!unsafeNoIsolation) throw new Error("the process driver has no isolation and is disabled");
		this.toolsDir = options.toolsDir ?? join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..", "docker", "box");
		this.asWorkspaceUser = !!options.asWorkspaceUser;
	}

	runPath(spec: BoxSpec): string {
		return spec.runDir;
	}

	boxPath(_spec: BoxSpec, hostPath: string): string {
		return hostPath;
	}

	async ensure(spec: BoxSpec): Promise<void> {
		mkdirSync(spec.runDir, { recursive: true });
		ensureDir(spec.home, USER_HOME_DIR, { uid: spec.uid, gid: spec.gid, chown: this.asWorkspaceUser });
		if (this.asWorkspaceUser) {
			try {
				chownSync(spec.runDir, spec.uid, spec.gid);
			} catch {
				// Not root after all: commands then run as this account, which owns the directory already.
			}
		}
		this.live.add(spec.id);
	}

	exec(spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
		const interactive = !!options.interactive;
		const proc = Bun.spawn(this.asWorkspaceUser ? [...dropPrivileges(spec.uid, spec.gid), ...argv] : argv, {
			cwd: options.cwd ?? spec.workdir,
			env: { PATH: process.env.PATH ?? "", LANG: "C.UTF-8", ...browserEnv(), ...spec.env, HOME: join(spec.home, USER_HOME_DIR), USER: spec.user, ...options.env },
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
}

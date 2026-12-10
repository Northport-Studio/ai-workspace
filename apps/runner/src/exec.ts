import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Runs a host command and collects its output. Used for docker, useradd and friends — never for repo code. */
export interface HostResult {
	code: number;
	stdout: string;
	stderr: string;
}

export type HostExec = (argv: string[], options?: { stdin?: string; timeoutMs?: number; env?: Record<string, string>; cwd?: string }) => Promise<HostResult>;

const enterable = (dir: string) => {
	try {
		accessSync(dir, constants.R_OK | constants.X_OK);
		return true;
	} catch {
		return false;
	}
};

/**
 * A working directory host commands can run in: this process's own, unless this account may not enter it (a plain
 * `su <user>` from `/root`), then the home directory, else `/`. Host commands take absolute paths, so it never
 * changes what they do; it only keeps an unreadable directory from breaking them.
 */
export function hostCwd(): string {
	let cwd: string | null = null;
	try {
		cwd = process.cwd();
	} catch {
		// Removed under us.
	}
	if (cwd && enterable(cwd)) return cwd;
	const home = homedir();
	return home && enterable(home) ? home : "/";
}

/** A path rather than a name to look up: it has a slash, or a backslash as Windows writes paths (`C:\Users\…\yard.exe`). */
export const isProgramPath = (program: string) => /[\\/]/.test(program);

/**
 * The program of `argv` as an absolute path (`docker` → `/usr/bin/docker`), or null when it is on no `PATH` folder.
 * A path is taken as it is. Looked up on `PATH` instead, a Windows path was "not found" whenever its file did not end
 * in an extension of PATHEXT (`yard update`'s staged build, `.yard-<version>.new`).
 */
export function resolveProgram(program: string, env: Record<string, string | undefined> = process.env): string | null {
	if (isProgramPath(program)) return program;
	return Bun.which(program, { PATH: env.PATH ?? "" });
}

/**
 * A file named `program` on `PATH` that this account may not run (`/usr/bin/docker` mode 0750, group docker). `which`
 * skips those, which would read as "not installed".
 */
export function unrunnableOnPath(program: string, env: Record<string, string | undefined> = process.env): string | null {
	if (isProgramPath(program)) return null;
	for (const dir of (env.PATH ?? "").split(":").filter(Boolean)) {
		const path = join(dir, program);
		try {
			if (statSync(path).isFile()) return path;
		} catch {
			// Not here, or a folder this account cannot look into.
		}
	}
	return null;
}

/** What a spawn that threw says, with its error code (ENOENT, EACCES) and the path kept, so it can be told apart from a command that ran and failed. */
export function spawnError(err: unknown, path: string, cwd: string): string {
	const e = err as { code?: string; message?: string };
	const message = e?.message ?? String(err);
	const code = e?.code && !message.startsWith(e.code) ? `${e.code}: ` : "";
	return `${code}${message} (program ${path}, working directory ${cwd})`;
}

export const hostExec: HostExec = async (argv, options = {}) => {
	const env = options.env ? { ...process.env, ...options.env } : undefined;
	const path = resolveProgram(argv[0] ?? "", env ?? process.env);
	// A missing program (no `docker` on PATH) is an ordinary failed result, not a crash.
	if (!path) {
		const unrunnable = unrunnableOnPath(argv[0] ?? "", env ?? process.env);
		if (unrunnable) return { code: 126, stdout: "", stderr: `EACCES: permission denied, ${unrunnable} cannot be run by this account` };
		return { code: 127, stdout: "", stderr: `ENOENT: ${argv[0]} not found in $PATH` };
	}
	const cwd = options.cwd ?? hostCwd();
	const spawned = (() => {
		try {
			return Bun.spawn([path, ...argv.slice(1)], { cwd, env, stdout: "pipe", stderr: "pipe", stdin: options.stdin !== undefined ? "pipe" : "ignore" });
		} catch (err) {
			return new Error(spawnError(err, path, cwd));
		}
	})();
	if (spawned instanceof Error) return { code: spawned.message.startsWith("ENOENT") ? 127 : 126, stdout: "", stderr: spawned.message };
	const proc = spawned;
	if (options.stdin !== undefined && proc.stdin) {
		proc.stdin.write(options.stdin);
		await proc.stdin.end();
	}
	const timer = options.timeoutMs ? setTimeout(() => proc.kill(), options.timeoutMs) : null;
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (timer) clearTimeout(timer);
	return { code, stdout, stderr };
};

/**
 * Direct mode: where git-lfs is when the runner's own PATH does not have it. A runner started as a service, from a
 * shell that did not load the profile, or before an installer changed the Windows `Path`, can lack a git-lfs the
 * person installed and runs fine in their terminal. Found folders are added to the runner's PATH, which every command
 * it starts inherits (`ProcessDriver`, `windowsBoxPath`) and its tool report reads (`detectTools`).
 *
 * POSIX: the login shell's PATH, then the usual install folders. Windows: the user and machine `Path` in the
 * registry as they are now, Git for Windows' own `mingw64\bin`, and Git LFS's installer folder. An MSYS2 git-lfs is
 * never added: its folder holds MSYS2's own DLLs and tools, which would shadow Git for Windows'.
 */
import { existsSync } from "node:fs";
import { delimiter, posix, win32 } from "node:path";

export interface ToolPathProbe {
	platform: NodeJS.Platform;
	env: Record<string, string | undefined>;
	home: string;
	exists(file: string): boolean;
	/** Runs a command on this machine: stdout and exit code, never throws. */
	run(argv: string[], timeoutMs?: number): Promise<{ code: number; stdout: string }>;
	/** Windows: Git for Windows' root (`C:\Program Files\Git`), when the runner found it. */
	gitRoot?: string | null;
}

export interface ToolPathResult {
	/** Folders to add to PATH, in order. Empty when git-lfs is on PATH already, or nowhere to be found. */
	add: string[];
	/** Where git-lfs was found (on PATH or in an added folder); null when nowhere. */
	gitLfs: string | null;
	/** Windows: an MSYS2 git-lfs, when that is the only one: named, never added. */
	msys2: string | null;
}

const isMsys2 = (dir: string) => /[\\/](msys64|msys2|msys32)[\\/]/i.test(`${dir}\\`);

/** Expands `%NAME%` from `env`, as Windows does for a `REG_EXPAND_SZ` value; unknown names stay as they are. */
export function expandWindowsVars(value: string, env: Record<string, string | undefined>): string {
	return value.replace(/%([^%]+)%/g, (whole, name: string) => {
		const key = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase());
		return key ? (env[key] ?? whole) : whole;
	});
}

/** The `Path` value out of `reg query <key> /v Path` output. */
export function parseRegPath(stdout: string): string | null {
	const line = stdout.split(/\r?\n/).find((l) => /^\s+Path\s+REG_(EXPAND_)?SZ\s+/i.test(l));
	return line ? line.replace(/^\s+Path\s+REG_(EXPAND_)?SZ\s+/i, "").trim() : null;
}

const pathOf = (env: Record<string, string | undefined>) => env.PATH ?? env.Path ?? Object.entries(env).find(([k]) => k.toLowerCase() === "path")?.[1] ?? "";

export async function resolveToolPath(probe: ToolPathProbe): Promise<ToolPathResult> {
	const windows = probe.platform === "win32";
	const sep = windows ? ";" : ":";
	const join = windows ? win32.join : posix.join;
	const exe = windows ? "git-lfs.exe" : "git-lfs";
	const current = pathOf(probe.env).split(sep).filter(Boolean);
	const has = (dir: string) => probe.exists(join(dir, exe));
	const onPath = current.find((dir) => !isMsys2(dir) && has(dir));
	if (onPath) return { add: [], gitLfs: join(onPath, exe), msys2: null };

	const candidates: string[] = [];
	if (windows) {
		for (const key of ["HKCU\\Environment", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"]) {
			const res = await probe.run(["reg", "query", key, "/v", "Path"], 5_000);
			const value = res.code === 0 ? parseRegPath(res.stdout) : null;
			if (value) candidates.push(...expandWindowsVars(value, probe.env).split(";").filter(Boolean));
		}
		if (probe.gitRoot) candidates.push(win32.join(probe.gitRoot, "mingw64", "bin"));
		for (const base of [probe.env.ProgramFiles, probe.env.ProgramW6432, probe.env["ProgramFiles(x86)"]]) if (base) candidates.push(win32.join(base, "Git LFS"), win32.join(base, "Git", "mingw64", "bin"));
		if (probe.env.LOCALAPPDATA) candidates.push(win32.join(probe.env.LOCALAPPDATA, "Programs", "Git LFS"));
	} else {
		const shell = probe.env.SHELL || "/bin/sh";
		const login = await probe.run([shell, "-lc", 'printf %s "$PATH"'], 5_000);
		if (login.code === 0) candidates.push(...login.stdout.split(":").filter(Boolean));
		candidates.push("/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", posix.join(probe.home, ".local", "bin"));
	}
	const known = new Set(current.map((dir) => dir.toLowerCase()));
	const found = candidates.find((dir) => !isMsys2(dir) && !known.has(dir.toLowerCase()) && has(dir));
	if (found) return { add: [found], gitLfs: join(found, exe), msys2: null };

	let msys2: string | null = null;
	if (windows) {
		const drive = probe.env.SystemDrive ?? "C:";
		const roots = [...candidates.filter(isMsys2), ...["msys64\\ucrt64\\bin", "msys64\\mingw64\\bin", "msys64\\clang64\\bin", "msys64\\usr\\bin"].map((d) => `${drive}\\${d}`)];
		msys2 = roots.map((dir) => win32.join(dir, exe)).find((file) => probe.exists(file)) ?? null;
	}
	return { add: [], gitLfs: null, msys2 };
}

/** Adds folders to this process's PATH (what every command it starts gets), once each. */
export function addToProcessPath(dirs: string[], env: Record<string, string | undefined> = process.env, sep: string = delimiter): void {
	if (!dirs.length) return;
	const key = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
	const parts = (env[key] ?? "").split(sep).filter(Boolean);
	const lower = new Set(parts.map((p) => p.toLowerCase()));
	env[key] = [...parts, ...dirs.filter((dir) => !lower.has(dir.toLowerCase()))].join(sep);
}

/** The probe for this machine. `gitRoot` from the Windows tools the runner found (`<Git>\bin\bash.exe`). */
export function hostToolProbe(bash?: string | null): ToolPathProbe {
	return {
		platform: process.platform,
		env: process.env,
		home: process.env.HOME ?? process.env.USERPROFILE ?? "",
		exists: existsSync,
		gitRoot: bash ? win32.dirname(win32.dirname(bash)) : null,
		run: async (argv, timeoutMs = 5_000) => {
			try {
				const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
				const timer = setTimeout(() => proc.kill(), timeoutMs);
				const stdout = await new Response(proc.stdout).text();
				const code = await proc.exited;
				clearTimeout(timer);
				return { code, stdout };
			} catch {
				return { code: 127, stdout: "" };
			}
		},
	};
}

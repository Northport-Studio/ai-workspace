/**
 * How the process driver runs a box command on Windows (direct mode). The runner's code speaks POSIX: it runs `sh -c`
 * scripts, `python3 <helper>`, `bun <tool>.ts` and bare CLI names (`claude`, `codex`). Here each becomes something
 * Windows can start:
 *
 * - `sh`, `bash`, `python3` / `python`: the programs setup found (`WindowsTools`), not whatever `Path` has.
 * - `bun` with no Bun installed: the compiled runner itself, with `BUN_BE_BUN=1`.
 * - `claude.cmd` and other npm shims: the `node <script>` they wrap, else `cmd.exe /d /s /c` with every argument
 *   escaped for cmd (a prompt with `&` or `%` must reach the CLI as written, not run as a command).
 * - Arguments to Git Bash that are Windows drive paths become `/c/…`, which its tools (GNU tar above all) need.
 *
 * And each command gets a Windows environment whose home (`USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA`, `TEMP`) is
 * the workspace's, so an agent CLI keeps its sign-in per workspace as it does in a container.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { win32 } from "node:path";
import { launcherDir } from "./launchers.ts";
import { toMsysPath, type WindowsTools } from "./tools.ts";

/** Host variables Windows programs need to start at all, or to find what is installed. Everything else stays out. */
export const WINDOWS_PASSTHROUGH = [
	"SystemRoot",
	"SystemDrive",
	"windir",
	"ComSpec",
	"PATHEXT",
	"ProgramFiles",
	"ProgramFiles(x86)",
	"ProgramW6432",
	"CommonProgramFiles",
	"CommonProgramFiles(x86)",
	"CommonProgramW6432",
	"ProgramData",
	"ALLUSERSPROFILE",
	"PUBLIC",
	"NUMBER_OF_PROCESSORS",
	"PROCESSOR_ARCHITECTURE",
	"PROCESSOR_IDENTIFIER",
	"PROCESSOR_LEVEL",
	"PROCESSOR_REVISION",
	"OS",
	"COMPUTERNAME",
	"USERDOMAIN",
	"USERNAME",
	"SESSIONNAME",
	"DriverData",
	"PSModulePath",
];

/** A host variable by name, as Windows reads them: case-insensitively. */
export function envGet(env: Record<string, string | undefined>, name: string): string | undefined {
	if (env[name] !== undefined) return env[name];
	const lower = name.toLowerCase();
	for (const [key, value] of Object.entries(env)) if (key.toLowerCase() === lower) return value;
	return undefined;
}

export interface WindowsBoxContext {
	tools: WindowsTools;
	/** Where the helper scripts and `bin` launchers are (`<dataDir>\tools`). */
	toolsDir: string;
	/** The compiled runner's executable, or null when it runs from a checkout under `bun`. */
	runner: string | null;
	/** The runner's own environment. */
	host: Record<string, string | undefined>;
	/** Each workspace runs as a hidden account of its own, with no access to the owner's files (`account.ts`); null: as the owner. */
	accounts?: import("./account.ts").WorkspaceAccounts | null;
	/** Folders outside their workspaces the owner approved, each for one workspace. */
	shared?: import("./account.ts").SharedFolder[];
	/** The data folder (`pylib`, `tools` and `bin` the account must be able to run). */
	dataDir?: string;
}

/** The folders under a Windows home that programs keep their settings in. */
export function homeFolders(home: string) {
	const roaming = win32.join(home, "AppData", "Roaming");
	const local = win32.join(home, "AppData", "Local");
	return { roaming, local, temp: win32.join(local, "Temp") };
}

/** The `PATH` a box command gets: the yard launchers, Git Bash and its tools, Python, then the machine's own. */
export function windowsBoxPath(ctx: WindowsBoxContext): string {
	const own = [launcherDir(ctx.toolsDir), win32.dirname(ctx.tools.bash), ctx.tools.coreutils, win32.dirname(ctx.tools.python), win32.join(win32.dirname(ctx.tools.python), "Scripts")];
	const host = (envGet(ctx.host, "PATH") ?? "").split(";").filter(Boolean);
	const seen = new Set<string>();
	return [...own, ...host]
		.filter((dir) => {
			const key = dir.toLowerCase().replace(/[\\/]+$/, "");
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.join(";");
}

/** The environment of a box command on Windows, before the box's own variables. `home` is the workspace (or member) home. */
export function windowsBoxEnv(ctx: WindowsBoxContext, home: string, options: { mkdirs?: boolean } = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const key of WINDOWS_PASSTHROUGH) {
		const value = envGet(ctx.host, key);
		if (value !== undefined) env[key] = value;
	}
	const folders = homeFolders(home);
	if (options.mkdirs) for (const dir of [folders.roaming, folders.local, folders.temp]) mkdirSync(dir, { recursive: true });
	return {
		...env,
		PATH: windowsBoxPath(ctx),
		USERPROFILE: home,
		HOME: home,
		HOMEDRIVE: home.slice(0, 2),
		HOMEPATH: home.slice(2),
		APPDATA: folders.roaming,
		LOCALAPPDATA: folders.local,
		TEMP: folders.temp,
		TMP: folders.temp,
		// Git Bash's login profile changes to $HOME unless this is set: a terminal must open in the worktree.
		CHERE_INVOKING: "1",
		// Git Bash's `ln -s` makes a real link where Windows allows it (Developer Mode), else copies as before.
		MSYS: "winsymlinks:native",
	};
}

/** `cmd.exe` metacharacters, escaped with `^` (the approach of the `cross-spawn` package). */
const META = /([()\][%!^"`<>&|;, *?])/g;

/** One argument for `cmd /s /c "…"` running a batch file: quoted for the program, then escaped twice for cmd. */
export function cmdArg(arg: string): string {
	let out = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1");
	out = `"${out}"`;
	return out.replace(META, "^$1").replace(META, "^$1");
}

/** `cmd.exe /d /s /c "<file> <args>"` for a `.cmd` / `.bat`, to be passed verbatim (no further quoting by the spawner). */
export function cmdShim(comspec: string, file: string, args: string[]): string[] {
	const line = [file.replace(META, "^$1"), ...args.map(cmdArg)].join(" ");
	return [comspec, "/d", "/s", "/c", `"${line}"`];
}

/**
 * The script an npm `.cmd` shim runs with node (`"%dp0%\node_modules\…\cli.js" %*`), or null for any other batch file.
 * Running `node <script>` directly needs no cmd quoting at all.
 */
export function npmShimTarget(cmdFile: string, text: string): string | null {
	if (!/\bnode(\.exe)?\b/i.test(text)) return null;
	const m = text.match(/"%(?:~)?dp0%\\?([^"%]+\.(?:c|m)?js)"\s+%\*/i);
	return m ? win32.join(win32.dirname(cmdFile), m[1]!) : null;
}

export interface WindowsCommand {
	argv: string[];
	env: Record<string, string>;
	/** The last argument is a whole `cmd` command line: Bun must not quote it again. */
	verbatim: boolean;
}

/** Finds a program on a `;` path with `PATHEXT`, as Windows does. */
export function whichWindows(name: string, path: string, pathext: string, exists: (file: string) => boolean = existsSync): string | null {
	if (/[\\/]/.test(name)) return exists(name) ? name : null;
	// A name without an extension is never run as it is: `yard` (a Git Bash script) is not a program for Windows.
	const exts = /\.[a-z0-9]+$/i.test(name) ? [""] : pathext.split(";").filter(Boolean).map((e) => e.toLowerCase());
	for (const dir of path.split(";").filter(Boolean)) {
		for (const ext of exts) {
			const file = win32.join(dir, name + ext);
			if (exists(file)) return file;
		}
	}
	return null;
}

const SHELLS = new Set(["sh", "bash"]);

/** Whether a program is one of Git's MSYS ones (the shells, or `<Git>\usr\bin`), which want `/c/…` paths. */
export function isMsysProgram(program: string, tools: Pick<WindowsTools, "bash" | "sh" | "coreutils">): boolean {
	const p = program.toLowerCase();
	if (p === tools.bash.toLowerCase() || p === tools.sh.toLowerCase()) return true;
	return p.startsWith(`${tools.coreutils.toLowerCase().replace(/[\\/]+$/, "")}\\`);
}

/**
 * Turns a box command as the runner writes it into one Windows starts. `env` is the box command's environment (its
 * `PATH` is searched). Throws a readable error for a program that is not there.
 */
export function windowsCommand(argv: string[], ctx: WindowsBoxContext, env: Record<string, string>, io: { exists?: (file: string) => boolean; read?: (file: string) => string } = {}): WindowsCommand {
	const exists = io.exists ?? existsSync;
	const read = io.read ?? ((file: string) => readFileSync(file, "utf8"));
	const [name, ...rest] = argv;
	if (!name) throw new Error("empty command");
	const base = name.toLowerCase();
	const path = env.PATH ?? "";
	const pathext = env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD";
	let program: string | null = null;
	let extraEnv: Record<string, string> = {};
	if (base === "sh") program = ctx.tools.sh;
	else if (base === "bash") program = ctx.tools.bash;
	else if (base === "python3" || base === "python") program = ctx.tools.python;
	else if (base === "bun") {
		program = whichWindows("bun", path, pathext, exists);
		if (!program && ctx.runner) {
			program = ctx.runner;
			extraEnv = { BUN_BE_BUN: "1" };
		}
	} else program = whichWindows(name, path, pathext, exists);
	if (!program) throw new Error(`${name} is not installed on this PC (or not on Path)`);

	// Git Bash and its MSYS tools (`<Git>\usr\bin`) read `C:\…` arguments badly (GNU tar takes `C:` for a host name):
	// give them `/c/…`. Only them: `git.exe` and the rest of `<Git>\bin` / `<Git>\mingw64\bin` are native Windows
	// programs, which read `/c/Users/…` as `C:\c\Users\…` (a worktree made there, then ENOENT on the real folder).
	const msys = SHELLS.has(base) || isMsysProgram(program, ctx.tools);
	const args = msys ? rest.map((a) => (/^[A-Za-z]:[\\/]/.test(a) ? toMsysPath(a) : a)) : rest;

	if (/\.(cmd|bat)$/i.test(program)) {
		let text = "";
		try {
			text = read(program);
		} catch {
			// Unreadable: run it through cmd.
		}
		const script = npmShimTarget(program, text);
		const node = script ? (whichWindows("node", win32.dirname(program), pathext, exists) ?? whichWindows("node", path, pathext, exists)) : null;
		if (script && node && exists(script)) return { argv: [node, script, ...args], env: extraEnv, verbatim: false };
		return { argv: cmdShim(env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe", program, args), env: extraEnv, verbatim: true };
	}
	return { argv: [program, ...args], env: extraEnv, verbatim: false };
}

/** Ends a process and everything it started (`taskkill /T /F`): Windows has no process groups to signal. */
export function killTreeArgv(pid: number): string[] {
	return ["taskkill", "/T", "/F", "/PID", String(pid)];
}

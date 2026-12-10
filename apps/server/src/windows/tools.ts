import { win32 } from "node:path";

/**
 * What direct mode on Windows runs its scripts with. A stock Windows PC has none of `bash`, `sh` or `python3` on
 * `Path`: Git for Windows only puts `Git\cmd\git.exe` there, and `python3` is the Microsoft Store's alias stub. They
 * are found where they are installed instead, and saved in `config.json` (`windowsTools`) at setup.
 */
export interface WindowsTools {
	/** `<Git>\bin\bash.exe`. */
	bash: string;
	/** `<Git>\bin\sh.exe`. */
	sh: string;
	/** `<Git>\usr\bin`: the coreutils (`sed`, `find`, `tar`, `sha256sum`, …) the runner's scripts use. */
	coreutils: string;
	/** A real Python 3 (`python.exe`), never the Store stub under `WindowsApps`. */
	python: string;
	/** `%SystemRoot%\System32\tar.exe` (bsdtar), or Git's GNU tar. */
	tar: string;
}

export interface WindowsToolsProbe {
	env: Record<string, string | undefined>;
	exists: (path: string) => boolean;
	/** Runs a command and returns its exit code and stdout (`where git`, `py -3 -c …`). */
	run: (argv: string[]) => Promise<{ code: number; stdout: string }>;
}

/** What is missing, with what to install and how. Empty when everything was found. */
export interface WindowsToolsMissing {
	tool: "Git for Windows" | "Python 3" | "tar";
	why: string;
	/** Lines to show under it: where to get it, and a winget command. */
	install: string[];
}

export const GIT_FOR_WINDOWS_URL = "https://git-scm.com/download/win";
export const PYTHON_URL = "https://www.python.org/downloads/windows/";

export const INSTALL_HINTS: Record<WindowsToolsMissing["tool"], string[]> = {
	"Git for Windows": [`Download it from ${GIT_FOR_WINDOWS_URL}, or in PowerShell run:`, "  winget install --id Git.Git -e", "Keep the default install folder. It brings bash, sh and the Unix tools the runner uses."],
	"Python 3": [`Download it from ${PYTHON_URL}, or in PowerShell run:`, "  winget install --id Python.Python.3.12 -e", 'The "python3" that opens the Microsoft Store does not count: it is only a shortcut to the Store.'],
	tar: ["tar.exe comes with Windows 10 (1803) and later, and with Git for Windows. Update Windows or install Git for Windows."],
};

/** The Microsoft Store's `python.exe` / `python3.exe` alias: it opens the Store instead of running Python. */
export const isStoreStub = (path: string) => /[\\/]WindowsApps[\\/]/i.test(path);

/** The folders a Git for Windows install can be in, most likely first. */
export function gitRoots(env: Record<string, string | undefined>, whereGit: string[]): string[] {
	const roots: string[] = [];
	for (const base of [env.ProgramFiles, env.ProgramW6432, env["ProgramFiles(x86)"]]) if (base) roots.push(win32.join(base, "Git"));
	if (env.LOCALAPPDATA) roots.push(win32.join(env.LOCALAPPDATA, "Programs", "Git"));
	// `where git`: `<Git>\cmd\git.exe`, `<Git>\bin\git.exe` or `<Git>\mingw64\bin\git.exe`; Scoop's shims are skipped.
	for (const exe of whereGit) {
		const dir = win32.dirname(exe.trim());
		const up = win32.dirname(dir);
		if (/[\\/]mingw(32|64)[\\/]bin$/i.test(dir)) roots.push(win32.dirname(up));
		else roots.push(up);
	}
	const seen = new Set<string>();
	return roots.filter((root) => {
		const key = root.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

const lines = (text: string) =>
	text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);

/** Git for Windows' `bin` and `usr\bin`, or null. */
export async function findGitBash(probe: WindowsToolsProbe): Promise<Pick<WindowsTools, "bash" | "sh" | "coreutils"> | null> {
	const where = await probe.run(["where", "git"]).catch(() => ({ code: 1, stdout: "" }));
	for (const root of gitRoots(probe.env, where.code === 0 ? lines(where.stdout) : [])) {
		const bash = win32.join(root, "bin", "bash.exe");
		const sh = win32.join(root, "bin", "sh.exe");
		const coreutils = win32.join(root, "usr", "bin");
		if (probe.exists(bash) && probe.exists(sh) && probe.exists(win32.join(coreutils, "sed.exe"))) return { bash, sh, coreutils };
	}
	return null;
}

/**
 * A Python 3 that runs: the `py` launcher's, then `python`, then `python3`. A candidate counts only when it prints its
 * own path from `sys.executable` and major version 3, which the Store stub never does.
 */
export async function findPython(probe: WindowsToolsProbe): Promise<string | null> {
	const script = "import sys; print(sys.version_info[0]); print(sys.executable)";
	for (const launcher of [["py", "-3"], ["python"], ["python3"]]) {
		const res = await probe.run([...launcher, "-c", script]).catch(() => ({ code: 1, stdout: "" }));
		if (res.code !== 0) continue;
		const [major, exe] = lines(res.stdout);
		if (major === "3" && exe && !isStoreStub(exe) && probe.exists(exe)) return exe;
	}
	return null;
}

export async function findWindowsTools(probe: WindowsToolsProbe): Promise<{ tools: WindowsTools | null; missing: WindowsToolsMissing[] }> {
	const missing: WindowsToolsMissing[] = [];
	const git = await findGitBash(probe);
	if (!git) missing.push({ tool: "Git for Windows", why: "bash, sh and the Unix tools the runner's scripts use", install: INSTALL_HINTS["Git for Windows"] });
	const python = await findPython(probe);
	if (!python) missing.push({ tool: "Python 3", why: "the git sign-in helper and terminals", install: INSTALL_HINTS["Python 3"] });
	const systemTar = probe.env.SystemRoot ? win32.join(probe.env.SystemRoot, "System32", "tar.exe") : null;
	const tar = systemTar && probe.exists(systemTar) ? systemTar : git && probe.exists(win32.join(git.coreutils, "tar.exe")) ? win32.join(git.coreutils, "tar.exe") : null;
	if (!tar) missing.push({ tool: "tar", why: "moving workspaces and agent sign-ins", install: INSTALL_HINTS.tar });
	return { tools: git && python && tar ? { ...git, python, tar } : null, missing };
}

/**
 * `C:\Users\me\x` → `/c/Users/me/x`: how Git Bash and its tools (`tar` above all, which reads `C:` as a remote host)
 * want a Windows path. Anything that is not a drive path is returned as it is.
 */
export function toMsysPath(path: string): string {
	const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(path);
	if (!m) return path;
	return `/${m[1]!.toLowerCase()}/${m[2]!.replace(/\\/g, "/")}`.replace(/\/+$/, "") || "/";
}

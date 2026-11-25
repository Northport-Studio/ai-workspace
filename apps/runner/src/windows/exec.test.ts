import { describe, expect, test } from "bun:test";
import { cmdArg, cmdShim, envGet, isMsysProgram, npmShimTarget, type WindowsBoxContext, whichWindows, windowsBoxEnv, windowsCommand } from "./exec.ts";

const GIT = "C:\\Program Files\\Git";
const ctx = (over: Partial<WindowsBoxContext> = {}): WindowsBoxContext => ({
	tools: { bash: `${GIT}\\bin\\bash.exe`, sh: `${GIT}\\bin\\sh.exe`, coreutils: `${GIT}\\usr\\bin`, python: "C:\\Python312\\python.exe", tar: "C:\\Windows\\System32\\tar.exe" },
	toolsDir: "C:\\Users\\hen\\.yard\\tools",
	runner: "C:\\Users\\hen\\.yard\\bin\\yard.exe",
	host: { Path: "C:\\Windows\\System32;C:\\Users\\hen\\AppData\\Roaming\\npm;C:\\Program Files\\nodejs", SystemRoot: "C:\\Windows", PATHEXT: ".COM;.EXE;.BAT;.CMD", ComSpec: "C:\\Windows\\System32\\cmd.exe", USERPROFILE: "C:\\Users\\hen", APPDATA: "C:\\Users\\hen\\AppData\\Roaming", SECRET_TOKEN: "x" },
	...over,
});

const HOME = "D:\\yard\\ws-1\\.yard\\userhome";

describe("a git-lfs folder the runner found (resolveToolPath)", () => {
	test("is on every box command's PATH once added to the runner's own, after the machine's", async () => {
		const { addToProcessPath } = await import("../tool-path.ts");
		const c = ctx();
		addToProcessPath(["C:\\Program Files\\Git LFS"], c.host, ";");
		const path = windowsBoxEnv(c, HOME).PATH!.split(";");
		expect(path).toContain("C:\\Program Files\\Git LFS");
		expect(path.indexOf("C:\\Program Files\\Git LFS")).toBeGreaterThan(path.indexOf("C:\\Program Files\\nodejs"));
		expect(path.some((dir) => /msys64/i.test(dir))).toBe(false);
	});
});

describe("the environment of a box command on Windows", () => {
	test("the workspace's own home, the tools first on PATH, nothing else of the runner's", () => {
		const env = windowsBoxEnv(ctx(), HOME);
		expect(env.USERPROFILE).toBe(HOME);
		expect(env.HOME).toBe(HOME);
		expect(env.APPDATA).toBe(`${HOME}\\AppData\\Roaming`);
		expect(env.LOCALAPPDATA).toBe(`${HOME}\\AppData\\Local`);
		expect(env.TEMP).toBe(`${HOME}\\AppData\\Local\\Temp`);
		expect(env.HOMEDRIVE).toBe("D:");
		expect(env.SystemRoot).toBe("C:\\Windows");
		expect(env.CHERE_INVOKING).toBe("1");
		expect(env.SECRET_TOKEN).toBeUndefined();
		expect(env.PATH!.split(";").slice(0, 4)).toEqual(["C:\\Users\\hen\\.yard\\tools\\bin", `${GIT}\\bin`, `${GIT}\\usr\\bin`, "C:\\Python312"]);
		expect(env.PATH).toContain("C:\\Program Files\\nodejs");
		expect(envGet({ Path: "x" }, "PATH")).toBe("x");
	});
});

describe("commands translated for Windows", () => {
	const files = new Set(
		[
			"C:\\Users\\hen\\AppData\\Roaming\\npm\\claude.cmd",
			"C:\\Users\\hen\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js",
			"C:\\Program Files\\nodejs\\node.exe",
			"C:\\Users\\hen\\AppData\\Roaming\\npm\\codex.cmd",
			"C:\\Users\\hen\\.local\\bin\\claude.exe",
		].map((f) => f.toLowerCase()),
	);
	const io = {
		exists: (f: string) => files.has(f.toLowerCase()),
		read: (f: string) =>
			f.endsWith("claude.cmd")
				? '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n'
				: "@echo off\r\nsomething-else.exe %*\r\n",
	};
	const env = windowsBoxEnv(ctx(), HOME);

	test("sh, bash and python3 are the programs setup found; drive paths become Git Bash paths", () => {
		const sh = windowsCommand(["sh", "-c", 'cd "$1" && ls', "sh", "C:\\Users\\hen\\x"], ctx(), env, io);
		expect(sh.argv).toEqual([`${GIT}\\bin\\sh.exe`, "-c", 'cd "$1" && ls', "sh", "/c/Users/hen/x"]);
		expect(windowsCommand(["python3", "C:\\t\\yard-git-auth.py"], ctx(), env, io).argv).toEqual(["C:\\Python312\\python.exe", "C:\\t\\yard-git-auth.py"]);
	});

	test("Git's own tools get Git Bash paths too: GNU tar reads C: as a host", () => {
		files.add(`${GIT}\\usr\\bin\\tar.exe`.toLowerCase());
		const tar = windowsCommand(["tar", "-xzf", "C:\\run/creds/a.tgz", "-C", "C:\\run/creds/a"], ctx(), env, io);
		expect(tar.argv).toEqual([`${GIT}\\usr\\bin\\tar.exe`, "-xzf", "/c/run/creds/a.tgz", "-C", "/c/run/creds/a"]);
		files.delete(`${GIT}\\usr\\bin\\tar.exe`.toLowerCase());
	});

	test("git.exe is a native program: its drive paths stay as written, not /c/… (it would read them as C:\\c\\…)", () => {
		files.add(`${GIT}\\bin\\git.exe`.toLowerCase());
		const git = windowsCommand(["git", "-c", "core.longpaths=true", "worktree", "add", "-q", "-b", "ctr/x", "C:\\Users\\hen\\ws\\p\\repo", "main"], ctx(), env, io);
		expect(git.argv).toEqual([`${GIT}\\bin\\git.exe`, "-c", "core.longpaths=true", "worktree", "add", "-q", "-b", "ctr/x", "C:\\Users\\hen\\ws\\p\\repo", "main"]);
		files.delete(`${GIT}\\bin\\git.exe`.toLowerCase());
	});

	test("Git's MinGW programs (mingw64\\bin) keep drive paths too", () => {
		const lfs = `${GIT}\\mingw64\\bin\\git-lfs.exe`;
		files.add(lfs.toLowerCase());
		expect(windowsCommand([lfs, "track", "D:\\a\\b"], ctx(), env, io).argv).toEqual([lfs, "track", "D:\\a\\b"]);
		files.delete(lfs.toLowerCase());
	});

	test("bash by name or by its full path gets Git Bash paths", () => {
		expect(windowsCommand(["bash", "-c", "x", "bash", "C:\\a"], ctx(), env, io).argv).toEqual([`${GIT}\\bin\\bash.exe`, "-c", "x", "bash", "/c/a"]);
		files.add(`${GIT}\\bin\\bash.exe`.toLowerCase());
		expect(windowsCommand([`${GIT}\\bin\\bash.exe`, "C:\\a"], ctx(), env, io).argv).toEqual([`${GIT}\\bin\\bash.exe`, "/c/a"]);
		files.delete(`${GIT}\\bin\\bash.exe`.toLowerCase());
	});

	test("which programs are MSYS ones", () => {
		const tools = ctx().tools;
		expect(isMsysProgram(`${GIT}\\usr\\bin\\sed.exe`, tools)).toBe(true);
		expect(isMsysProgram(`${GIT}\\bin\\SH.EXE`, tools)).toBe(true);
		expect(isMsysProgram(`${GIT}\\bin\\git.exe`, tools)).toBe(false);
		expect(isMsysProgram(`${GIT}\\cmd\\git.exe`, tools)).toBe(false);
		expect(isMsysProgram(`${GIT}\\mingw64\\bin\\git.exe`, tools)).toBe(false);
		expect(isMsysProgram(`${GIT}\\usr\\binary\\x.exe`, tools)).toBe(false);
	});

	test("bun without Bun installed: the compiled runner acting as Bun", () => {
		const bun = windowsCommand(["bun", "C:\\t\\yard-shot.ts", "screen"], ctx(), env, io);
		expect(bun.argv).toEqual(["C:\\Users\\hen\\.yard\\bin\\yard.exe", "C:\\t\\yard-shot.ts", "screen"]);
		expect(bun.env).toEqual({ BUN_BE_BUN: "1" });
	});

	test("an npm shim runs as node <script>, with no cmd quoting in the way", () => {
		const cmd = windowsCommand(["claude", "-p", 'fix "this" & that %PATH%'], ctx(), env, io);
		expect(cmd.argv).toEqual(["C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\hen\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js", "-p", 'fix "this" & that %PATH%']);
		expect(cmd.verbatim).toBe(false);
	});

	test("any other batch file goes through cmd, every argument escaped", () => {
		const cmd = windowsCommand(["codex", "exec", "a & b"], ctx(), env, io);
		expect(cmd.verbatim).toBe(true);
		expect(cmd.argv.slice(0, 4)).toEqual(["C:\\Windows\\System32\\cmd.exe", "/d", "/s", "/c"]);
		expect(cmd.argv[4]).toBe('"C:\\Users\\hen\\AppData\\Roaming\\npm\\codex.cmd ^^^"exec^^^" ^^^"a^^^ ^^^&^^^ b^^^""');
		expect(cmdArg('say "hi"')).toBe('^^^"say^^^ \\^^^"hi\\^^^"^^^"');
		expect(cmdShim("cmd.exe", "C:\\a b\\x.cmd", [])[4]).toBe('"C:\\a^ b\\x.cmd"');
	});

	test("a program that is not there is said so", () => {
		expect(() => windowsCommand(["cursor-agent"], ctx(), env, io)).toThrow("cursor-agent is not installed on this PC");
	});

	test("PATHEXT decides; an extension-less file (a Git Bash script) is never run directly", () => {
		const have = new Set(["c:\\bin\\yard", "c:\\bin\\yard.cmd"]);
		expect(whichWindows("yard", "C:\\bin", ".EXE;.CMD", (f) => have.has(f.toLowerCase()))).toBe("C:\\bin\\yard.cmd");
		expect(whichWindows("yard.cmd", "C:\\bin", ".EXE;.CMD", (f) => have.has(f.toLowerCase()))).toBe("C:\\bin\\yard.cmd");
	});

	test("npm shim targets", () => {
		expect(npmShimTarget("C:\\npm\\x.cmd", 'SET "_prog=node"\r\n"%_prog%"  "%dp0%\\node_modules\\x\\bin\\x.js" %*')).toBe("C:\\npm\\node_modules\\x\\bin\\x.js");
		expect(npmShimTarget("C:\\npm\\x.cmd", "other.exe %*")).toBeNull();
	});
});

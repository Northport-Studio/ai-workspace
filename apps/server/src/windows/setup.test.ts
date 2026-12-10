import { describe, expect, test } from "bun:test";
import { serviceDataDir } from "../service.ts";
import { launcherFiles } from "./launchers.ts";
import { actionBlock, homeRootProblem, missingToolsBlock, windowsDirectWarning } from "./setup.ts";
import { launcherDataDir, parseSchtasksQuery, stopLauncherArgv, supportsHeadless, taskLauncher, taskXml } from "./task.ts";
import { findWindowsTools, gitRoots, isStoreStub, toMsysPath, type WindowsToolsProbe } from "./tools.ts";

const ENV = { ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\hen\\AppData\\Local", SystemRoot: "C:\\Windows" };
const GIT = "C:\\Program Files\\Git";
const gitFiles = (root: string) => [`${root}\\bin\\bash.exe`, `${root}\\bin\\sh.exe`, `${root}\\usr\\bin\\sed.exe`, `${root}\\usr\\bin\\tar.exe`];

function probe(files: string[], answers: Record<string, { code: number; stdout: string }>, env: Record<string, string> = ENV): WindowsToolsProbe {
	const have = new Set(files.map((f) => f.toLowerCase()));
	return {
		env,
		exists: (path) => have.has(path.toLowerCase()),
		run: async (argv) => answers[argv.slice(0, argv[0] === "py" ? 2 : 1).join(" ")] ?? { code: 1, stdout: "" },
	};
}
const python = (exe: string) => ({ code: 0, stdout: `3\r\n${exe}\r\n` });

describe("finding the tools on a Windows PC", () => {
	test("Git for Windows in Program Files, Python through the py launcher, the system tar", async () => {
		const exe = "C:\\Users\\hen\\AppData\\Local\\Programs\\Python\\Python312\\python.exe";
		const found = await findWindowsTools(probe([...gitFiles(GIT), exe, "C:\\Windows\\System32\\tar.exe"], { "py -3": python(exe) }));
		expect(found.missing).toEqual([]);
		expect(found.tools).toEqual({ bash: `${GIT}\\bin\\bash.exe`, sh: `${GIT}\\bin\\sh.exe`, coreutils: `${GIT}\\usr\\bin`, python: exe, tar: "C:\\Windows\\System32\\tar.exe" });
	});

	test("Git installed per user, or where `where git` says", async () => {
		const user = "C:\\Users\\hen\\AppData\\Local\\Programs\\Git";
		const found = await findWindowsTools(probe([...gitFiles(user), "C:\\Py\\python.exe"], { python: python("C:\\Py\\python.exe") }));
		expect(found.tools?.bash).toBe(`${user}\\bin\\bash.exe`);
		// No System32 tar: Git's GNU tar.
		expect(found.tools?.tar).toBe(`${user}\\usr\\bin\\tar.exe`);
		expect(gitRoots({}, ["D:\\Tools\\Git\\cmd\\git.exe", "E:\\G\\mingw64\\bin\\git.exe"])).toEqual(["D:\\Tools\\Git", "E:\\G"]);
	});

	test("the Microsoft Store stub does not count as Python", async () => {
		const stub = "C:\\Users\\hen\\AppData\\Local\\Microsoft\\WindowsApps\\python3.exe";
		expect(isStoreStub(stub)).toBe(true);
		const found = await findWindowsTools(probe([...gitFiles(GIT), stub, "C:\\Windows\\System32\\tar.exe"], { python3: python(stub) }));
		expect(found.tools).toBeNull();
		expect(found.missing.map((m) => m.tool)).toEqual(["Python 3"]);
		expect(found.missing[0]!.install.join("\n")).toContain("winget install --id Python.Python.3.12");
	});

	test("nothing installed: Git and Python are named, each with where to get it", async () => {
		const found = await findWindowsTools(probe(["C:\\Windows\\System32\\tar.exe"], {}));
		expect(found.missing.map((m) => m.tool)).toEqual(["Git for Windows", "Python 3"]);
		const block = missingToolsBlock(found.missing, "yard server up");
		expect(block).toContain("ACTION NEEDED: install Git for Windows and Python 3");
		expect(block).toContain("https://git-scm.com/download/win");
		expect(block).toContain("winget install --id Git.Git -e");
		expect(block).toContain("open a NEW PowerShell window");
	});

	test("Windows paths for Git Bash", () => {
		expect(toMsysPath("C:\\Users\\hen\\.yard\\tools")).toBe("/c/Users/hen/.yard/tools");
		expect(toMsysPath("D:/yard/home/")).toBe("/d/yard/home");
		expect(toMsysPath("C:\\")).toBe("/c");
		expect(toMsysPath("/already/posix")).toBe("/already/posix");
	});
});

describe("setup messages", () => {
	test("the Windows warning names the account and what agents can reach", () => {
		const text = windowsDirectWarning("hen");
		expect(text).toContain("NOT containerized");
		expect(text).toContain("YOUR account (hen)");
		for (const what of ["files", "network", "desktop", "screenshots", "keystrokes", "sign-ins", "no memory or"]) expect(text).toContain(what);
	});

	test("an action block stands out from step lines", () => {
		const block = actionBlock("add yard to your PATH", ["C:\\Yard\\bin is not on your Path."]);
		expect(block.split("\n")).toContain("  ACTION NEEDED: add yard to your PATH");
		expect(block).toMatch(/^\n={72}\n/);
	});

	test("folders for workspaces", () => {
		expect(homeRootProblem("D:\\yard", "win32")).toBeNull();
		expect(homeRootProblem("yard", "win32")).toContain("not an absolute path");
		expect(homeRootProblem(`D:\\${"x".repeat(70)}`, "win32")).toContain("260 characters");
		expect(homeRootProblem("/srv/yard", "linux")).toBeNull();
	});
});

describe("tool launchers", () => {
	test("Windows: a .cmd and a Git Bash script per command, the compiled runner acting as Bun", () => {
		const files = launcherFiles("C:\\Users\\hen\\.yard\\tools", { platform: "win32", runner: "C:\\Users\\hen\\.yard\\bin\\yard.exe" });
		expect(files["yard.cmd"]!.text).toBe('@echo off\r\nsetlocal\r\nset "BUN_BE_BUN=1"\r\n"C:\\Users\\hen\\.yard\\bin\\yard.exe" "C:\\Users\\hen\\.yard\\tools\\yard.ts" %*\r\nexit /b %ERRORLEVEL%\r\n');
		expect(files.yard!.text).toBe("#!/bin/sh\nBUN_BE_BUN=1 exec '/c/Users/hen/.yard/bin/yard.exe' '/c/Users/hen/.yard/tools/yard.ts' \"$@\"\n");
		expect(files["yard-shot.cmd"]).toBeDefined();
		expect(files["yard-canvas"]).toBeDefined();
		// No virtual display on Windows: nothing on stdout, a note on stderr.
		expect(files["yard-display"]!.text).toContain(">&2");
		expect(launcherFiles("C:\\t", { platform: "win32", runner: null, sh: "C:\\Git\\bin\\sh.exe" })["askpass.cmd"]!.text).toBe('@echo off\r\n"C:\\Git\\bin\\sh.exe" "/c/t/askpass.sh" %*\r\n');
	});

	test("Linux from a checkout: bun from PATH, yard-display runs the script", () => {
		const files = launcherFiles("/var/lib/yard/tools", { platform: "linux", runner: null });
		expect(files.yard!.text).toBe("#!/bin/sh\nexec bun '/var/lib/yard/tools/yard.ts' \"$@\"\n");
		expect(files["yard-display"]!.text).toContain("'/var/lib/yard/tools/yard-display.sh'");
		expect(Object.keys(files).some((name) => name.endsWith(".cmd"))).toBe(false);
	});
});

describe("the logon task", () => {
	test("the launcher sets the environment, restarts the runner, and stops on a clean exit or a refused token", () => {
		const text = taskLauncher(["C:\\Yard\\bin\\yard.exe", "runner"], { PATH: "x", HOME: "y", RUNNER_DATA_DIR: "C:\\Users\\hen\\.yard", RUNNER_MODE: "direct", RUNNER_HOME_ROOT: "D:\\100%" }, "C:\\Users\\hen\\.yard\\logs\\runner.log", 78);
		expect(text).toContain('set "RUNNER_MODE=direct"\r\n');
		expect(text).toContain('set "RUNNER_HOME_ROOT=D:\\100%%"');
		expect(text).not.toContain('set "PATH=');
		expect(text).toContain('"C:\\Yard\\bin\\yard.exe" "runner" start >> "C:\\Users\\hen\\.yard\\logs\\runner.log" 2>&1');
		expect(text).toContain('if "%CODE%"=="78" exit /b %CODE%');
		expect(launcherDataDir(text)).toBe("C:\\Users\\hen\\.yard");
		expect(serviceDataDir(text)).toBe("C:\\Users\\hen\\.yard");
	});

	test("the task runs at logon of this user, in their session, without admin rights", () => {
		const text = taskXml({ user: "PC\\hen", launcher: "C:\\Users\\hen\\AppData\\Local\\Yard\\tasks\\yard-runner.cmd", description: "Yard runner" });
		expect(text).toContain("<LogonTrigger>");
		expect(text).toContain("<UserId>PC\\hen</UserId>");
		expect(text).toContain("<LogonType>InteractiveToken</LogonType>");
		expect(text).toContain("<RunLevel>LeastPrivilege</RunLevel>");
		expect(text).toContain("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>");
		expect(text).toContain("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>");
		expect(text).toContain("&quot;C:\\Users\\hen\\AppData\\Local\\Yard\\tasks\\yard-runner.cmd&quot;");
	});

	test("no console window on Windows 10 1809 and later: the launcher runs under conhost --headless", () => {
		const headless = taskXml({ user: "PC\\hen", launcher: "C:\\t\\yard-runner.cmd", description: "d", headless: true });
		expect(headless).toContain("<Command>%SystemRoot%\\System32\\conhost.exe</Command>");
		expect(headless).toContain("<Arguments>--headless %SystemRoot%\\System32\\cmd.exe /d /c &quot;C:\\t\\yard-runner.cmd&quot;</Arguments>");
		expect(supportsHeadless("10.0.22631")).toBe(true);
		expect(supportsHeadless("10.0.17763")).toBe(true);
		expect(supportsHeadless("10.0.17134")).toBe(false);
		expect(supportsHeadless("6.3.9600")).toBe(false);
	});

	test("stopping ends the launcher's tree by its command line, quoting the path for PowerShell", () => {
		const argv = stopLauncherArgv("C:\\Users\\o'neil\\AppData\\Local\\Yard\\tasks\\yard-runner.cmd");
		expect(argv.slice(0, 4)).toEqual(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command"]);
		expect(argv[4]).toContain("Contains('C:\\Users\\o''neil\\AppData\\Local\\Yard\\tasks\\yard-runner.cmd')");
		expect(argv[4]).toContain("taskkill.exe /T /F /PID");
	});

	test("schtasks /Query output", () => {
		const running = "Folder: \\Yard\r\nHostName:  PC\r\nTaskName:  \\Yard\\yard-runner\r\nStatus:  Running\r\nLast Result:  267009\r\nScheduled Task State:  Enabled\r\n";
		expect(parseSchtasksQuery(running)).toEqual({ loaded: true, running: true, enabled: true, lastExitCode: 267009, state: "running" });
		expect(parseSchtasksQuery("Status:  Ready\r\nLast Result:  0\r\nScheduled Task State:  Disabled\r\n")).toMatchObject({ running: false, enabled: false, lastExitCode: 0 });
		expect(parseSchtasksQuery("")).toMatchObject({ loaded: false });
	});
});

/**
 * Direct mode finds a git-lfs the runner's PATH lacks: on the login shell's PATH or in the usual folders on macOS and
 * Linux; in the registry's current `Path`, Git for Windows' `mingw64\bin` or Git LFS's folder on Windows. An MSYS2
 * git-lfs is never added, only named.
 */
import { describe, expect, test } from "bun:test";
import { addToProcessPath, expandWindowsVars, parseRegPath, resolveToolPath, type ToolPathProbe } from "./tool-path.ts";

const probe = (over: Partial<ToolPathProbe> & { files: string[]; runs?: Record<string, string> }): ToolPathProbe => ({
	platform: "linux",
	env: {},
	home: "/home/h",
	exists: (file) => over.files.includes(file),
	run: async (argv) => {
		const out = over.runs?.[argv.join(" ")];
		return out === undefined ? { code: 1, stdout: "" } : { code: 0, stdout: out };
	},
	...over,
});

describe("resolveToolPath on macOS and Linux", () => {
	test("nothing to add when git-lfs is on PATH already", async () => {
		expect(await resolveToolPath(probe({ env: { PATH: "/usr/bin" }, files: ["/usr/bin/git-lfs"] }))).toEqual({ add: [], gitLfs: "/usr/bin/git-lfs", msys2: null });
	});

	test("a git-lfs only the login shell's PATH has (Homebrew) is added", async () => {
		const p = probe({ env: { PATH: "/usr/bin:/bin", SHELL: "/bin/zsh" }, files: ["/opt/homebrew/bin/git-lfs"], runs: { '/bin/zsh -lc printf %s "$PATH"': "/opt/homebrew/bin:/usr/bin:/bin" } });
		expect(await resolveToolPath(p)).toEqual({ add: ["/opt/homebrew/bin"], gitLfs: "/opt/homebrew/bin/git-lfs", msys2: null });
	});

	test("the usual folders when the login shell has nothing more", async () => {
		const p = probe({ env: { PATH: "/usr/bin" }, files: ["/home/h/.local/bin/git-lfs"] });
		expect((await resolveToolPath(p)).add).toEqual(["/home/h/.local/bin"]);
	});

	test("nowhere: nothing added, not found", async () => {
		expect(await resolveToolPath(probe({ env: { PATH: "/usr/bin" }, files: [] }))).toEqual({ add: [], gitLfs: null, msys2: null });
	});
});

describe("resolveToolPath on Windows", () => {
	const win = { platform: "win32" as const, env: { PATH: "C:\\Program Files\\Git\\bin;C:\\Windows\\system32", ProgramFiles: "C:\\Program Files", SystemDrive: "C:", LOCALAPPDATA: "C:\\Users\\h\\AppData\\Local" }, home: "C:\\Users\\h" };

	test("winget's Git LFS folder, from the registry Path the runner's frozen Path lacks", async () => {
		const reg = "\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment\r\n    Path    REG_EXPAND_SZ    %SystemRoot%\\system32;C:\\Program Files\\Git LFS\\\r\n";
		const p = probe({ ...win, files: ["C:\\Program Files\\Git LFS\\git-lfs.exe"], runs: { "reg query HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment /v Path": reg } });
		const found = await resolveToolPath(p);
		expect(found.add).toEqual(["C:\\Program Files\\Git LFS\\"]);
		expect(found.gitLfs).toBe("C:\\Program Files\\Git LFS\\git-lfs.exe");
	});

	test("Git for Windows' own mingw64\\bin, when the registry says nothing", async () => {
		const p = probe({ ...win, gitRoot: "D:\\Tools\\Git", files: ["D:\\Tools\\Git\\mingw64\\bin\\git-lfs.exe"] });
		expect((await resolveToolPath(p)).add).toEqual(["D:\\Tools\\Git\\mingw64\\bin"]);
	});

	test("%ProgramFiles%\\Git LFS without anything in the registry", async () => {
		const p = probe({ ...win, files: ["C:\\Program Files\\Git LFS\\git-lfs.exe"] });
		expect((await resolveToolPath(p)).add).toEqual(["C:\\Program Files\\Git LFS"]);
	});

	test("an MSYS2 git-lfs is never added, only named", async () => {
		const reg = "    Path    REG_SZ    C:\\msys64\\ucrt64\\bin;C:\\Windows\r\n";
		const p = probe({ ...win, files: ["C:\\msys64\\ucrt64\\bin\\git-lfs.exe"], runs: { "reg query HKCU\\Environment /v Path": reg } });
		expect(await resolveToolPath(p)).toEqual({ add: [], gitLfs: null, msys2: "C:\\msys64\\ucrt64\\bin\\git-lfs.exe" });
	});

	test("an MSYS2 git-lfs on the runner's PATH does not count as found", async () => {
		const p = probe({ ...win, env: { ...win.env, PATH: `C:\\msys64\\ucrt64\\bin;${win.env.PATH}` }, files: ["C:\\msys64\\ucrt64\\bin\\git-lfs.exe", "C:\\Program Files\\Git LFS\\git-lfs.exe"] });
		expect((await resolveToolPath(p)).add).toEqual(["C:\\Program Files\\Git LFS"]);
	});
});

describe("helpers", () => {
	test("reg query output and %VAR% expansion", () => {
		expect(parseRegPath("\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\x\r\n\r\n")).toBe("%USERPROFILE%\\bin;C:\\x");
		expect(parseRegPath("ERROR: The system was unable to find the specified registry key or value.")).toBeNull();
		expect(expandWindowsVars("%UserProfile%\\bin;%NOPE%", { USERPROFILE: "C:\\Users\\h" })).toBe("C:\\Users\\h\\bin;%NOPE%");
	});

	test("addToProcessPath appends each folder once", () => {
		const env: Record<string, string | undefined> = { PATH: "/a:/b" };
		addToProcessPath(["/c", "/a"], env);
		addToProcessPath(["/c"], env);
		expect(env.PATH).toBe("/a:/b:/c");
	});
});

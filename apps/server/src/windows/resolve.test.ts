import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import type { PersistedConfig } from "../persist.ts";
import { ensureWindowsTools, windowsDriverContext, type WindowsToolsConfig } from "./resolve.ts";
import type { WindowsTools, WindowsToolsProbe } from "./tools.ts";

const ENV = { ProgramFiles: "C:\\Program Files", SystemRoot: "C:\\Windows" };
const GIT = "C:\\Program Files\\Git";
const PY = "C:\\Python312\\python.exe";
const FILES = [`${GIT}\\bin\\bash.exe`, `${GIT}\\bin\\sh.exe`, `${GIT}\\usr\\bin\\sed.exe`, "C:\\Windows\\System32\\tar.exe", PY];
const TOOLS: WindowsTools = { bash: `${GIT}\\bin\\bash.exe`, sh: `${GIT}\\bin\\sh.exe`, coreutils: `${GIT}\\usr\\bin`, python: PY, tar: "C:\\Windows\\System32\\tar.exe" };

function probe(files: string[]): WindowsToolsProbe {
	const have = new Set(files.map((f) => f.toLowerCase()));
	return {
		env: ENV,
		exists: (path) => have.has(path.toLowerCase()),
		run: async (argv) => (argv[0] === "py" ? { code: 0, stdout: `3\r\n${PY}\r\n` } : { code: 1, stdout: "" }),
	};
}

function saver() {
	const saved: Partial<PersistedConfig>[] = [];
	return { saved, save: (_dir: string, patch: Partial<PersistedConfig>) => void saved.push(patch) };
}

const direct = (windowsTools: WindowsTools | null = null): WindowsToolsConfig => ({ dataDir: "C:\\Users\\hen\\.yard", mode: "direct", windowsTools });

describe("Windows tools at start-up", () => {
	test("a config without them finds, saves and sets them", async () => {
		const config = direct();
		const { saved, save } = saver();
		const found = await ensureWindowsTools(config, { probe: probe(FILES), save, platform: "win32" });
		expect(found.tools).toEqual(TOOLS);
		expect(saved).toEqual([{ windowsTools: TOOLS }]);
		expect(config.windowsTools).toEqual(TOOLS);
		// ...and the driver then gets a Windows context, not the POSIX path.
		expect(windowsDriverContext(config, { toolsDir: "C:\\t", runner: null, host: {}, platform: "win32" })?.tools).toEqual(TOOLS);
	});

	test("saved tools that are still there are kept without looking again", async () => {
		const { saved, save } = saver();
		const found = await ensureWindowsTools(direct(TOOLS), { probe: { ...probe(FILES), run: async () => Promise.reject(new Error("not asked")) }, save, platform: "win32" });
		expect(found.tools).toEqual(TOOLS);
		expect(saved).toEqual([]);
	});

	test("saved tools that are gone are found again", async () => {
		const moved = "D:\\Git";
		const files = [`${moved}\\bin\\bash.exe`, `${moved}\\bin\\sh.exe`, `${moved}\\usr\\bin\\sed.exe`, "C:\\Windows\\System32\\tar.exe", PY];
		const { saved, save } = saver();
		const p = probe(files);
		const found = await ensureWindowsTools(direct(TOOLS), { probe: { ...p, run: async (argv) => (argv[0] === "where" ? { code: 0, stdout: `${moved}\\cmd\\git.exe\r\n` } : p.run(argv)) }, save, platform: "win32" });
		expect(found.tools?.sh).toBe(`${moved}\\bin\\sh.exe`);
		expect(saved).toHaveLength(1);
	});

	test("without Git for Windows: nothing saved, the missing tool named, and no driver context", async () => {
		const config = direct();
		const { saved, save } = saver();
		const found = await ensureWindowsTools(config, { probe: probe([PY, "C:\\Windows\\System32\\tar.exe"]), save, platform: "win32" });
		expect(found.tools).toBeNull();
		expect(found.missing.map((m) => m.tool)).toEqual(["Git for Windows"]);
		expect(saved).toEqual([]);
		expect(() => windowsDriverContext(config, { toolsDir: "C:\\t", runner: null, host: {}, platform: "win32" })).toThrow(/needs Git for Windows/);
	});

	test("not Windows, or docker mode: nothing to find and no context", async () => {
		const { saved, save } = saver();
		expect((await ensureWindowsTools(direct(), { probe: probe([]), save, platform: "linux" })).tools).toBeNull();
		expect((await ensureWindowsTools({ ...direct(), mode: "docker" }, { probe: probe([]), save, platform: "win32" })).tools).toBeNull();
		expect(saved).toEqual([]);
		expect(windowsDriverContext(direct(), { toolsDir: "/t", runner: null, host: {}, platform: "linux" })).toBeUndefined();
		expect(windowsDriverContext({ ...direct(), mode: "docker" }, { toolsDir: "C:\\t", runner: null, host: {}, platform: "win32" })).toBeUndefined();
	});
});

describe("the process driver on Windows", () => {
	test("never spawns a bare `sh` without a Windows context", () => {
		const driver = new ProcessDriver(true, { platform: "win32" });
		expect(() => driver.exec({} as BoxSpec, ["git", "status"])).toThrow(/no Windows tools/);
	});
});

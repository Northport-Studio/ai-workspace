import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_FILE, accountNames, assignAccount, encodePowerShell, grantArgv, loadSavedAccounts, loadWindowsAccounts, programRoot, readableByAll, removeScript, revokeArgv, safeDirectoryEnv, setupScript, sharedFor, updateSharedFolders, windowsCommandLine } from "./account.ts";
import { environmentBlock, runAsEnv } from "./runas.ts";

describe("the hidden workspace account (direct mode on Windows)", () => {
	test("short names per data folder, the same however the folder is written, numbered on from those there are", () => {
		const [a, b] = accountNames("C:\\Users\\Henri\\.yard", 2);
		expect(a).toMatch(/^yard-[0-9a-f]{6}-01$/);
		expect(b).toMatch(/^yard-[0-9a-f]{6}-02$/);
		expect(a!.length).toBeLessThanOrEqual(20);
		expect(accountNames("c:\\users\\henri\\.yard\\", 1)[0]).toBe(a);
		expect(accountNames("C:\\Users\\Henri\\other", 1)[0]).not.toBe(a);
		expect(accountNames("C:\\Users\\Henri\\.yard", 1, 8)[0]).toMatch(/-09$/);
	});

	test("each workspace keeps its account; a free one is handed out; one of a workspace that is gone is reused; none left: null", () => {
		const names = ["y-01", "y-02"];
		const one = assignAccount({}, names, "ws_a", null)!;
		expect(one).toEqual({ name: "y-01", assignments: { ws_a: "y-01" } });
		expect(assignAccount(one.assignments, names, "ws_a", null)!.name).toBe("y-01");
		const two = assignAccount(one.assignments, names, "ws_b", null)!;
		expect(two.assignments).toEqual({ ws_a: "y-01", ws_b: "y-02" });
		// Both taken by workspaces that exist: none for a third, which then does not run as the owner either.
		expect(assignAccount(two.assignments, names, "ws_c", new Set(["ws_a", "ws_b"]))).toBeNull();
		// ws_a is gone: its account goes to ws_c, and ws_a's entry with it.
		expect(assignAccount(two.assignments, names, "ws_c", new Set(["ws_b", "ws_c"]))).toEqual({ name: "y-01", assignments: { ws_b: "y-02", ws_c: "y-01" } });
	});

	test("the setup makes a Users-only account, hidden from the sign-in screen, its password saved with DPAPI", () => {
		const script = setupScript(["yard-1a2b3c-01", "yard-1a2b3c-02"], "C:\\Users\\Henri\\.yard\\windows-account.json");
		expect(script).toContain("foreach ($name in @('yard-1a2b3c-01', 'yard-1a2b3c-02'))");
		expect(script).toContain("New-LocalUser -Name $name");
		expect(script).toContain("S-1-5-32-545");
		expect(script).not.toMatch(/Administrators|S-1-5-32-544/);
		expect(script).toContain("SpecialAccounts\\UserList");
		expect(script).toContain("ConvertFrom-SecureString $secure");
		expect(script).toContain("'C:\\Users\\Henri\\.yard\\windows-account.json'");
		// No password on a command line or in the file in the clear.
		expect(script).not.toMatch(/-Password ['"]/);
		expect(removeScript(["yard-1a2b3c-01"], "C:\\f.json")).toContain("Remove-LocalUser -Name $name");
		expect(Buffer.from(encodePowerShell("Get-Date"), "base64").toString("utf16le")).toBe("Get-Date");
	});

	test("a quote in a path cannot end the PowerShell string", () => {
		expect(setupScript(["yard-1"], "C:\\it's\\f.json")).toContain("'C:\\it''s\\f.json'");
	});

	test("the account is granted folders with inheritance, files on themselves, and taken back", () => {
		expect(grantArgv("C:\\Users\\Henri\\yard\\yws-1", "yard-ws-1", "M")).toEqual(["icacls", "C:\\Users\\Henri\\yard\\yws-1", "/grant", "yard-ws-1:(OI)(CI)M", "/Q"]);
		expect(grantArgv("C:\\a.txt", "yard-ws-1", "RX", false)).toEqual(["icacls", "C:\\a.txt", "/grant", "yard-ws-1:RX", "/Q"]);
		expect(revokeArgv("C:\\a", "yard-ws-1")).toEqual(["icacls", "C:\\a", "/remove:g", "yard-ws-1", "/Q"]);
	});

	test("Program Files and Windows need no grant; a program's own folder, or an npm package's, does", () => {
		const env = { SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files" };
		expect(readableByAll("C:\\Program Files\\Git\\bin\\bash.exe", env)).toBe(true);
		expect(readableByAll("C:\\Windows\\System32\\tar.exe", env)).toBe(true);
		expect(readableByAll("C:\\Users\\Henri\\.local\\bin\\claude.exe", env)).toBe(false);
		expect(programRoot("C:\\Users\\Henri\\.local\\bin\\claude.exe")).toBe("C:\\Users\\Henri\\.local\\bin");
		expect(programRoot("C:\\Users\\Henri\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js")).toBe("C:\\Users\\Henri\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex");
		expect(programRoot("C:\\Users\\Henri\\AppData\\Roaming\\npm\\node_modules\\some-cli\\dist\\cli.js")).toBe("C:\\Users\\Henri\\AppData\\Roaming\\npm\\node_modules\\some-cli");
	});

	test("approved folders are per workspace: added once, changed in place, removed, whatever the case of the path", () => {
		let list = updateSharedFolders([], { path: "C:\\Users\\Henri\\Documents\\game", write: false, workspace: "ws_a" });
		list = updateSharedFolders(list, { path: "c:\\users\\henri\\documents\\game", write: true, workspace: "ws_a" });
		list = updateSharedFolders(list, { path: "C:\\Users\\Henri\\Documents\\game", write: false, workspace: "ws_b" });
		expect(list).toEqual([
			{ path: "c:\\users\\henri\\documents\\game", write: true, workspace: "ws_a" },
			{ path: "C:\\Users\\Henri\\Documents\\game", write: false, workspace: "ws_b" },
		]);
		// One from before folders were per workspace counts for every workspace.
		expect(sharedFor([...list, { path: "D:\\old", write: false }], "ws_b").map((f) => f.path)).toEqual(["C:\\Users\\Henri\\Documents\\game", "D:\\old"]);
		expect(updateSharedFolders(list, { path: "C:\\Users\\Henri\\Documents\\Game", write: false, workspace: "ws_a" }, true)).toHaveLength(1);
	});

	test("saved accounts that cannot be read back stop the runner rather than run everything as the owner", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-acct-"));
		try {
			expect(loadWindowsAccounts(dir, () => ({ code: 0, stdout: "[]" }))).toBeNull();
			writeFileSync(join(dir, ACCOUNT_FILE), "not json");
			expect(() => loadWindowsAccounts(dir, () => ({ code: 0, stdout: "[]" }))).toThrow(/not readable/);
			writeFileSync(join(dir, ACCOUNT_FILE), JSON.stringify({ accounts: [{ name: "y-01", password: "0100aa" }, { name: "y-02", password: "0100bb" }], createdAt: "2026-12-03T00:00:00Z" }));
			expect(() => loadWindowsAccounts(dir, () => ({ code: 1, stdout: "" }))).toThrow(/could not be read back/);
			// One of two read back is not enough.
			expect(() => loadWindowsAccounts(dir, () => ({ code: 0, stdout: '[{"name":"y-01","password":"a"}]' }))).toThrow(/could not be read back/);
			let script = "";
			const got = loadWindowsAccounts(dir, (_argv, stdin) => ((script = stdin), { code: 0, stdout: '[{"name":"y-01","password":"a"},{"name":"y-02","password":"b"}]' }));
			expect(got).toEqual([{ name: "y-01", password: "a" }, { name: "y-02", password: "b" }]);
			expect(script).toContain("ConvertTo-SecureString '0100aa'");
			// The first version's file (one account) still reads.
			writeFileSync(join(dir, ACCOUNT_FILE), JSON.stringify({ name: "yard-ws-1", password: "0100cc", createdAt: "x" }));
			expect(loadSavedAccounts(dir)?.accounts).toEqual([{ name: "yard-ws-1", password: "0100cc" }]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("git works in the owner's checkouts as the account, after any safe.directory already set", () => {
		expect(safeDirectoryEnv({})).toEqual({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" });
		expect(safeDirectoryEnv({ GIT_CONFIG_COUNT: "2" })).toEqual({ GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_2: "safe.directory", GIT_CONFIG_VALUE_2: "*" });
	});
});

describe("yard __runas", () => {
	test("a command line Windows splits back into the same argv", () => {
		expect(windowsCommandLine(["C:\\Program Files\\node.exe", "a b", 'say "hi"', "C:\\dir\\", ""])).toBe('"C:\\Program Files\\node.exe" "a b" "say \\"hi\\"" C:\\dir\\ ""');
		expect(windowsCommandLine(["x", "with space\\"])).toBe('x "with space\\\\"');
		expect(windowsCommandLine(["cmd.exe", '/d /s /c "a b"'], true)).toBe('cmd.exe /d /s /c "a b"');
	});

	test("what the launcher gets, and an environment block without the secret, sorted, double-terminated", () => {
		const env = runAsEnv({ name: "yard-ws-1", password: "pw" }, ["C:\\a.exe", "x y"], false);
		expect(env).toEqual({ YARD_RUNAS_USER: "yard-ws-1", YARD_RUNAS_SECRET: "pw", YARD_RUNAS_APP: "C:\\a.exe", YARD_RUNAS_CMDLINE: 'C:\\a.exe "x y"' });
		const block = environmentBlock({ b: "2", A: "1", ...env, "=C:": "C:\\" }).toString("utf16le");
		expect(block).toBe("A=1\0b=2\0\0");
	});
});

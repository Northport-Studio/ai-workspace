/**
 * Direct mode on Windows, kept out of the owner's files: every workspace process runs as a hidden local account of
 * its own (`yard-ws-…`), which Windows denies the owner's profile (Documents, browser data, SSH keys) like any other
 * user's. The runner, as the owner, grants that account the workspace folders, the tools it runs, and the folders the
 * owner approved, nothing else. It is a boundary Windows enforces: no prompt or tool call can talk its way past it.
 *
 * The account is no person's: it is hidden from the sign-in screen, has a long random password nobody sees (kept
 * encrypted with DPAPI for the owner's Windows account, in `<data dir>\windows-account.json`), and never has a session
 * of its own. Its programs are started from the owner's session (`yard __runas`, `runas.ts`), so their windows open on
 * the owner's screen, on the owner's GPU.
 *
 * Creating and removing it needs an administrator once (one UAC prompt); granting folders does not, since the owner
 * owns them.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, win32 } from "node:path";

export const ACCOUNT_FILE = "windows-account.json";

export interface SavedAccount {
	/** The local account's name (`yard-ws-1a2b3c`). */
	name: string;
	/** Its password as `ConvertFrom-SecureString` wrote it: DPAPI, readable only by the owner's Windows account. */
	password: string;
	createdAt: string;
}

export interface WindowsAccount {
	name: string;
	password: string;
}

/** A folder the owner let workspaces use, read-only unless `write`. */
export interface SharedFolder {
	path: string;
	write: boolean;
}

/** One name per data folder (a machine may run several runners), within Windows' 20-character limit. */
export function accountName(dataDir: string): string {
	return `yard-ws-${createHash("sha256").update(win32.resolve(dataDir).toLowerCase()).digest("hex").slice(0, 6)}`;
}

export const accountFile = (dataDir: string) => join(dataDir, ACCOUNT_FILE);

export function loadSavedAccount(dataDir: string): SavedAccount | null {
	const file = accountFile(dataDir);
	if (!existsSync(file)) return null;
	try {
		const saved = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as SavedAccount;
		return saved.name && saved.password ? saved : null;
	} catch {
		return null;
	}
}

/** A PowerShell string literal: single quotes, a quote doubled. */
export const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** How PowerShell runs a script without quoting trouble: `-EncodedCommand` takes UTF-16LE base64. */
export const encodePowerShell = (script: string) => Buffer.from(script, "utf16le").toString("base64");

const HIDE_KEY = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon\\SpecialAccounts\\UserList";

/**
 * The administrator step that makes the account: a random password, a member of Users only (so it may run programs,
 * nothing more), off the sign-in screen, and its password saved with DPAPI for the owner (the elevated script runs as
 * the owner, so the owner can read it back later without elevation). Run again, it gives the account a new password.
 */
export function setupScript(name: string, file: string): string {
	return [
		"$ErrorActionPreference = 'Stop'",
		"Add-Type -AssemblyName System.Web",
		"$plain = [System.Web.Security.Membership]::GeneratePassword(48, 8)",
		"$secure = ConvertTo-SecureString $plain -AsPlainText -Force",
		`$name = ${psQuote(name)}`,
		"if (Get-LocalUser -Name $name -ErrorAction SilentlyContinue) {",
		"  Set-LocalUser -Name $name -Password $secure -PasswordNeverExpires $true -AccountNeverExpires",
		"} else {",
		"  New-LocalUser -Name $name -Password $secure -PasswordNeverExpires -AccountNeverExpires -UserMayNotChangePassword -Description 'Yard: runs workspaces without access to your files' | Out-Null",
		"}",
		// Users: may run programs. Never Administrators.
		"$users = (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-545')).Translate([System.Security.Principal.NTAccount]).Value.Split('\\')[-1]",
		"Add-LocalGroupMember -Group $users -Member $name -ErrorAction SilentlyContinue",
		`New-Item -Path ${psQuote(HIDE_KEY)} -Force | Out-Null`,
		`New-ItemProperty -Path ${psQuote(HIDE_KEY)} -Name $name -Value 0 -PropertyType DWord -Force | Out-Null`,
		"$saved = @{ name = $name; password = (ConvertFrom-SecureString $secure); createdAt = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json",
		`[System.IO.File]::WriteAllText(${psQuote(file)}, $saved)`,
	].join("\n");
}

/** The administrator step that removes it again (back to running as the owner): the account, its hiding entry, its file. */
export function removeScript(name: string, file: string): string {
	return [
		"$ErrorActionPreference = 'Continue'",
		`$name = ${psQuote(name)}`,
		"Remove-LocalUser -Name $name -ErrorAction SilentlyContinue",
		`Remove-ItemProperty -Path ${psQuote(HIDE_KEY)} -Name $name -ErrorAction SilentlyContinue`,
		`Remove-Item -LiteralPath ${psQuote(file)} -Force -ErrorAction SilentlyContinue`,
		// The profile Windows made at the account's first program.
		"Get-CimInstance Win32_UserProfile | Where-Object { $_.LocalPath -like ('*\\' + $name) } | Remove-CimInstance -ErrorAction SilentlyContinue",
	].join("\n");
}

/**
 * Runs a script as administrator: Windows shows its UAC prompt, and this waits for the script. The exit code is the
 * script's, or 1223 when the person said no to the prompt.
 */
export function elevatedArgv(script: string): string[] {
	const inner = `Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encodePowerShell(script)}' | ForEach-Object { exit $_.ExitCode }`;
	return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", inner];
}

/** Reads the password back (DPAPI, as the owner): the runner does it once at start and keeps it in memory only. */
export function revealArgv(saved: SavedAccount): string[] {
	const script = [
		`$s = ConvertTo-SecureString ${psQuote(saved.password)}`,
		"$p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)",
		"[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))",
	].join("; ");
	return ["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(script)];
}

/**
 * `icacls` to grant the account a folder (`M`: change, `RX`: read and run), inherited by everything in it, including
 * what is made there later. A file gets the right on itself only.
 */
export function grantArgv(path: string, name: string, rights: "M" | "RX", folder = true): string[] {
	return ["icacls", path, "/grant", `${name}:${folder ? "(OI)(CI)" : ""}${rights}`, "/Q"];
}

/** `icacls` to take back what `grantArgv` gave. */
export function revokeArgv(path: string, name: string): string[] {
	return ["icacls", path, "/remove:g", name, "/Q"];
}

/** Folders Windows already lets every user read and run (Program Files, Windows): nothing to grant there. */
export function readableByAll(path: string, env: Record<string, string | undefined>): boolean {
	const p = win32.resolve(path).toLowerCase();
	const roots = [env.SystemRoot ?? "C:\\Windows", env.ProgramFiles ?? "C:\\Program Files", env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", env.ProgramData ?? "C:\\ProgramData"];
	return roots.some((r) => {
		const root = win32.resolve(r).toLowerCase();
		return p === root || p.startsWith(`${root}\\`);
	});
}

/**
 * The folder to open for a program the account runs: the program's own folder, or for a script run by node (an npm
 * shim's `node <...>\node_modules\@scope\pkg\bin\cli.js`), the package's folder, so its other files load too.
 */
export function programRoot(path: string): string {
	const parts = win32.resolve(path).split("\\");
	const at = parts.lastIndexOf("node_modules");
	if (at >= 0 && at + 1 < parts.length - 1) {
		const pkg = parts[at + 1]!.startsWith("@") ? at + 3 : at + 2;
		return parts.slice(0, Math.min(pkg, parts.length - 1)).join("\\");
	}
	return win32.dirname(win32.resolve(path));
}

/**
 * One command line from argv, the way Windows programs split it back (CommandLineToArgvW): what `CreateProcessWithLogonW`
 * takes. `verbatim`: already quoted by the caller (a `cmd /d /s /c "…"` line), joined as is.
 */
export function windowsCommandLine(argv: string[], verbatim = false): string {
	if (verbatim) return argv.join(" ");
	return argv
		.map((arg) => {
			if (arg !== "" && !/[\s"]/.test(arg)) return arg;
			let out = '"';
			let slashes = 0;
			for (const ch of arg) {
				if (ch === "\\") {
					slashes++;
					continue;
				}
				if (ch === '"') {
					out += `${"\\".repeat(slashes * 2 + 1)}"`;
				} else {
					out += "\\".repeat(slashes) + ch;
				}
				slashes = 0;
			}
			return `${out}${"\\".repeat(slashes * 2)}"`;
		})
		.join(" ");
}

export const SHARED_FILE = "windows-shared-folders.json";

/** The folders outside the workspace the owner approved (`yard runner isolate allow`), granted to the account. */
export function loadSharedFolders(dataDir: string): SharedFolder[] {
	const file = join(dataDir, SHARED_FILE);
	if (!existsSync(file)) return [];
	try {
		const list = JSON.parse(readFileSync(file, "utf8")) as SharedFolder[];
		return Array.isArray(list) ? list.filter((f) => typeof f?.path === "string").map((f) => ({ path: f.path, write: !!f.write })) : [];
	} catch {
		return [];
	}
}

/** The list with `folder` added (or its access changed), or removed when `remove`. Paths compare without case. */
export function updateSharedFolders(list: SharedFolder[], folder: SharedFolder, remove = false): SharedFolder[] {
	const key = (p: string) => win32.resolve(p).toLowerCase();
	const rest = list.filter((f) => key(f.path) !== key(folder.path));
	return remove ? rest : [...rest, { path: win32.resolve(folder.path), write: folder.write }];
}

/**
 * The account to run workspaces as, read at the runner's start: null when none is set up. Set up but unreadable (the
 * file broken, DPAPI refusing) throws: running everything as the owner instead would quietly drop the boundary.
 */
export function loadWindowsAccount(dataDir: string, run: (argv: string[]) => { code: number; stdout: string } = spawnText): WindowsAccount | null {
	const saved = loadSavedAccount(dataDir);
	if (!saved) {
		if (existsSync(accountFile(dataDir))) throw new Error(`${accountFile(dataDir)} is not readable: set up the workspace account again (Yard for desktop → How workspaces run here), or remove it to run workspaces as you`);
		return null;
	}
	const out = run(revealArgv(saved));
	if (out.code !== 0 || !out.stdout) throw new Error(`the password of the workspace account ${saved.name} could not be read back: set it up again in Yard for desktop (How workspaces run here)`);
	return { name: saved.name, password: out.stdout };
}

function spawnText(argv: string[]): { code: number; stdout: string } {
	const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
	return { code: r.exitCode ?? 1, stdout: r.stdout.toString() };
}

/** Git refuses a repository another user owns ("dubious ownership"): the account works in the owner's checkouts. */
export function safeDirectoryEnv(env: Record<string, string | undefined>): Record<string, string> {
	const n = Number.parseInt(env.GIT_CONFIG_COUNT ?? "0", 10) || 0;
	return { GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: "safe.directory", [`GIT_CONFIG_VALUE_${n}`]: "*" };
}

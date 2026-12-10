/**
 * Direct mode on Windows, kept out of the owner's files: every workspace runs as a hidden local account of its own
 * (`yard-1a2b3c-01`, `-02`, …), which Windows denies the owner's profile (Documents, browser data, SSH keys) and every
 * other workspace's folder, like any other user's. The runner, as the owner, grants each account its workspace's
 * folders, the tools it runs, and the folders the owner approved for that workspace, nothing else. It is a boundary
 * Windows enforces: no prompt or tool call can talk its way past it.
 *
 * The accounts are no person's: hidden from the sign-in screen, each with a long random password nobody sees (kept
 * encrypted with DPAPI for the owner's Windows account, in `<data dir>\windows-account.json`), and never with a session
 * of their own. Their programs are started from the owner's session (`yard __runas`, `runas.ts`), so windows open on
 * the owner's screen, on the owner's GPU.
 *
 * Making accounts needs an administrator (one UAC prompt makes a pool of them, 8 by default); handing them to workspaces
 * and granting folders does not, since the owner owns those folders. An account is handed to a workspace the first time
 * that workspace runs something (`windows-workspace-accounts.json`), and is free again once the workspace is gone.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { writeFileAtomic } from "../persist.ts";

export const ACCOUNT_FILE = "windows-account.json";
export const ASSIGN_FILE = "windows-workspace-accounts.json";
export const SHARED_FILE = "windows-shared-folders.json";
/** Accounts one setup makes; "Add accounts" makes as many more. */
export const POOL_SIZE = 8;

export interface WindowsAccount {
	name: string;
	password: string;
}

/** What setup saved: the accounts, each password as `ConvertFrom-SecureString` wrote it (DPAPI, the owner's only). */
export interface SavedAccounts {
	accounts: WindowsAccount[];
	createdAt: string;
}

/** A folder outside its workspace the owner let one workspace use, read-only unless `write`. */
export interface SharedFolder {
	path: string;
	write: boolean;
	/** The workspace it is for. Lists from before folders were per workspace have none: every workspace. */
	workspace?: string;
}

/** The pool's name stem, one per data folder (a machine may run several runners). */
export function accountStem(dataDir: string): string {
	return `yard-${createHash("sha256").update(win32.resolve(dataDir).toLowerCase()).digest("hex").slice(0, 6)}`;
}

/** `count` account names after the `have` there are (`yard-1a2b3c-01` …), within Windows' 20-character limit. */
export function accountNames(dataDir: string, count: number, have = 0): string[] {
	return Array.from({ length: count }, (_, i) => `${accountStem(dataDir)}-${String(have + i + 1).padStart(2, "0")}`);
}

export const accountFile = (dataDir: string) => join(dataDir, ACCOUNT_FILE);

/** What setup saved; a file from the first version (one account, `{name, password}`) reads as a pool of one. */
export function loadSavedAccounts(dataDir: string): SavedAccounts | null {
	const file = accountFile(dataDir);
	if (!existsSync(file)) return null;
	try {
		const raw = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as Partial<SavedAccounts> & Partial<WindowsAccount> & { createdAt?: string };
		const accounts = Array.isArray(raw.accounts) ? raw.accounts : raw.name && raw.password ? [{ name: raw.name, password: raw.password }] : [];
		const valid = accounts.filter((a) => typeof a?.name === "string" && typeof a?.password === "string" && a.name && a.password);
		return valid.length ? { accounts: valid, createdAt: raw.createdAt ?? "" } : null;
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
 * The administrator step that makes the accounts: each with a random password, a member of Users only (so it may run
 * programs, nothing more), off the sign-in screen. All their passwords are saved with DPAPI for the owner (the elevated
 * script runs as the owner, who reads them back later without elevation). Accounts that exist get new passwords, so the
 * file always holds every account's current one.
 */
export function setupScript(names: string[], file: string): string {
	return [
		"$ErrorActionPreference = 'Stop'",
		"Add-Type -AssemblyName System.Web",
		"$users = (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-545')).Translate([System.Security.Principal.NTAccount]).Value.Split('\\')[-1]",
		`New-Item -Path ${psQuote(HIDE_KEY)} -Force | Out-Null`,
		"$saved = @()",
		`foreach ($name in @(${names.map(psQuote).join(", ")})) {`,
		"  $secure = ConvertTo-SecureString ([System.Web.Security.Membership]::GeneratePassword(48, 8)) -AsPlainText -Force",
		"  if (Get-LocalUser -Name $name -ErrorAction SilentlyContinue) {",
		"    Set-LocalUser -Name $name -Password $secure -PasswordNeverExpires $true -AccountNeverExpires",
		"  } else {",
		"    New-LocalUser -Name $name -Password $secure -PasswordNeverExpires -AccountNeverExpires -UserMayNotChangePassword -Description 'Yard: runs one workspace without access to your files' | Out-Null",
		"  }",
		// Users: may run programs. Never Administrators.
		"  Add-LocalGroupMember -Group $users -Member $name -ErrorAction SilentlyContinue",
		`  New-ItemProperty -Path ${psQuote(HIDE_KEY)} -Name $name -Value 0 -PropertyType DWord -Force | Out-Null`,
		"  $saved += @{ name = $name; password = (ConvertFrom-SecureString $secure) }",
		"}",
		"$out = @{ accounts = $saved; createdAt = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Depth 4",
		`[System.IO.File]::WriteAllText(${psQuote(file)}, $out)`,
	].join("\n");
}

/** The administrator step that removes them again (back to running as the owner): accounts, hiding entries, profiles, file. */
export function removeScript(names: string[], file: string): string {
	return [
		"$ErrorActionPreference = 'Continue'",
		`foreach ($name in @(${names.map(psQuote).join(", ")})) {`,
		"  Remove-LocalUser -Name $name -ErrorAction SilentlyContinue",
		`  Remove-ItemProperty -Path ${psQuote(HIDE_KEY)} -Name $name -ErrorAction SilentlyContinue`,
		// The profile Windows made at the account's first program.
		"  Get-CimInstance Win32_UserProfile | Where-Object { $_.LocalPath -like ('*\\' + $name) } | Remove-CimInstance -ErrorAction SilentlyContinue",
		"}",
		`Remove-Item -LiteralPath ${psQuote(file)} -Force -ErrorAction SilentlyContinue`,
	].join("\n");
}

/**
 * Runs a script as administrator: Windows shows its UAC prompt, and this waits for the script. The exit code is the
 * script's, or not 0 when the person said no to the prompt.
 */
export function elevatedArgv(script: string): string[] {
	const inner = `Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encodePowerShell(script)}' | ForEach-Object { exit $_.ExitCode }`;
	return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", inner];
}

/** Reads the passwords back (DPAPI, as the owner), as JSON: the runner does it once at start and keeps them in memory only. */
export function revealCommand(saved: SavedAccounts): { argv: string[]; stdin: string } {
	// Through stdin: the DPAPI blobs of a large pool would not fit Windows' command-line limit.
	const script = [
		"$out = @()",
		...saved.accounts.map((a) => `$s = ConvertTo-SecureString ${psQuote(a.password)}; $out += @{ name = ${psQuote(a.name)}; password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }`),
		"[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress))",
	].join("\n");
	return { argv: ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "-"], stdin: `${script}\n` };
}

/**
 * The accounts to run workspaces as, read at the runner's start: null when none are set up. Set up but unreadable (the
 * file broken, DPAPI refusing) throws: running everything as the owner instead would quietly drop the boundary.
 */
export function loadWindowsAccounts(dataDir: string, run: (argv: string[], stdin: string) => { code: number; stdout: string } = spawnText): WindowsAccount[] | null {
	const saved = loadSavedAccounts(dataDir);
	if (!saved) {
		if (existsSync(accountFile(dataDir))) throw new Error(`${accountFile(dataDir)} is not readable: set up the workspace accounts again (Yard for desktop → Settings → Your files), or remove it to run workspaces as you`);
		return null;
	}
	const reveal = revealCommand(saved);
	const out = run(reveal.argv, reveal.stdin);
	let accounts: WindowsAccount[] = [];
	try {
		accounts = (JSON.parse(out.stdout || "[]") as WindowsAccount[]).filter((a) => a?.name && a?.password);
	} catch {
		accounts = [];
	}
	if (out.code !== 0 || accounts.length !== saved.accounts.length) throw new Error("the passwords of the workspace accounts could not be read back: set them up again in Yard for desktop (Settings → Your files)");
	return accounts;
}

function spawnText(argv: string[], stdin: string): { code: number; stdout: string } {
	const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "ignore", stdin: Buffer.from(stdin) });
	return { code: r.exitCode ?? 1, stdout: r.stdout.toString() };
}

/** Which account each workspace runs as (`windows-workspace-accounts.json`): workspace id → account name. */
export type Assignments = Record<string, string>;

export function loadAssignments(dataDir: string): Assignments {
	const file = join(dataDir, ASSIGN_FILE);
	if (!existsSync(file)) return {};
	try {
		const raw = JSON.parse(readFileSync(file, "utf8")) as Assignments;
		return raw && typeof raw === "object" ? raw : {};
	} catch {
		return {};
	}
}

/**
 * The account for `workspace`: the one it has, else a free one, else one whose workspace is no longer on this runner
 * (`live`). Null when every account belongs to a workspace that still exists: then setup must make more, and the
 * workspace does not run as the owner meanwhile.
 */
export function assignAccount(assignments: Assignments, names: string[], workspace: string, live: Set<string> | null): { name: string; assignments: Assignments } | null {
	const have = assignments[workspace];
	if (have && names.includes(have)) return { name: have, assignments };
	const taken = new Set(Object.entries(assignments).filter(([ws, name]) => ws !== workspace && names.includes(name) && (!live || live.has(ws))).map(([, name]) => name));
	const name = names.find((n) => !taken.has(n));
	if (!name) return null;
	const next: Assignments = {};
	for (const [ws, n] of Object.entries(assignments)) if (n !== name && ws !== workspace) next[ws] = n;
	next[workspace] = name;
	return { name, assignments: next };
}

/** The pool as the runner holds it: hands each workspace its account, and keeps the assignments on disk. */
export class WorkspaceAccounts {
	constructor(
		private readonly dataDir: string,
		readonly accounts: WindowsAccount[],
		/** The workspaces on this runner now, when known: an account of one that is gone may be handed on. */
		private readonly live: () => string[] | null = () => null,
	) {}

	forWorkspace(workspace: string): WindowsAccount {
		const live = this.live();
		const got = assignAccount(loadAssignments(this.dataDir), this.accounts.map((a) => a.name), workspace, live ? new Set(live) : null);
		if (!got) throw new Error(`all ${this.accounts.length} workspace accounts are in use by other workspaces: add more in Yard for desktop (Settings → Your files), or run: yard server isolate more`);
		writeFileAtomic(join(this.dataDir, ASSIGN_FILE), `${JSON.stringify(got.assignments, null, 2)}\n`, 0o600);
		return this.accounts.find((a) => a.name === got.name)!;
	}
}

/** The folders outside their workspaces the owner approved (`yard server isolate allow`). */
export function loadSharedFolders(dataDir: string): SharedFolder[] {
	const file = join(dataDir, SHARED_FILE);
	if (!existsSync(file)) return [];
	try {
		const list = JSON.parse(readFileSync(file, "utf8")) as SharedFolder[];
		return Array.isArray(list) ? list.filter((f) => typeof f?.path === "string").map((f) => ({ path: f.path, write: !!f.write, ...(f.workspace ? { workspace: f.workspace } : {}) })) : [];
	} catch {
		return [];
	}
}

/** The folders one workspace may use: its own, and any from before folders were per workspace. */
export const sharedFor = (list: SharedFolder[], workspace: string) => list.filter((f) => !f.workspace || f.workspace === workspace);

/** The list with `folder` added for its workspace (or its access changed), or removed when `remove`. Paths compare without case. */
export function updateSharedFolders(list: SharedFolder[], folder: SharedFolder, remove = false): SharedFolder[] {
	const key = (f: SharedFolder) => `${f.workspace ?? ""}|${win32.resolve(f.path).toLowerCase()}`;
	const rest = list.filter((f) => key(f) !== key(folder));
	return remove ? rest : [...rest, { path: win32.resolve(folder.path), write: folder.write, ...(folder.workspace ? { workspace: folder.workspace } : {}) }];
}

/**
 * `icacls` to grant an account a folder (`M`: change, `RX`: read and run), inherited by everything in it, including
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
 * The folder to open for a program an account runs: the program's own folder, or for a script run by node (an npm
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

/** Git refuses a repository another user owns ("dubious ownership"): the accounts work in the owner's checkouts. */
export function safeDirectoryEnv(env: Record<string, string | undefined>): Record<string, string> {
	const n = Number.parseInt(env.GIT_CONFIG_COUNT ?? "0", 10) || 0;
	return { GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: "safe.directory", [`GIT_CONFIG_VALUE_${n}`]: "*" };
}

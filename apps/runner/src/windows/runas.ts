/**
 * `yard __runas`: starts one command as the workspace account (`account.ts`) and stands in for it. The runner spawns
 * this with the command's environment, folder and pipes as if it were the command; this hands its own stdin, stdout
 * and stderr to the command, which `CreateProcessWithLogonW` starts as the account in the owner's session (so its
 * windows show on the owner's screen), then waits and exits with the command's code.
 *
 * The command runs in a job object that ends it, and everything it started, when this process ends: the runner stops
 * a command by ending this one's tree, and could not end another account's processes itself.
 *
 * What it gets, in its environment (removed before the command sees it):
 *   YARD_RUNAS_USER      the account's name
 *   YARD_RUNAS_SECRET    its password (the runner holds it in memory; it never touches the disk unencrypted)
 *   YARD_RUNAS_APP       the program to start (a full path)
 *   YARD_RUNAS_CMDLINE   its whole command line, quoted for Windows
 */
import { windowsCommandLine } from "./account.ts";

export const RUNAS_ENV = ["YARD_RUNAS_USER", "YARD_RUNAS_SECRET", "YARD_RUNAS_APP", "YARD_RUNAS_CMDLINE"] as const;

/** The variables `yard __runas` reads, for a command of `argv` (already resolved to a full program path). */
export function runAsEnv(account: { name: string; password: string }, argv: string[], verbatim: boolean): Record<string, string> {
	return {
		YARD_RUNAS_USER: account.name,
		YARD_RUNAS_SECRET: account.password,
		YARD_RUNAS_APP: argv[0]!,
		YARD_RUNAS_CMDLINE: windowsCommandLine(argv, verbatim),
	};
}

/** The environment block `CreateProcessWithLogonW` takes: `NAME=value\0…\0\0` in UTF-16, sorted by name as Windows expects. */
export function environmentBlock(env: Record<string, string | undefined>): Buffer {
	const lines = Object.entries(env)
		.filter((e): e is [string, string] => typeof e[1] === "string" && !(RUNAS_ENV as readonly string[]).includes(e[0]) && !e[0].startsWith("="))
		.sort(([a], [b]) => (a.toUpperCase() < b.toUpperCase() ? -1 : a.toUpperCase() > b.toUpperCase() ? 1 : 0))
		.map(([k, v]) => `${k}=${v}\0`)
		.join("");
	return Buffer.from(`${lines}\0`, "utf16le");
}

const wide = (s: string) => Buffer.from(`${s}\0`, "utf16le");

/** Runs the command of `YARD_RUNAS_*` as the account; resolves with its exit code. Windows only. */
export async function runAsFromEnv(): Promise<number> {
	const user = process.env.YARD_RUNAS_USER;
	const secret = process.env.YARD_RUNAS_SECRET;
	const app = process.env.YARD_RUNAS_APP;
	const cmdline = process.env.YARD_RUNAS_CMDLINE;
	if (process.platform !== "win32" || !user || !secret || !app || !cmdline) {
		console.error("yard __runas: Windows only, started by the runner with YARD_RUNAS_USER, _SECRET, _APP and _CMDLINE");
		return 2;
	}
	const env = { ...process.env };
	for (const k of RUNAS_ENV) delete env[k];
	delete process.env.YARD_RUNAS_SECRET;

	const { dlopen, FFIType, ptr } = await import("bun:ffi");
	// Handles are pointer-sized: passed and returned as `ptr` (a number).
	const { u32, ptr: P, bool, i32 } = { u32: FFIType.u32, ptr: FFIType.ptr, bool: FFIType.bool, i32: FFIType.i32 };
	const kernel = dlopen("kernel32.dll", {
		GetStdHandle: { args: [i32], returns: P },
		SetHandleInformation: { args: [P, u32, u32], returns: bool },
		CreateJobObjectW: { args: [P, P], returns: P },
		SetInformationJobObject: { args: [P, i32, P, u32], returns: bool },
		AssignProcessToJobObject: { args: [P, P], returns: bool },
		ResumeThread: { args: [P], returns: u32 },
		WaitForSingleObject: { args: [P, u32], returns: u32 },
		GetExitCodeProcess: { args: [P, P], returns: bool },
		TerminateProcess: { args: [P, u32], returns: bool },
		CloseHandle: { args: [P], returns: bool },
		GetLastError: { args: [], returns: u32 },
	});
	const advapi = dlopen("advapi32.dll", {
		CreateProcessWithLogonW: { args: [P, P, P, u32, P, P, u32, P, P, P, P], returns: bool },
	});
	const k = kernel.symbols;

	// The command gets exactly this process's stdin, stdout and stderr (the runner's pipes); they must be inheritable.
	const HANDLE_FLAG_INHERIT = 1;
	const std = [k.GetStdHandle(-10), k.GetStdHandle(-11), k.GetStdHandle(-12)];
	for (const h of std) if (h) k.SetHandleInformation(h, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);

	// STARTUPINFOW (x64: 104 bytes): cb, flags, and the three handles.
	const STARTF_USESTDHANDLES = 0x100;
	const si = Buffer.alloc(104);
	si.writeUInt32LE(104, 0);
	si.writeUInt32LE(STARTF_USESTDHANDLES, 60);
	si.writeBigUInt64LE(BigInt(Number(std[0] ?? 0)), 80);
	si.writeBigUInt64LE(BigInt(Number(std[1] ?? 0)), 88);
	si.writeBigUInt64LE(BigInt(Number(std[2] ?? 0)), 96);
	// PROCESS_INFORMATION (x64: 24 bytes): process, thread, ids.
	const pi = Buffer.alloc(24);

	const LOGON_WITH_PROFILE = 1;
	const CREATE_SUSPENDED = 0x4;
	const CREATE_UNICODE_ENVIRONMENT = 0x400;
	const userW = wide(user);
	const domainW = wide(".");
	const secretW = wide(secret);
	const appW = wide(app);
	// The command line must be writable memory: CreateProcess may change it in place.
	const cmdW = wide(cmdline);
	const envBlock = environmentBlock(env);
	const cwdW = wide(process.cwd());
	const ok = advapi.symbols.CreateProcessWithLogonW(ptr(userW), ptr(domainW), ptr(secretW), LOGON_WITH_PROFILE, ptr(appW), ptr(cmdW), CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT, ptr(envBlock), ptr(cwdW), ptr(si), ptr(pi));
	secretW.fill(0);
	if (!ok) {
		const code = k.GetLastError();
		const why = code === 1326 ? "the workspace account's password was refused (set it up again in Yard for desktop)" : code === 1385 ? "the workspace account may not log on here" : code === 2 ? `${app} was not found` : code === 5 ? `access denied starting ${app} (the workspace account may not read it)` : `Windows error ${code}`;
		console.error(`yard: could not start ${app} as ${user}: ${why}`);
		return 126;
	}
	const hProcess = Number(pi.readBigUInt64LE(0)) as unknown as import("bun:ffi").Pointer;
	const hThread = Number(pi.readBigUInt64LE(8)) as unknown as import("bun:ffi").Pointer;

	// A job that ends everything in it once its last handle (this process's) closes.
	const job = k.CreateJobObjectW(null, null);
	if (job) {
		// JOBOBJECT_EXTENDED_LIMIT_INFORMATION (x64: 144 bytes); LimitFlags is at 16.
		const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
		const JobObjectExtendedLimitInformation = 9;
		const limits = Buffer.alloc(144);
		limits.writeUInt32LE(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, 16);
		k.SetInformationJobObject(job, JobObjectExtendedLimitInformation, ptr(limits), 144);
		if (!k.AssignProcessToJobObject(job, hProcess)) {
			// Not in the job, it could outlive a stop: refuse to run it rather than leave it behind.
			k.TerminateProcess(hProcess, 1);
			console.error(`yard: could not hold ${app} in a job (Windows error ${k.GetLastError()}); not started`);
			return 126;
		}
	}
	k.ResumeThread(hThread);
	k.CloseHandle(hThread);

	// Waits in slices, so this process still ends promptly when the runner ends it.
	const WAIT_TIMEOUT = 0x102;
	while (k.WaitForSingleObject(hProcess, 0) === WAIT_TIMEOUT) await Bun.sleep(50);
	const exit = Buffer.alloc(4);
	k.GetExitCodeProcess(hProcess, ptr(exit));
	k.CloseHandle(hProcess);
	return exit.readUInt32LE(0);
}

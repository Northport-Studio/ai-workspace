import { readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { tokenHash, writeFileAtomic } from "./persist.ts";

/**
 * One runner per data directory. Two processes with the same token take turns
 * on the link (each one's connection replaces the other's) and neither stays
 * reachable: typically the background service and a `yard runner start` typed
 * in a terminal. The second one is refused before it connects.
 */
export const lockPath = (dataDir: string) => join(dataDir, "runner.pid");

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		// EPERM: it exists, it just belongs to someone else.
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * When `pid` started, in clock ticks since boot (Linux), so a pid used again by a later process is not taken for the
 * runner that wrote the lock: every restart of a runner container starts it as pid 1 again. null where /proc has no answer.
 */
function startTime(pid: number): string | null {
	try {
		const stat = readFileSync(`${proc.root}/${pid}/stat`, "utf8");
		// Fields after the command name, which is in parentheses and may hold spaces; starttime is field 22.
		return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
	} catch {
		return null;
	}
}

/** Where start times are read; tests point it elsewhere to act as a system without /proc. */
export const proc = { root: "/proc" };

/** A lock from another host or container counts as held while it was refreshed this recently (see `heartbeatInstanceLock`). */
export const LOCK_FRESH_MS = 30_000;

/**
 * Which runner a token belongs to, as far as the lock says: the start of its sha256, enough to tell two runners apart and
 * nothing to sign in with. Two runners of different organizations on one server must not share a data directory.
 */
export const tokenFingerprint = (token: string) => tokenHash(token).slice(0, 16);

/** What this process writes into the lock: its pid, where known when it started, which host or container it runs in, and which runner it is. */
const lockLine = (token?: string | null) => `${process.pid} ${startTime(process.pid) ?? "-"} ${hostname()} ${token ? tokenFingerprint(token) : "-"}\n`;

/** Whether the lock names this very process (an older format without a host is taken as this host). */
function ownsLock(file: string): boolean {
	const [pidText, , host] = readLock(file).split(/\s+/);
	return Number.parseInt(pidText ?? "", 10) === process.pid && (!host || host === hostname());
}

interface Holder {
	pid: number;
	/** Written by another host or container sharing the data directory: its pid says nothing here, so it can never be taken for this process. */
	foreign: boolean;
	/** `tokenFingerprint` of the runner that holds it; null for a lock written before 0.9.2. */
	runner: string | null;
}

/** The lock was refreshed in the last `LOCK_FRESH_MS`. */
function fresh(file: string): boolean {
	try {
		return Date.now() - statSync(file).mtimeMs < LOCK_FRESH_MS;
	} catch {
		return false;
	}
}

/** The runner a lock names while it is alive, or null when the lock is empty, garbled, or left by a runner that is gone. */
function lockHolder(file: string): Holder | null {
	const [pidText, started, host, fingerprint] = readLock(file).split(/\s+/);
	const pid = Number.parseInt(pidText ?? "", 10);
	if (!Number.isInteger(pid) || pid <= 0) return null;
	const runner = fingerprint && fingerprint !== "-" ? fingerprint : null;
	if (host && host !== hostname()) {
		// Every container is pid 1 in a namespace of its own, so only the heartbeat tells whether that runner still lives.
		return fresh(file) ? { pid, foreign: true, runner } : null;
	}
	if (!alive(pid)) return null;
	const now = startTime(pid);
	// Same pid, different process (a restarted container's pid 1): the runner that wrote this is gone.
	if (started && started !== "-" && now !== null && now !== started) return null;
	// No /proc (Windows, macOS): a live pid proves nothing, since pids come back soon after a runner was killed (an
	// update, a reboot, `taskkill /F`), and a runner waiting on such a lock would wait forever. A live runner beats
	// every 10 seconds (`heartbeatInstanceLock`), so a lock that has not been refreshed is left behind.
	if (now === null && !fresh(file)) return null;
	return { pid, foreign: false, runner };
}

/** The pid of the runner already using this data directory, or null after taking the lock for this process. */
export function acquireInstanceLock(dataDir: string, token?: string | null): number | null {
	const file = lockPath(dataDir);
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			writeFileSync(file, lockLine(token), { flag: "wx", mode: 0o600 });
			return null;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === "ENOENT") {
				// No data directory yet: create it with the lock in it.
				writeFileAtomic(file, lockLine(token));
				return null;
			}
			if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
		}
		const holder = lockHolder(file);
		if (holder && (holder.foreign || holder.pid !== process.pid)) return holder.pid;
		// Left behind by a runner that crashed or was killed: take it over.
		rmSync(file, { force: true });
	}
	writeFileAtomic(file, lockLine(token));
	return null;
}

/** The pid of the runner using this data directory, if one is running. */
export function runningInstance(dataDir: string): number | null {
	return lockHolder(lockPath(dataDir))?.pid ?? null;
}

/** Whether the runner holding this data directory is a different runner (another token), not this one's earlier run or container. Unknown (an older lock): false. */
export function heldByOtherRunner(dataDir: string, token: string | null): boolean {
	const holder = lockHolder(lockPath(dataDir));
	return !!holder?.runner && !!token && holder.runner !== tokenFingerprint(token);
}

/** The pid of a runner other than this process using this data directory. A lock naming this very pid is stale (a restarted container's pid 1). */
export function otherInstance(dataDir: string): number | null {
	const holder = lockHolder(lockPath(dataDir));
	return holder && (holder.foreign || holder.pid !== process.pid) ? holder.pid : null;
}

/** Gives the lock up, if this process still holds it. */
export function releaseInstanceLock(dataDir: string): void {
	const file = lockPath(dataDir);
	if (ownsLock(file)) rmSync(file, { force: true });
}

/**
 * Refreshes the lock's modification time, which is what runners in other containers read as "still alive". Only the holder
 * does it. After a token rotation the lock is written again, so it keeps naming this runner.
 */
export function heartbeatInstanceLock(dataDir: string, token?: string | null): void {
	const file = lockPath(dataDir);
	try {
		if (!ownsLock(file)) return;
		if (token && readLock(file).split(/\s+/)[3] !== tokenFingerprint(token)) writeFileAtomic(file, lockLine(token));
		else utimesSync(file, new Date(), new Date());
	} catch {
		// The next beat tries again.
	}
}

function readLock(file: string): string {
	try {
		return readFileSync(file, "utf8").trim();
	} catch {
		return "";
	}
}

/**
 * What the running runner says about itself, for `yard runner service status` and `yard runner start` in another
 * terminal: how it was started and whether its link to the API is up. Written by the process that holds the lock;
 * holds no secret.
 */
export interface RuntimeStatus {
	pid: number;
	startedAt: string;
	version: string;
	/** `launchd` / `systemd` when the background service started it; null in a terminal. */
	service: "launchd" | "systemd" | "schtasks" | null;
	apiUrl: string | null;
	connected: boolean;
	runnerId: string | null;
	/** When `connected` last changed. */
	changedAt: string;
	/** An update asked for "when idle" waits for the runner's work to end (0.30.0+). */
	updatePending?: boolean;
	/** The orgs added with `yard runner add-org` that have a session open, and their links. */
	orgs?: { id: string; connected: boolean; runnerId: string | null; changedAt: string }[];
}

export const runtimeStatusPath = (dataDir: string) => join(dataDir, "runner.status.json");

export function writeRuntimeStatus(dataDir: string, status: RuntimeStatus): void {
	try {
		writeFileAtomic(runtimeStatusPath(dataDir), `${JSON.stringify(status)}\n`, 0o644);
	} catch {
		// Only informational.
	}
}

/** The running runner's own status; null when none runs, or it is an older runner that writes none. */
export function readRuntimeStatus(dataDir: string): RuntimeStatus | null {
	try {
		const status = JSON.parse(readFileSync(runtimeStatusPath(dataDir), "utf8")) as RuntimeStatus;
		return typeof status.pid === "number" && status.pid === runningInstance(dataDir) ? status : null;
	} catch {
		return null;
	}
}

export function clearRuntimeStatus(dataDir: string): void {
	try {
		const status = JSON.parse(readFileSync(runtimeStatusPath(dataDir), "utf8")) as RuntimeStatus;
		if (status.pid === process.pid) rmSync(runtimeStatusPath(dataDir), { force: true });
	} catch {
		// Nothing there.
	}
}

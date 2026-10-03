import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./persist.ts";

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

/** The pid of the runner already using this data directory, or null after taking the lock for this process. */
export function acquireInstanceLock(dataDir: string): number | null {
	const file = lockPath(dataDir);
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			writeFileSync(file, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
			return null;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === "ENOENT") {
				// No data directory yet: create it with the lock in it.
				writeFileAtomic(file, `${process.pid}\n`);
				return null;
			}
			if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
		}
		const holder = Number.parseInt(readLock(file), 10);
		if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && alive(holder)) return holder;
		// Left behind by a runner that crashed or was killed: take it over.
		rmSync(file, { force: true });
	}
	writeFileAtomic(file, `${process.pid}\n`);
	return null;
}

/** The pid of the runner using this data directory, if one is running. */
export function runningInstance(dataDir: string): number | null {
	const holder = Number.parseInt(readLock(lockPath(dataDir)), 10);
	return Number.isInteger(holder) && holder > 0 && alive(holder) ? holder : null;
}

/** Gives the lock up, if this process still holds it. */
export function releaseInstanceLock(dataDir: string): void {
	const file = lockPath(dataDir);
	if (Number.parseInt(readLock(file), 10) === process.pid) rmSync(file, { force: true });
}

function readLock(file: string): string {
	try {
		return readFileSync(file, "utf8").trim();
	} catch {
		return "";
	}
}

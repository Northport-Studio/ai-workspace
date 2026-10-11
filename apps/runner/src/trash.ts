import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { pingHeartbeat } from "./heartbeat.ts";
import { log } from "./log.ts";

/**
 * Deletes entries of a holding directory (trash, archive) that have been
 * there longer than `olderThanMs`. Only direct children are considered, and
 * only by when they were moved there. Returns the names removed.
 */
export function sweepDirectory(dir: string, olderThanMs: number, now = Date.now()): string[] {
	if (olderThanMs <= 0 || !existsSync(dir)) return [];
	const removed: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		try {
			// Entries are named `<what>-<moved at, ms>`; fall back to the change time for anything else.
			const stamp = Number(name.match(/-(\d{13})$/)?.[1]) || statSync(path).ctimeMs;
			if (now - stamp < olderThanMs) continue;
			rmSync(path, { recursive: true, force: true });
			removed.push(name);
			// Said for every entry, so a copy that is gone for good can be traced in the logs.
			log.warn("archive_swept", { dir, entry: name, ageDays: Math.round(((now - stamp) / 86_400_000) * 10) / 10 });
		} catch (err) {
			log.warn("sweep_failed", { path, error: String(err) });
		}
	}
	if (removed.length) log.info("swept", { dir, removed: removed.length });
	return removed;
}

/**
 * One housekeeping run: empties `trash/` and old archives, then tells the heartbeat URL (when one is set) how it
 * went. A run that throws is logged and reported as failed, never thrown on: the timer that calls this keeps
 * going. Resolves once the ping is answered; callers do not wait for it.
 */
export function runHousekeeping(
	dirs: { trash: string; archive: string },
	config: { trashHours: number; archiveDays: number; housekeepingPingUrl: string | null },
	options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<void> {
	try {
		sweepDirectory(dirs.trash, config.trashHours * 3600_000);
		sweepDirectory(dirs.archive, config.archiveDays * 24 * 3600_000);
	} catch (err) {
		log.error("housekeeping_failed", { error: String(err) });
		return pingHeartbeat(config.housekeepingPingUrl, "fail", options);
	}
	return pingHeartbeat(config.housekeepingPingUrl, "success", options);
}

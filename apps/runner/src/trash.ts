import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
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

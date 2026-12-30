/**
 * Storage modes (plan O, O21): which of a project's files a machine holds, and which it may let go.
 *
 * - `full`: every file in the bucket's manifest.
 * - `newest`: the newest files (by mtime) that fit the space it may use; older ones are fetched when opened.
 * - `on_demand`: nothing until the project is opened; evicted once unopened for the org's keep days.
 * - `runner_only`: holds no copy; it only runs work (its homes are the runner's own, untouched here).
 *
 * Two things are never evicted: `.yard/` (the project's own state: docs, sheets, its config) and the keep list
 * (paths, or whole directories, a person chose to keep on this machine). Eviction removes files through
 * `fs/safe.ts`, so a path from the manifest cannot reach outside the home.
 */
import { safeRemove } from "../fs/safe.ts";
import { log } from "../log.ts";

export type StorageMode = "full" | "newest" | "on_demand" | "runner_only";

export interface PolicyFile {
	path: string;
	size: number;
	mtimeMs: number;
}

export interface StoragePolicy {
	mode: StorageMode;
	/** Paths kept whatever the mode does: a file, or a directory and everything under it. */
	keep: readonly string[];
	/** `newest`: the bytes of the project it may hold. Ignored by the other modes. */
	budgetBytes?: number;
	/** `on_demand`: when the project was last opened here (ms), and how many days an unopened copy stays. */
	openedAt?: number | null;
	keepDays?: number;
	now?: number;
}

const DAY = 86_400_000;

const under = (path: string, dir: string): boolean => path === dir || path.startsWith(`${dir.replace(/\/+$/, "")}/`);

/** Never evicted: `.yard/` and anything on the keep list. */
export const isProtected = (path: string, keep: readonly string[]): boolean => under(path, ".yard") || keep.some((k) => under(path, k));

/** The on-demand copy is stale: opened longer ago than the keep days (or never). */
export function onDemandExpired(policy: StoragePolicy): boolean {
	const now = policy.now ?? Date.now();
	const days = policy.keepDays ?? 14;
	return policy.openedAt == null || now - policy.openedAt > days * DAY;
}

/**
 * Which of `files` (a manifest's) this machine should hold. `opened`: the project was just opened here, so an
 * on-demand machine wants all of it.
 */
export function wantedFiles(files: readonly PolicyFile[], policy: StoragePolicy, opened = false): PolicyFile[] {
	switch (policy.mode) {
		case "full":
			return [...files];
		case "runner_only":
			return files.filter((f) => isProtected(f.path, policy.keep));
		case "on_demand":
			return opened ? [...files] : files.filter((f) => isProtected(f.path, policy.keep));
		case "newest": {
			const budget = policy.budgetBytes ?? Number.POSITIVE_INFINITY;
			const kept = files.filter((f) => isProtected(f.path, policy.keep));
			let used = kept.reduce((n, f) => n + f.size, 0);
			const rest = files.filter((f) => !isProtected(f.path, policy.keep)).sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
			const out = [...kept];
			for (const f of rest) {
				if (used + f.size > budget) continue;
				used += f.size;
				out.push(f);
			}
			return out;
		}
	}
}

/** Which files on disk (`present`) to let go under `policy`. Protected paths are never in it. */
export function planEviction(present: readonly PolicyFile[], policy: StoragePolicy): PolicyFile[] {
	switch (policy.mode) {
		case "full":
			return [];
		case "runner_only":
			return present.filter((f) => !isProtected(f.path, policy.keep));
		case "on_demand":
			return onDemandExpired(policy) ? present.filter((f) => !isProtected(f.path, policy.keep)) : [];
		case "newest": {
			const want = new Set(wantedFiles(present, policy).map((f) => f.path));
			return present.filter((f) => !want.has(f.path) && !isProtected(f.path, policy.keep));
		}
	}
}

/** Removes `evict` from `home` (each through `safeRemove`). Returns what it removed and the bytes freed. */
export function applyEviction(home: string, evict: readonly PolicyFile[], keep: readonly string[]): { evicted: number; freedBytes: number } {
	let evicted = 0;
	let freedBytes = 0;
	for (const f of evict) {
		// Checked again here, so a caller that built its own list still cannot evict `.yard/` or a kept path.
		if (isProtected(f.path, keep)) continue;
		try {
			safeRemove(home, f.path);
			evicted++;
			freedBytes += f.size;
		} catch (err) {
			log.warn("evict_failed", { path: f.path, error: (err as Error).message });
		}
	}
	return { evicted, freedBytes };
}

/**
 * Manifest v2 of a project on this machine (DM31): every synced file with its size, mtime, sha256 and version vector,
 * kept in the runner's state directory (`<state>/peer/<workspace>.json`), never in the home. A scan walks the synced
 * directories (`SyncEngine.trackedDirs`), hashes only files whose size or mtime moved, and bumps this machine's
 * counter for each file whose content changed; a file that went is kept as a tombstone, so the delete travels.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bumpVector, type PeerEntry } from "@yard/shared/protocol";
import { writeFileAtomic } from "../../persist.ts";
import { sha256File, walkFiles } from "../manifest.ts";

export interface PeerState {
	version: 2;
	/** By path. */
	entries: Record<string, PeerEntry>;
	scannedAt: string | null;
}

const empty = (): PeerState => ({ version: 2, entries: {}, scannedAt: null });

export const peerStateFile = (stateDir: string, workspaceId: string) => join(stateDir, "peer", `${workspaceId}.json`);

export function loadPeerState(stateDir: string, workspaceId: string): PeerState {
	const file = peerStateFile(stateDir, workspaceId);
	if (!existsSync(file)) return empty();
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as PeerState;
		return parsed.version === 2 && parsed.entries && typeof parsed.entries === "object" ? parsed : empty();
	} catch {
		return empty();
	}
}

export function savePeerState(stateDir: string, workspaceId: string, state: PeerState): void {
	writeFileAtomic(peerStateFile(stateDir, workspaceId), JSON.stringify(state));
}

/**
 * Paths that never travel between machines, whatever directory they sit in: git data (it travels as git), dependencies,
 * a machine's runtime state (conflicts included: each machine has its own), clones and worktrees, half-written files.
 */
export function peerExcluded(path: string): boolean {
	const parts = path.split("/");
	if (parts.some((p) => p === ".git" || p === "node_modules")) return true;
	if (parts[parts.length - 1]?.startsWith(".yard-tmp-")) return true;
	if (parts[0] === ".yard" && ["runtime", "repos", "worktrees", "conflicts", "home"].includes(parts[1] ?? "")) return true;
	return false;
}

/** True when `path` falls in one of the synced directories. */
export const underTracked = (path: string, dirs: readonly string[]) => dirs.some((dir) => path === dir || path.startsWith(`${dir}/`));

/** What one file is on disk now: its entry, hashed again only when size or mtime say it may have changed. Null when it is not a regular file. */
export async function scanOne(home: string, path: string, size: number, mtimeMs: number, before: PeerEntry | undefined, self: string): Promise<PeerEntry | null> {
	if (before && !before.deleted && before.size === size && before.mtimeMs === mtimeMs) return before;
	let sha256: string;
	try {
		sha256 = await sha256File(home, path);
	} catch {
		return null;
	}
	if (before && !before.deleted && before.sha256 === sha256) return { ...before, size, mtimeMs };
	return { path, size, mtimeMs, sha256, vv: bumpVector(before?.vv ?? {}, self) };
}

/** Scans the home into `state` (changed in place); answers how many entries changed. */
export async function scanPeer(home: string, dirs: readonly string[], state: PeerState, self: string): Promise<number> {
	let changed = 0;
	const seen = new Set<string>();
	for (const file of walkFiles(home, [...dirs])) {
		if (peerExcluded(file.path)) continue;
		seen.add(file.path);
		const before = state.entries[file.path];
		const next = await scanOne(home, file.path, file.size, file.mtimeMs, before, self);
		if (!next) continue;
		if (next !== before) {
			state.entries[file.path] = next;
			changed++;
		}
	}
	for (const [path, entry] of Object.entries(state.entries)) {
		if (entry.deleted || seen.has(path)) continue;
		state.entries[path] = { path, size: 0, sha256: "", mtimeMs: Date.now(), vv: bumpVector(entry.vv, self), deleted: true };
		changed++;
	}
	state.scannedAt = new Date().toISOString();
	return changed;
}

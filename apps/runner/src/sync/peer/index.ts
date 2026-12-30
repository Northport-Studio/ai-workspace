/**
 * Sync v2 between Primary machines (DM30/DM31): this machine's side of a project's peer sync. The API runs the rounds
 * (manifest from the machine whose files changed, offer to each peer, the wanted files relayed and applied); this keeps
 * the manifest v2 with its version vectors and decides, by them, what to take, what to delete and what is a conflict.
 * Conflicts (DM32) keep both: the other machine's copy goes beside the file as `name (conflict from <machine>).ext`,
 * with a conflict record (`source: "sync"`) in `.yard/runtime/conflicts/<id>/` and a `sync.conflict` event.
 *
 * Every file goes through the jail (`fs/safe.ts`); a received file is written beside its target and renamed over it.
 * The bucket sync (`SyncEngine`) is left as it is: the home machine still backs the project up to Yard Cloud.
 */
import { lstatSync } from "node:fs";
import { posix } from "node:path";
import { bumpVector, conflictCopyPath, mergeVectors, type PeerEntry, type PeerOutcome, type WorkspaceAccount } from "@yard/shared/protocol";
import type { ConflictStore } from "../../conflicts/store.ts";
import { assertChildOfRoot } from "../../fs/jail.ts";
import { ensureDir, type Owner } from "../../fs/ops.ts";
import { safeRead, safeRemove } from "../../fs/safe.ts";
import { withLock } from "../../git/ops-util.ts";
import { log } from "../../log.ts";
import { RpcError, type StreamContext } from "../../rpc.ts";

import { decide } from "./diff.ts";
import { dropStaged, placeStaged, receiveStaged, stagedDigest } from "./receive.ts";
import { loadPeerState, peerExcluded, type PeerState, savePeerState, scanOne, scanPeer, underTracked } from "./scan.ts";
import { manifestPage } from "./send.ts";



export interface PeerDeps {
	stateDir: string;
	/** The directories synced file by file (`SyncEngine.trackedDirs`). */
	trackedDirs(account: WorkspaceAccount): string[];
	owner(account: WorkspaceAccount): Owner;
	chown(abs: string, account: WorkspaceAccount): void;
	conflicts: Pick<ConflictStore, "create">;
	/** Files changed here: told to the API and the bucket sync (`Runner.changed`). */
	changed(account: WorkspaceAccount, paths: string[]): void;
	emitChanged(workspaceId: string): void;
	emitConflict(workspaceId: string, path: string, conflictPath: string, from: string): void;
	debounceMs?: number;
	/** A scan newer than this is reused by an offer (ms). */
	freshMs?: number;
}

interface Peer {
	machineId: string;
	name: string;
}

/** Conflict records keep both sides' bytes; past this they keep the file names only. */
const CONFLICT_BLOB_MAX = 16 * 1024 * 1024;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

/** A regular file's size and mtime at `path` under `home` (through the jail, never a link), or null. */
function fileAt(home: string, path: string): { size: number; mtimeMs: number } | null {
	try {
		const stat = lstatSync(assertChildOfRoot(home, path));
		return stat.isFile() ? { size: stat.size, mtimeMs: Math.floor(stat.mtimeMs) } : null;
	} catch {
		return null;
	}
}

export class PeerSync {
	private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly scanned = new Map<string, number>();
	/** This machine's id, as the API names it in every call: its own changes are counted under it. */
	private self: string | null = null;

	constructor(private readonly deps: PeerDeps) {}

	private lock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
		return withLock(`peer:${workspaceId}`, fn);
	}

	/** May a peer write `path` here: a synced directory (or `.yard/` content), never git data, runtime state or dependencies. */
	private allowed(account: WorkspaceAccount, path: string): boolean {
		if (peerExcluded(path)) return false;
		return underTracked(path, this.deps.trackedDirs(account)) || path.startsWith(".yard/");
	}

	private async scanLocked(account: WorkspaceAccount, self: string, state: PeerState, force: boolean): Promise<number> {
		this.self = self;
		const at = this.scanned.get(account.workspaceId) ?? 0;
		if (!force && Date.now() - at < (this.deps.freshMs ?? 5_000)) return 0;
		const live = Object.values(state.entries).filter((e) => !e.deleted).length;
		const next: PeerState = { ...state, entries: { ...state.entries } };
		const changed = await scanPeer(account.home, this.deps.trackedDirs(account), next, self);
		// An emptied home (wiped under us, a mount gone) must not tell every peer to delete everything.
		if (live > 0 && Object.values(next.entries).every((e) => e.deleted)) {
			log.error("peer_scan_refused_empty", { workspaceId: account.workspaceId, live });
			throw new RpcError("home_empty", "The project's folder is empty on this computer; it is not synced until its files are back.");
		}
		state.entries = next.entries;
		state.scannedAt = next.scannedAt;
		this.scanned.set(account.workspaceId, Date.now());
		return changed;
	}

	/** Scans the home now; answers how many entries changed. */
	scan(account: WorkspaceAccount, self: string): Promise<number> {
		return this.lock(account.workspaceId, async () => {
			const state = loadPeerState(this.deps.stateDir, account.workspaceId);
			const changed = await this.scanLocked(account, self, state, true);
			if (changed) savePeerState(this.deps.stateDir, account.workspaceId, state);
			return changed;
		});
	}

	/** Files changed here (`SyncEngine.schedule`): once quiet, a scan, and `sync.changed` when it found something. */
	notify(account: WorkspaceAccount): void {
		const self = this.self;
		if (!self) return;
		clearTimeout(this.timers.get(account.workspaceId));
		this.timers.set(
			account.workspaceId,
			setTimeout(() => {
				this.timers.delete(account.workspaceId);
				this.scan(account, self)
					.then((changed) => changed > 0 && this.deps.emitChanged(account.workspaceId))
					.catch((err) => log.warn("peer_scan_failed", { workspaceId: account.workspaceId, error: String(err) }));
			}, this.deps.debounceMs ?? 5_000),
		);
	}

	forget(workspaceId: string): void {
		clearTimeout(this.timers.get(workspaceId));
		this.timers.delete(workspaceId);
		this.scanned.delete(workspaceId);
	}

	manifest(account: WorkspaceAccount, self: string, cursor: string | undefined, limit: number) {
		return this.lock(account.workspaceId, async () => {
			const state = loadPeerState(this.deps.stateDir, account.workspaceId);
			// The first page is of a fresh scan; the pages after it of the same state.
			if (cursor === undefined && (await this.scanLocked(account, self, state, true))) savePeerState(this.deps.stateDir, account.workspaceId, state);
			return manifestPage(state, cursor, limit);
		});
	}

	/** A peer's entries: what this machine wants of them. Tombstones it takes delete here at once. */
	offer(account: WorkspaceAccount, self: string, from: Peer, entries: readonly PeerEntry[]) {
		return this.lock(account.workspaceId, async () => {
			const state = loadPeerState(this.deps.stateDir, account.workspaceId);
			await this.scanLocked(account, self, state, false);
			const want: string[] = [];
			const removed: string[] = [];
			let conflicts = 0;
			for (const entry of entries) {
				if (!this.allowed(account, entry.path)) continue;
				const decision = decide(state.entries[entry.path], entry, self);
				if (decision.action === "want") {
					want.push(entry.path);
					if (decision.conflict) conflicts++;
				} else if (decision.action === "delete") {
					safeRemove(account.home, entry.path);
					state.entries[entry.path] = decision.entry;
					removed.push(entry.path);
				} else if (decision.action !== "stale") {
					state.entries[entry.path] = decision.entry;
				}
			}
			savePeerState(this.deps.stateDir, account.workspaceId, state);
			if (removed.length) {
				log.info("peer_deleted", { workspaceId: account.workspaceId, from: from.machineId, files: removed.length });
				this.deps.changed(account, removed);
			}
			return { want, deleted: removed.length, conflicts };
		});
	}

	receive(account: WorkspaceAccount, receipt: string, size: number, stream: StreamContext): void {
		receiveStaged(this.deps.stateDir, account.workspaceId, receipt, size, stream);
	}

	/** Puts a received file in place, or beside ours as a conflict copy, or drops it as stale. */
	apply(account: WorkspaceAccount, self: string, from: Peer, entry: PeerEntry, receipt: string): Promise<{ outcome: PeerOutcome; conflictPath?: string }> {
		const { workspaceId, home } = account;
		return this.lock(workspaceId, async () => {
			try {
				if (!this.allowed(account, entry.path) || entry.deleted) throw new RpcError("invalid_path", "That file is not synced between computers.");
				const staged = await stagedDigest(this.deps.stateDir, workspaceId, receipt);
				if (!staged) throw new RpcError("not_found", "Nothing was received for that file.");
				if (staged.sha256 !== entry.sha256 || staged.size !== entry.size) throw new RpcError("hash_mismatch", "The file that arrived is not the one that was sent.");
				const state = loadPeerState(this.deps.stateDir, workspaceId);
				// The file may have changed since the offer: what it is now decides.
				const local = await this.current(account, state.entries[entry.path], self, entry.path);
				if (local) state.entries[entry.path] = local;
				const decision = decide(local ?? undefined, entry, self);
				if (decision.action === "stale" || decision.action === "delete") {
					savePeerState(this.deps.stateDir, workspaceId, state);
					return { outcome: "stale" as const };
				}
				if (decision.action === "same" || decision.action === "keep") {
					state.entries[entry.path] = decision.entry;
					savePeerState(this.deps.stateDir, workspaceId, state);
					return { outcome: decision.action === "same" ? ("same" as const) : ("stale" as const) };
				}
				if (!decision.conflict) {
					state.entries[entry.path] = await this.place(account, receipt, entry.path, { ...entry, vv: mergeVectors(local?.vv ?? {}, entry.vv) });
					savePeerState(this.deps.stateDir, workspaceId, state);
					this.deps.changed(account, [entry.path]);
					return { outcome: "applied" as const };
				}
				// Both changed apart: theirs goes beside ours, and ours wins at its path everywhere (its vector has seen theirs).
				const conflictPath = this.freeConflictPath(account, entry.path, from.name);
				const copy = await this.place(account, receipt, conflictPath, null);
				state.entries[conflictPath] = { ...copy, vv: bumpVector({}, self) };
				state.entries[entry.path] = { ...local!, vv: bumpVector(mergeVectors(local!.vv, entry.vv), self) };
				savePeerState(this.deps.stateDir, workspaceId, state);
				await this.record(account, entry.path, conflictPath, from);
				this.deps.changed(account, [conflictPath]);
				return { outcome: "conflict" as const, conflictPath };
			} finally {
				dropStaged(this.deps.stateDir, workspaceId, receipt);
			}
		});
	}

	status(account: WorkspaceAccount) {
		const state = loadPeerState(this.deps.stateDir, account.workspaceId);
		const live = Object.values(state.entries).filter((e) => !e.deleted);
		return { files: live.length, bytes: live.reduce((n, e) => n + e.size, 0), scannedAt: state.scannedAt };
	}

	/** One path's entry as it is on disk now (a tombstone when it went), or null when it was never here. */
	private async current(account: WorkspaceAccount, before: PeerEntry | undefined, self: string, path: string): Promise<PeerEntry | null> {
		const file = fileAt(account.home, path);
		if (file) return (await scanOne(account.home, path, file.size, file.mtimeMs, before, self)) ?? before ?? null;
		if (!before) return null;
		return before.deleted ? before : { path, size: 0, sha256: "", mtimeMs: Date.now(), vv: bumpVector(before.vv, self), deleted: true };
	}

	/** Writes the staged file to `path` (parents made as the workspace user's) and answers its entry: `entry`'s vector, or none for a new conflict copy. */
	private async place(account: WorkspaceAccount, receipt: string, path: string, entry: PeerEntry | null): Promise<PeerEntry> {
		const dir = posix.dirname(path);
		if (dir !== ".") ensureDir(account.home, dir, this.deps.owner(account));
		const size = await placeStaged(this.deps.stateDir, account.workspaceId, receipt, account.home, path);
		const abs = assertChildOfRoot(account.home, path);
		this.deps.chown(abs, account);
		const mtimeMs = Math.floor(lstatSync(abs).mtimeMs);
		const sha256 = entry?.sha256 ?? (await stagedDigest(this.deps.stateDir, account.workspaceId, receipt))?.sha256 ?? "";
		return { path, size, mtimeMs, sha256, vv: entry?.vv ?? {} };
	}

	private freeConflictPath(account: WorkspaceAccount, path: string, machine: string): string {
		for (let n = 1; ; n++) {
			const candidate = conflictCopyPath(path, n === 1 ? machine : `${machine} ${n}`);
			if (!fileAt(account.home, candidate) || n > 50) return candidate;
		}
	}

	private async record(account: WorkspaceAccount, path: string, conflictPath: string, from: Peer): Promise<void> {
		const ours = safeRead(account.home, path, CONFLICT_BLOB_MAX) ?? Buffer.alloc(0);
		const theirs = safeRead(account.home, conflictPath, CONFLICT_BLOB_MAX) ?? Buffer.alloc(0);
		const text = !IMAGE.test(path) && !ours.includes(0) && !theirs.includes(0);
		try {
			await this.deps.conflicts.create({
				account,
				container: null,
				path,
				kind: IMAGE.test(path) ? "image" : text ? "text" : "binary",
				source: "sync",
				ours: { kind: "disk", name: "This computer" },
				theirs: { kind: "disk", name: from.name || "Another computer" },
				base: null,
				oursData: ours,
				theirsData: theirs,
				key: `sync:${path}`,
			});
		} catch (err) {
			log.warn("peer_conflict_record_failed", { workspaceId: account.workspaceId, path, error: String(err) });
		}
		log.info("peer_conflict", { workspaceId: account.workspaceId, path, conflictPath, from: from.machineId });
		this.deps.emitConflict(account.workspaceId, path, conflictPath, from.name);
	}
}

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { ARCHIVED_DIR, layoutVersion, USER_HOME_DIR, workspaceDirs, YARD_UNSYNCED_V2 } from "../fs/layout.ts";
import { openUnder, type Opened } from "../fs/safe.ts";
import { log } from "../log.ts";
import { writeFileAtomic } from "../persist.ts";
import { diffManifest, type Manifest, type ManifestMove, readManifest, validMove } from "./manifest.ts";

const movesFile = (stateDir: string, workspaceId: string) => join(stateDir, "sync", `${workspaceId}.moves.json`);

function loadMoves(stateDir: string, workspaceId: string): ManifestMove[] {
	try {
		const parsed: unknown = JSON.parse(readFileSync(movesFile(stateDir, workspaceId), "utf8"));
		return Array.isArray(parsed) ? parsed.filter((m): m is ManifestMove => typeof m?.from === "string" && typeof m?.to === "string" && validMove(m)) : [];
	} catch {
		return [];
	}
}

/**
 * Records paths of a workspace that moved on disk (a migration's `moved.json`), for its next sync: the files are
 * followed to their new keys by a copy in the bucket, and the manifest says so (`version: 2`, `moves`). Works with
 * the runner stopped: it only writes the runner's state directory.
 */
export function recordSyncMoves(stateDir: string, workspaceId: string, moves: readonly ManifestMove[]): void {
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(workspaceId)) throw new Error("bad workspace id");
	const next = [...loadMoves(stateDir, workspaceId), ...moves.filter(validMove)];
	mkdirSync(join(stateDir, "sync"), { recursive: true, mode: 0o700 });
	writeFileAtomic(movesFile(stateDir, workspaceId), `${JSON.stringify(next)}\n`, 0o600);
}

export interface SignedUrl {
	path: string;
	url: string;
	/** Headers the request must carry (a server-side copy's `x-amz-copy-source`). */
	headers?: Record<string, string>;
}

/** A bucket request to sign: `copy` is a server-side copy of `from` to `path`, `delete` removes `path`. */
export type SignRequest = { op: "put" | "get" | "delete"; path: string } | { op: "copy"; path: string; from: string };

export interface SyncDeps {
	stateDir: string;
	/** Asks the API for signed PUT URLs. `configured: false` means the org has no bucket. */
	sign(workspaceId: string, items: SignRequest[]): Promise<{ urls: SignedUrl[]; configured: boolean }>;
	/** Git bundles to back up, for repositories whose head moved since the last successful sync. */
	bundle?(account: WorkspaceAccount): Promise<Bundle[]>;
	/** True while a recreated home waits to be refilled from the bucket: uploading its few files would hide the rest of the backup. */
	held?(workspaceId: string): boolean;
	/** The workspace's home is gone; called once per sync attempt that finds it so. */
	homeMissing?(workspaceId: string): void;
	onDone?(workspaceId: string, uploaded: number): void;
	/**
	 * Copies objects inside the bucket (a moved file: its bytes are there at the old key). Returns the target keys it
	 * copied; any it did not are uploaded as usual. Without it, moved files are uploaded.
	 */
	copy?(workspaceId: string, items: { from: string; to: string }[]): Promise<string[]>;
	/** Deletes objects; called with a moved file's old key only once the manifest that no longer names it is up. */
	remove?(workspaceId: string, keys: string[]): Promise<void>;
	fetch?: typeof fetch;
	debounceMs?: number;
	/** Told of every change `schedule` hears of (sync v2 scans for its peers on its own clock). */
	scheduled?(account: WorkspaceAccount): void;
}

export interface Bundle {
	/** Object name under `git/`. */
	name: string;
	/** Host path of the bundle file. */
	file: string;
	/** Called once the bundle and the manifest are safely uploaded. */
	uploaded(): void;
}

export interface SyncResult {
	uploaded: number;
	bytes: number;
	configured: boolean;
	skipped: string[];
}

const SIGN_BATCH = 200;

/**
 * Keeps a workspace's files mirrored in the org's bucket. The runner never
 * holds bucket credentials: it asks the API for signed URLs and uploads
 * directly. The manifest is uploaded last, so a reader of the bucket never
 * sees a manifest that points at files that are not there yet.
 */
export class SyncEngine {
	private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly running = new Map<string, Promise<SyncResult>>();
	private readonly accounts = new Map<string, WorkspaceAccount>();

	constructor(private readonly deps: SyncDeps) {}

	private manifestFile(workspaceId: string): string {
		return join(this.deps.stateDir, "sync", `${workspaceId}.json`);
	}

	private loadManifest(workspaceId: string): Manifest | null {
		const file = this.manifestFile(workspaceId);
		if (!existsSync(file)) return null;
		try {
			return readManifest(JSON.parse(readFileSync(file, "utf8")));
		} catch {
			return null;
		}
	}

	/**
	 * Directories that are backed up file by file: workspace dirs, plus each
	 * container's own files — the spec, its canvas, and whatever an agent or a
	 * person put beside them. Its worktrees are not: their work travels as git
	 * branches.
	 */
	trackedDirs(account: WorkspaceAccount): string[] {
		// `.yard` is backed up, except the box user's own `$HOME` inside it (caches, tool settings), and on layout v2 its
		// runtime state and the clones and worktrees (they travel as git).
		const version = layoutVersion(account.home);
		const unsynced = new Set<string>(version === 2 ? YARD_UNSYNCED_V2 : [USER_HOME_DIR.slice(".yard/".length)]);
		const dirs: string[] = workspaceDirs(version).flatMap((dir) => (dir === ".yard" && existsSync(join(account.home, ".yard")) ? readdirSync(join(account.home, ".yard")).filter((name) => !unsynced.has(name)).map((name) => `.yard/${name}`) : [dir]));
		// Live containers sit directly in the home; closed ones wait under `.archived/`.
		const parents = ["", ARCHIVED_DIR].filter((parent) => parent === "" || existsSync(join(account.home, parent)));
		for (const parent of parents) {
			for (const name of readdirSync(join(account.home, parent))) {
				const dir = join(account.home, parent, name);
				// lstat: a container slug swapped for a symlink would otherwise back up whatever it points at.
				if (!isValidContainerSlug(name) || !lstatSync(dir).isDirectory()) continue;
				// Only real containers: each has its own history repo.
				if (!existsSync(join(dir, ".git"))) continue;
				for (const sub of readdirSync(dir)) {
					if (sub === ".git" || sub === "node_modules" || (sub.startsWith(".") && sub !== ".yard")) continue;
					const path = join(dir, sub);
					const stat = lstatSync(path);
					if (stat.isSymbolicLink() || (stat.isDirectory() && existsSync(join(path, ".git")))) continue;
					dirs.push(join(parent, name, sub));
				}
			}
		}
		return dirs;
	}

	/** Marks the workspace as changed; a sync runs once things have been quiet for the debounce period. */
	schedule(account: WorkspaceAccount): void {
		this.accounts.set(account.workspaceId, account);
		this.deps.scheduled?.(account);
		const existing = this.timers.get(account.workspaceId);
		if (existing) clearTimeout(existing);
		this.timers.set(
			account.workspaceId,
			setTimeout(() => {
				this.timers.delete(account.workspaceId);
				this.sync(account).catch((err) => log.warn("sync_failed", { workspaceId: account.workspaceId, error: String(err) }));
			}, this.deps.debounceMs ?? 30_000),
		);
	}

	/** See `recordSyncMoves`; the next sync of the workspace picks them up. */
	recordMoves(workspaceId: string, moves: readonly ManifestMove[]): void {
		recordSyncMoves(this.deps.stateDir, workspaceId, moves);
	}

	/** Stops any pending sync for a workspace that left this runner or lost its home. */
	forget(workspaceId: string): void {
		const timer = this.timers.get(workspaceId);
		if (timer) clearTimeout(timer);
		this.timers.delete(workspaceId);
		this.accounts.delete(workspaceId);
	}

	/** Syncs now. Concurrent calls for the same workspace share one run. */
	sync(account: WorkspaceAccount): Promise<SyncResult> {
		const inFlight = this.running.get(account.workspaceId);
		if (inFlight) return inFlight;
		const run = this.syncOnce(account).finally(() => this.running.delete(account.workspaceId));
		this.running.set(account.workspaceId, run);
		return run;
	}

	private async put(url: string, body: Blob | string): Promise<void> {
		const res = await (this.deps.fetch ?? fetch)(url, { method: "PUT", body });
		if (!res.ok) throw new Error(`upload failed with ${res.status}`);
	}

	private async syncOnce(account: WorkspaceAccount): Promise<SyncResult> {
		const { workspaceId, home } = account;
		// Nothing to diff against: a missing home must never look like "every file was deleted".
		if (!existsSync(home)) {
			this.forget(workspaceId);
			this.deps.homeMissing?.(workspaceId);
			throw new Error("home_missing");
		}
		if (this.deps.held?.(workspaceId)) {
			log.warn("sync_held", { workspaceId, note: "home was recreated; waiting for workspace.restore before uploading" });
			return { uploaded: 0, bytes: 0, configured: true, skipped: [] };
		}
		const previous = this.loadManifest(workspaceId);
		const pendingMoves = loadMoves(this.deps.stateDir, workspaceId);
		const { manifest, changed: diffed, skipped, moved } = await diffManifest(home, this.trackedDirs(account), previous, workspaceId, pendingMoves);
		const changed = [...diffed];
		// An emptied home (recreated, or wiped under us) must not replace a backup that had files in it.
		if (previous && previous.files.length > 0 && manifest.files.length === 0) {
			log.error("sync_refused_empty", { workspaceId, previousFiles: previous.files.length });
			return { uploaded: 0, bytes: 0, configured: true, skipped };
		}

		const bundles = this.deps.bundle ? await this.deps.bundle(account).catch(() => [] as Bundle[]) : [];

		const removed = !!previous && previous.files.some((p) => !manifest.files.some((f) => f.path === p.path));
		if (previous && changed.length === 0 && bundles.length === 0 && !removed && !pendingMoves.length) {
			return { uploaded: 0, bytes: 0, configured: true, skipped };
		}

		let uploaded = 0;
		let bytes = 0;
		// A moved file is copied inside the bucket from its old key; one the copy did not do is uploaded instead.
		if (moved.length) {
			const items = moved.map((m) => ({ from: `files/${m.from}`, to: `files/${m.entry.path}` }));
			const copied = new Set(this.deps.copy ? await this.deps.copy(workspaceId, items).catch((err) => (log.warn("sync_copy_failed", { workspaceId, error: String(err) }), [] as string[])) : []);
			for (const m of moved) if (!copied.has(`files/${m.entry.path}`)) changed.push(m.entry);
		}
		const uploads = [
			...changed.map((f) => ({ key: `files/${f.path}`, rel: f.path, file: join(home, f.path), size: f.size })),
			// Bundles are written by the runner into its own state directory.
			...bundles.map((b) => ({ key: `git/${b.name}`, rel: null, file: b.file, size: statSync(b.file).size })),
		];
		for (let i = 0; i < uploads.length; i += SIGN_BATCH) {
			const batch = uploads.slice(i, i + SIGN_BATCH);
			const signed = await this.deps.sign(workspaceId, batch.map((u) => ({ op: "put" as const, path: u.key })));
			if (!signed.configured) return { uploaded: 0, bytes: 0, configured: false, skipped };
			const byPath = new Map(signed.urls.map((u) => [u.path, u.url]));
			for (const item of batch) {
				const url = byPath.get(item.key);
				if (!url) throw new Error(`no signed URL for ${item.key}`);
				if (item.rel === null) await this.put(url, Bun.file(item.file));
				else {
					// A workspace file is uploaded from one verified fd: a parent swapped for a symlink after the walk
					// must not put a host file into the backup (and from there, through a restore, into the workspace).
					let file: Opened;
					try {
						file = openUnder(home, item.rel);
					} catch {
						continue;
					}
					try {
						if (!file.stat.isFile()) continue;
						await this.put(url, Bun.file(file.fd));
					} finally {
						file.close();
					}
				}
				uploaded++;
				bytes += item.size;
			}
		}

		const body = `${JSON.stringify(manifest)}\n`;
		const signedManifest = await this.deps.sign(workspaceId, [{ op: "put", path: "manifest.json" }]);
		if (!signedManifest.configured) return { uploaded: 0, bytes: 0, configured: false, skipped };
		await this.put(signedManifest.urls[0]!.url, body);

		// Remember what the bucket now holds only after everything, manifest included, is up.
		writeFileAtomic(this.manifestFile(workspaceId), body, 0o600);
		if (pendingMoves.length) {
			// Moves recorded while this ran stay for the next sync.
			const later = loadMoves(this.deps.stateDir, workspaceId).slice(pendingMoves.length);
			if (later.length) writeFileAtomic(movesFile(this.deps.stateDir, workspaceId), `${JSON.stringify(later)}\n`, 0o600);
			else rmSync(movesFile(this.deps.stateDir, workspaceId), { force: true });
			// The old keys of moved files go only now: the manifest the bucket has no longer names them.
			const kept = new Set(manifest.files.map((f) => `files/${f.path}`));
			const stale = moved.map((m) => `files/${m.from}`).filter((key) => !kept.has(key));
			if (stale.length && this.deps.remove) await this.deps.remove(workspaceId, stale).catch((err) => log.warn("sync_remove_failed", { workspaceId, error: String(err) }));
		}
		for (const bundle of bundles) bundle.uploaded();
		this.deps.onDone?.(workspaceId, uploaded);
		return { uploaded, bytes, configured: true, skipped };
	}

	stop(): void {
		for (const [, timer] of this.timers) clearTimeout(timer);
		this.timers.clear();
	}
}

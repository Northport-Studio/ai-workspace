/**
 * Writes the `.meta/` mirrors of a project's bundles (DM23): what the API sends with `meta.write` is queued, the
 * last version of each file wins, and the queue is written every 5 s (or at once, for a call that waits). Only on a
 * layout v2 home, only into a bundle that is there, always through the path jail (`resolveBundle`, `safeWrite`).
 *
 * The database is the truth (A6, default D3): a mirror is never read back to change anything. A mirror edited on disk
 * since the runner last wrote it is overwritten, and that is logged once per bundle.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import type { MetaWriteFile, WorkspaceAccount } from "@yard/shared/protocol";
import { bundleMetaPath, layoutVersion, META_DIR_NAME, resolveBundle } from "../fs/layout.ts";
import { safeList, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { canonicalMeta, isMetaFile, MetaFormatError } from "./format.ts";

export const META_FLUSH_MS = 5000;

export interface MetaWriterDeps {
	/** The account of a workspace on this machine; null when it is not here. */
	account(workspaceId: string): Pick<WorkspaceAccount, "home" | "uid" | "gid"> | null;
	/** Gives a path (and what is under it) to the workspace user. */
	chown?(abs: string, account: Pick<WorkspaceAccount, "home" | "uid" | "gid">): void;
	flushMs?: number;
}

interface Pending {
	workspaceId: string;
	bundle: string;
	file: string;
	data: string;
}

export interface WriteResult {
	written: number;
	skipped: number;
}

const isDir = (abs: string) => {
	try {
		return lstatSync(abs).isDirectory();
	} catch {
		return false;
	}
};

export class MetaWriter {
	private readonly pending = new Map<string, Pending>();
	/** What this runner last wrote, by `<workspace>\0<bundle>/<file>`: tells an edit on disk from our own write. */
	private readonly last = new Map<string, string>();
	/** Bundles whose edited mirror was logged already. */
	private readonly warned = new Set<string>();
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly deps: MetaWriterDeps) {}

	/** Queues files; written by the next flush (within `flushMs`). */
	enqueue(workspaceId: string, files: readonly MetaWriteFile[]): void {
		for (const f of files) this.pending.set(`${workspaceId}\0${f.bundle}/${f.file}`, { workspaceId, ...f });
		if (!this.timer && this.pending.size) {
			this.timer = setTimeout(() => {
				this.timer = null;
				this.flush();
			}, this.deps.flushMs ?? META_FLUSH_MS);
			(this.timer as { unref?: () => void }).unref?.();
		}
	}

	/**
	 * Writes the files now (and whatever was queued for the same workspace). With `replace`, each bundle named keeps
	 * only the `runs/*.json` named in `files`.
	 */
	writeNow(workspaceId: string, files: readonly MetaWriteFile[], options: { replace?: boolean; createItems?: boolean } = {}): WriteResult {
		if (options.createItems) {
			const account = this.deps.account(workspaceId);
			if (account && layoutVersion(account.home) === 2) for (const f of files) {
				if (f.file !== "item.json" || !/^\.yard\/items\/[A-Za-z0-9][A-Za-z0-9._-]*\.item$/.test(f.bundle)) continue;
				resolveBundle(account.home, f.bundle);
				const data = JSON.parse(canonicalMeta(f.file, f.data));
				if (data.schema !== "yard/item@1" || !data.id) continue;
				if (!isDir(resolveBundle(account.home, f.bundle))) {
					safeWrite(account.home, `${f.bundle}/spec.md`, data.instructions ?? "", 0o664);
					this.deps.chown?.(resolveBundle(account.home, f.bundle), account);
				}
				// item.md is the bundle's main file (and Raw's first file); spec.md remains the work plan.
				safeWrite(account.home, `${f.bundle}/item.md`, data.body ?? "", 0o664);
				this.deps.chown?.(resolveBundle(account.home, f.bundle), account);
			}
		}
		this.enqueue(workspaceId, files);
		const result = this.flush(workspaceId);
		if (options.replace) this.pruneRuns(workspaceId, files);
		return result;
	}

	/** Writes what is queued (for one workspace, or all). */
	flush(workspaceId?: string): WriteResult {
		const result: WriteResult = { written: 0, skipped: 0 };
		for (const [key, p] of [...this.pending]) {
			if (workspaceId !== undefined && p.workspaceId !== workspaceId) continue;
			this.pending.delete(key);
			if (this.writeOne(key, p)) result.written++;
			else result.skipped++;
		}
		if (!this.pending.size && this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		return result;
	}

	stop(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.flush();
	}

	private writeOne(key: string, p: Pending): boolean {
		const account = this.deps.account(p.workspaceId);
		if (!account || layoutVersion(account.home) !== 2 || !isMetaFile(p.file)) return false;
		let bundleAbs: string;
		let text: string;
		try {
			bundleAbs = resolveBundle(account.home, p.bundle);
			text = canonicalMeta(p.file, p.data);
		} catch (err) {
			log.warn("meta_write_refused", { bundle: p.bundle, file: p.file, error: err instanceof MetaFormatError ? err.message : String(err) });
			return false;
		}
		// A bundle that is not there (moved, deleted, never made) gets no mirror: a mirror never makes a bundle.
		if (!isDir(bundleAbs)) return false;
		const rel = bundleMetaPath(p.bundle, p.file);
		try {
			const onDisk = safeReadText(account.home, rel);
			const mine = this.last.get(key);
			if (onDisk !== null && onDisk !== text && onDisk !== mine && mine !== undefined) {
				const bundleKey = `${p.workspaceId}\0${p.bundle}`;
				if (!this.warned.has(bundleKey)) {
					this.warned.add(bundleKey);
					log.info("meta_mirror_overwritten", { workspaceId: p.workspaceId, bundle: p.bundle, file: p.file });
				}
			}
			if (onDisk !== text) safeWrite(account.home, rel, text, 0o664);
			this.last.set(key, text);
			this.deps.chown?.(join(bundleAbs, META_DIR_NAME), account);
			return true;
		} catch (err) {
			log.warn("meta_write_failed", { bundle: p.bundle, file: p.file, error: String(err) });
			return false;
		}
	}

	private pruneRuns(workspaceId: string, files: readonly MetaWriteFile[]): void {
		const account = this.deps.account(workspaceId);
		if (!account || layoutVersion(account.home) !== 2) return;
		const keep = new Map<string, Set<string>>();
		for (const f of files) {
			const set = keep.get(f.bundle) ?? new Set<string>();
			if (f.file.startsWith("runs/")) set.add(f.file.slice(5));
			keep.set(f.bundle, set);
		}
		for (const [bundle, names] of keep) {
			try {
				resolveBundle(account.home, bundle);
				const dir = bundleMetaPath(bundle, "runs");
				for (const name of safeList(account.home, dir)) {
					if (!name.endsWith(".json") || names.has(name)) continue;
					safeRemove(account.home, `${dir}/${name}`);
					this.last.delete(`${workspaceId}\0${bundle}/runs/${name}`);
				}
			} catch {
				// No runs folder, or a bundle that is not there.
			}
		}
	}
}

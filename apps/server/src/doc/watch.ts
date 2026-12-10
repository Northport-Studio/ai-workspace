import { type FSWatcher, realpathSync, statSync, watch } from "node:fs";
import { dirname } from "node:path";
import { assertUnderRoot } from "../fs/jail.ts";

/** A directory to watch: `rel` under `root`, a directory the workspace user controls. */
export type WatchTarget = { root: string; rel: string };

/**
 * File-system watches on a few directories (not recursive), so the files of an open canvas are looked at when they
 * change instead of on a timer. A directory that does not exist yet is stood in for by its nearest existing parent
 * under the root, so its creation is seen too. A watch only says "look again": what is read still goes through
 * `fs/safe.ts`, and a directory that resolves outside its root is not watched.
 */
export class DirWatch {
	private readonly watchers = new Map<string, { watcher: FSWatcher; ino: number }>();
	/** A watch could not be made for another reason than a missing directory (the system's limit of watches, say). */
	failed = false;

	constructor(private readonly onChange: (name: string | null) => void) {}

	/** Watches these directories, and no others. Called after every look: blocks and folders come and go. */
	sync(targets: readonly WatchTarget[]): void {
		const want = new Map<string, number>();
		for (const { root, rel } of targets) {
			const found = existingDir(root, rel);
			if (found) want.set(found.path, found.ino);
		}
		for (const [path, { watcher, ino }] of this.watchers) {
			// Gone, or removed and made again (a new directory under the same name): the old watch hears nothing more.
			if (want.get(path) === ino) continue;
			watcher.close();
			this.watchers.delete(path);
		}
		for (const [path, ino] of want) {
			if (this.watchers.has(path)) continue;
			try {
				const watcher = watch(path, { persistent: false }, (_event, name) => this.onChange(name ? String(name) : null));
				watcher.on("error", () => {
					watcher.close();
					if (this.watchers.get(path)?.watcher === watcher) this.watchers.delete(path);
					this.onChange(null);
				});
				this.watchers.set(path, { watcher, ino });
			} catch (err) {
				const code = (err as { code?: string }).code;
				if (code !== "ENOENT" && code !== "ENOTDIR") this.failed = true;
			}
		}
	}

	close(): void {
		for (const { watcher } of this.watchers.values()) watcher.close();
		this.watchers.clear();
	}
}

/** `rel` under `root` when it is a directory, else its nearest existing parent there; null when it leaves the root. */
function existingDir(root: string, rel: string): { path: string; ino: number } | null {
	let path: string;
	let realRoot: string;
	try {
		path = assertUnderRoot(root, rel);
		realRoot = realpathSync(root);
	} catch {
		return null;
	}
	for (;;) {
		try {
			const stat = statSync(path);
			return stat.isDirectory() ? { path, ino: stat.ino } : null;
		} catch {
			if (path === realRoot) return null;
			path = dirname(path);
		}
	}
}

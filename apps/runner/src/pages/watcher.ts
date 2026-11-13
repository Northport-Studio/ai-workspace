/**
 * Versions of a project's pages (`pages/` of its directory). An agent writes a page straight to disk, which no RPC
 * sees, so the runner looks: every `intervalMs` it reads the size and modification time of every file under `pages/`
 * of the projects it watches, and once nothing has changed there for `settleMs` it commits those paths alone to the
 * project's history repo. That commit is the page's next version; `pages.changed` tells the API.
 *
 * A project is watched while an agent turn runs in it and for `lingerMs` after (a server or a terminal may still be
 * writing), and after a person saved a page through Yard. `flush` keeps a version at once (a turn's end, a restore,
 * `pages.list`). Files are read through the jail only: `pages/` itself, or a folder in it, being a symlink is skipped.
 */
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PAGES_DIR, pageCommitMessage } from "@yard/shared";
import type { GitAuthor } from "@yard/shared/protocol";
import { openChildDir, openDirUnder, type Opened } from "../fs/safe.ts";
import { log } from "../log.ts";

export interface PagesWatcherDeps {
	/** The project's directory, or null when it is gone (the workspace moved away, the project was removed). */
	dir(workspaceId: string, container: string): string | null;
	/** Commits only `paths` of the project's history repo; the new head, or null when nothing there changed. */
	commit(workspaceId: string, container: string, paths: string[], message: string, author: GitAuthor): Promise<string | null>;
	/** A version was kept (or a page removed: the commit says so). */
	changed(workspaceId: string, container: string, paths: string[], head: string | null): void;
	/** Who is changing files in that project now: the agent of a running turn, else null. */
	actor(workspaceId: string, container: string): GitAuthor | null;
}

export interface PagesWatcherTimings {
	intervalMs: number;
	settleMs: number;
	lingerMs: number;
}

const DEFAULT_TIMINGS: PagesWatcherTimings = { intervalMs: 1500, settleMs: 3000, lingerMs: 10 * 60_000 };
/** Pages a project may have before the rest are not watched: a folder of thousands of files is not a set of pages. */
const MAX_FILES = 2000;
/** The author of a version nobody can be named for. */
export const PAGES_AUTHOR: GitAuthor = { name: "Yard", email: "yard@users.noreply.yard" };

interface Watched {
	workspaceId: string;
	container: string;
	/** `path` → `size:mtimeMs`, as last seen. Null until the first look. */
	seen: Map<string, string> | null;
	/** Paths changed since the last version. */
	pending: Set<string>;
	lastChange: number;
	until: number;
	/** Who wrote last: the agent seen while the change happened, or the person who saved through Yard. */
	author: GitAuthor | null;
	busy: Promise<unknown>;
}

/** Every file under `pages/` of a project directory with its size and modification time; never through a link. */
export function scanPages(dir: string, cap = MAX_FILES): Map<string, string> {
	const out = new Map<string, string>();
	let root: Opened;
	try {
		root = openDirUnder(dir, PAGES_DIR);
	} catch {
		return out;
	}
	const walk = (folder: Opened, rel: string) => {
		let names: string[];
		try {
			names = readdirSync(folder.path).sort();
		} catch {
			return;
		}
		for (const name of names) {
			if (out.size >= cap) return;
			if (name.startsWith(".") || name === "node_modules") continue;
			const path = `${rel}/${name}`;
			let stat;
			try {
				stat = lstatSync(join(folder.path, name));
			} catch {
				continue;
			}
			if (stat.isDirectory()) {
				const child = openChildDir(folder, name);
				if (!child) continue;
				try {
					walk(child, path);
				} finally {
					child.close();
				}
			} else if (stat.isFile()) out.set(path, `${stat.size}:${Math.floor(stat.mtimeMs)}`);
		}
	};
	try {
		walk(root, PAGES_DIR);
	} finally {
		root.close();
	}
	return out;
}

export class PagesWatcher {
	private readonly watched = new Map<string, Watched>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private readonly timings: PagesWatcherTimings;

	constructor(
		private readonly deps: PagesWatcherDeps,
		timings: Partial<PagesWatcherTimings> = {},
	) {
		this.timings = { ...DEFAULT_TIMINGS, ...timings };
	}

	start(): void {
		if (this.timer) return;
		this.timer = setInterval(() => void this.tick(), this.timings.intervalMs);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** Watch a project for a while (`lingerMs` from now, or longer when it already is). `author`: who is writing now. */
	watch(workspaceId: string, container: string, author?: GitAuthor | null): void {
		const key = `${workspaceId}:${container}`;
		const until = Date.now() + this.timings.lingerMs;
		const current = this.watched.get(key);
		if (current) {
			current.until = Math.max(current.until, until);
			if (author) current.author = author;
			return;
		}
		this.watched.set(key, { workspaceId, container, seen: null, pending: new Set(), lastChange: 0, until, author: author ?? null, busy: Promise.resolve() });
		this.start();
	}

	/**
	 * Keeps a version of what changed under `pages/` now, whatever the poll has seen. The new head, or null when
	 * nothing changed.
	 */
	async flush(workspaceId: string, container: string, options: { author?: GitAuthor; message?: string } = {}): Promise<string | null> {
		const key = `${workspaceId}:${container}`;
		let entry = this.watched.get(key);
		if (!entry) {
			this.watch(workspaceId, container);
			entry = this.watched.get(key)!;
		}
		const run = entry.busy.then(() => this.keep(entry, true, options));
		entry.busy = run.catch(() => {});
		return run;
	}

	/** One look at every watched project; those whose time is up are let go once nothing is pending. */
	async tick(): Promise<void> {
		const now = Date.now();
		for (const [key, entry] of this.watched) {
			if (now > entry.until && entry.pending.size === 0) {
				this.watched.delete(key);
				continue;
			}
			const run = entry.busy.then(() => this.keep(entry, false, {}));
			entry.busy = run.catch((err) => log.warn("pages_version_failed", { container: entry.container, error: String(err) }));
		}
		if (this.watched.size === 0) this.stop();
	}

	private async keep(entry: Watched, force: boolean, options: { author?: GitAuthor; message?: string }): Promise<string | null> {
		const dir = this.deps.dir(entry.workspaceId, entry.container);
		if (!dir) {
			this.watched.delete(`${entry.workspaceId}:${entry.container}`);
			return null;
		}
		const now = Date.now();
		const current = scanPages(dir);
		const actor = this.deps.actor(entry.workspaceId, entry.container);
		if (entry.seen) {
			const changed: string[] = [];
			for (const [path, sig] of current) if (entry.seen.get(path) !== sig) changed.push(path);
			for (const path of entry.seen.keys()) if (!current.has(path)) changed.push(path);
			if (changed.length) {
				for (const path of changed) entry.pending.add(path);
				entry.lastChange = now;
				if (actor) entry.author = actor;
			}
		} else if (current.size) {
			// First look: whatever is there may never have been kept (written before pages were tracked, or while nobody watched).
			for (const path of current.keys()) entry.pending.add(path);
			entry.lastChange = force ? now : now - this.timings.settleMs;
			if (actor) entry.author = actor;
		}
		entry.seen = current;
		if (!entry.pending.size) return null;
		if (!force && now - entry.lastChange < this.timings.settleMs) return null;
		const paths = [...entry.pending].sort();
		entry.pending.clear();
		const author = options.author ?? entry.author ?? actor ?? PAGES_AUTHOR;
		entry.author = null;
		// The folder as a whole: a page removed, or a file renamed, is committed with what replaced it.
		const head = await this.deps.commit(entry.workspaceId, entry.container, [PAGES_DIR], options.message ?? pageCommitMessage(paths), author);
		if (head) this.deps.changed(entry.workspaceId, entry.container, paths, head);
		return head;
	}
}

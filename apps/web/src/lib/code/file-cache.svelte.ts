/**
 * Highlighted repository files, shared by every code block on a canvas: one
 * request per file however many blocks show it, and a fresh one when the
 * repository changes (`git.changed`).
 */
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { highlightLines } from "./highlight.ts";
import { Lru } from "./lru.ts";
import { rootKey, rootQuery, type CodeRoot } from "./roots.ts";

export interface CachedFile {
	status: "loading" | "ready" | "error";
	/** Highlighted markup, one entry per line. */
	lines: string[];
	/** The file as it was read, for the views that render it (Markdown, JSON). */
	text: string;
	binary: boolean;
	/** The file was too large to read whole. */
	truncated: boolean;
	error: string | null;
}

const LOADING: CachedFile = { status: "loading", lines: [], text: "", binary: false, truncated: false, error: null };

/**
 * How much a tab keeps: the files least recently shown go first. A file a block still shows is read again when it
 * comes back into view; one on its way in is never dropped.
 */
const LIMITS = { entries: 300, bytes: 32 * 1024 * 1024 };

/** What a cached file holds, roughly: two bytes a character of its text and of its highlighted lines. */
const sizeOf = (file: CachedFile): number => 2 * (file.text.length + file.lines.reduce((sum, line) => sum + line.length, 0) + (file.error?.length ?? 0));

class FileCache {
	readonly #files = new SvelteMap<string, CachedFile>();
	/** The workspace and root each cached key was read from, for refreshing. */
	readonly #roots = new Map<string, { projectId: string; root: CodeRoot; path: string }>();
	readonly #inFlight = new Set<string>();
	readonly #lru = new Lru(LIMITS);
	/** Workspaces whose `git.changed` events are being followed. Kept for the life of the tab: a handful at most. */
	readonly #watched = new Set<string>();

	#key(projectId: string, root: CodeRoot, path: string): string {
		return `${projectId}\n${rootKey(root)}\n${path}`;
	}

	/**
	 * The file as it is known now. Read it in a `$derived`: it fills in when the request lands. `root` is the
	 * repository's reference clone (`{ scope: "repo", repo }`) or a project's checkout of it (`worktree`).
	 */
	get(projectId: string, root: CodeRoot, path: string): CachedFile {
		const key = this.#key(projectId, root, path);
		const hit = this.#files.get(key);
		if (hit) {
			this.#lru.touch(key);
			return hit;
		}
		// Not in the map yet: start loading outside the current derivation.
		queueMicrotask(() => void this.#load(projectId, root, path));
		return LOADING;
	}

	async #load(projectId: string, root: CodeRoot, path: string, refresh = false): Promise<void> {
		const key = this.#key(projectId, root, path);
		if (this.#inFlight.has(key) || (!refresh && this.#files.has(key))) return;
		this.#inFlight.add(key);
		this.#roots.set(key, { projectId, root, path });
		this.#watch(projectId);
		if (!this.#files.has(key)) this.#store(key, LOADING);
		try {
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: projectId }, query: { ...rootQuery(root), path } } }));
			const lines = file.binary ? [] : await highlightLines(file.content, path);
			this.#store(key, { status: "ready", lines, text: file.binary ? "" : file.content, binary: file.binary, truncated: file.truncated, error: null });
		} catch (err) {
			// A refresh that fails keeps what was on screen.
			if (!refresh || this.#files.get(key)?.status !== "ready") this.#store(key, { ...LOADING, status: "error", error: (err as Error)?.message || "Could not load the file." });
		} finally {
			this.#inFlight.delete(key);
		}
	}

	/** Keeps a file, and lets go of the least recently shown ones over the limits. */
	#store(key: string, file: CachedFile): void {
		this.#files.set(key, file);
		for (const old of this.#lru.set(key, sizeOf(file), (k) => this.#inFlight.has(k))) {
			this.#files.delete(old);
			this.#roots.delete(old);
		}
	}

	#watch(projectId: string): void {
		if (this.#watched.has(projectId)) return;
		this.#watched.add(projectId);
		hub.subscribe(
			`ws:${projectId}`,
			(event) => {
				if (event.name !== "git.changed") return;
				const payload = (event.payload ?? {}) as { container?: string | null; repo?: string | null };
				this.refresh(projectId, payload.repo ?? null, payload.container ?? null);
			},
			// Back after the socket dropped: what changed meanwhile was never announced to this tab.
			{ onReady: () => this.#refreshAll(projectId) },
		);
	}

	/** Loads again every cached file of a workspace, reference clones and projects' checkouts alike. */
	#refreshAll(projectId: string): void {
		const containers = new Set<string | null>();
		for (const at of this.#roots.values()) if (at.projectId === projectId) containers.add(at.root.scope === "worktree" ? (at.root.container ?? null) : null);
		for (const container of containers) this.refresh(projectId, null, container);
	}

	/**
	 * Loads again every cached file of a repo (all repos when `repo` is null): its reference clone, or with
	 * `container` that project's checkout of it.
	 */
	refresh(projectId: string, repo: string | null, container: string | null = null): void {
		for (const [key, at] of [...this.#roots]) {
			if (at.projectId !== projectId || (repo !== null && at.root.repo !== repo)) continue;
			if (container ? at.root.scope !== "worktree" || at.root.container !== container : at.root.scope !== "repo") continue;
			if (this.#files.has(key)) void this.#load(at.projectId, at.root, at.path, true);
		}
	}
}

export const fileCache = new FileCache();

/** Lines `from`–`to` (1-based, inclusive) of a cached file, at most `max` of them. */
export function excerpt(file: CachedFile, from: number | undefined, to: number | undefined, max: number): string[] {
	const start = Math.max(1, from ?? 1);
	const end = Math.min(file.lines.length, to ?? (from === undefined ? file.lines.length : from));
	return file.lines.slice(start - 1, Math.min(end, start - 1 + max));
}

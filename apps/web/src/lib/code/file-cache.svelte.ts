/**
 * Highlighted repository files, shared by every code block on a canvas: one
 * request per file however many blocks show it, and a fresh one when the
 * repository changes (`git.changed`).
 */
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { highlightLines } from "./highlight.ts";

export interface CachedFile {
	status: "loading" | "ready" | "error";
	/** Highlighted markup, one entry per line. */
	lines: string[];
	binary: boolean;
	/** The file was too large to read whole. */
	truncated: boolean;
	error: string | null;
}

const LOADING: CachedFile = { status: "loading", lines: [], binary: false, truncated: false, error: null };

class FileCache {
	readonly #files = new SvelteMap<string, CachedFile>();
	readonly #inFlight = new Set<string>();
	/** Workspaces whose `git.changed` events are being followed. Kept for the life of the tab: a handful at most. */
	readonly #watched = new Set<string>();

	#key(workspaceId: string, repo: string, path: string): string {
		return `${workspaceId}\n${repo}\n${path}`;
	}

	/** The file as it is known now. Read it in a `$derived`: it fills in when the request lands. */
	get(workspaceId: string, repo: string, path: string): CachedFile {
		const key = this.#key(workspaceId, repo, path);
		const hit = this.#files.get(key);
		if (hit) return hit;
		// Not in the map yet: start loading outside the current derivation.
		queueMicrotask(() => void this.#load(workspaceId, repo, path));
		return LOADING;
	}

	async #load(workspaceId: string, repo: string, path: string, refresh = false): Promise<void> {
		const key = this.#key(workspaceId, repo, path);
		if (this.#inFlight.has(key) || (!refresh && this.#files.has(key))) return;
		this.#inFlight.add(key);
		this.#watch(workspaceId);
		if (!this.#files.has(key)) this.#files.set(key, LOADING);
		try {
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: workspaceId }, query: { scope: "repo", repo, path } } }));
			const lines = file.binary ? [] : await highlightLines(file.content, path);
			this.#files.set(key, { status: "ready", lines, binary: file.binary, truncated: file.truncated, error: null });
		} catch (err) {
			// A refresh that fails keeps what was on screen.
			if (!refresh || this.#files.get(key)?.status !== "ready") this.#files.set(key, { ...LOADING, status: "error", error: (err as Error)?.message || "Could not load the file." });
		} finally {
			this.#inFlight.delete(key);
		}
	}

	#watch(workspaceId: string): void {
		if (this.#watched.has(workspaceId)) return;
		this.#watched.add(workspaceId);
		hub.subscribe(`ws:${workspaceId}`, (event) => {
			if (event.name !== "git.changed") return;
			const payload = (event.payload ?? {}) as { container?: string | null; repo?: string | null };
			// Reference clones change on fetch; a container's worktree is not what code blocks show.
			if (payload.container) return;
			this.refresh(workspaceId, payload.repo ?? null);
		});
	}

	/** Loads again every cached file of a repo (all repos when `repo` is null). */
	refresh(workspaceId: string, repo: string | null): void {
		for (const key of [...this.#files.keys()]) {
			const [ws, slug, path] = key.split("\n");
			if (ws === workspaceId && (repo === null || slug === repo)) void this.#load(ws, slug!, path!, true);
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

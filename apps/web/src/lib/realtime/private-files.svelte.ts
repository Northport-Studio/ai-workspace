import { SvelteMap } from "svelte/reactivity";
import type { DirectClient } from "./direct-session.svelte.ts";
import { privateConflictBlob, privateFileBlob } from "./private-routes.ts";

/** Shown while a private file's bytes are on their way: one transparent pixel. */
export const LOADING_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** How long a file's `blob:` URL is kept before it is read again (it may have changed on the runner). */
const FRESH_MS = 60_000;

interface Entry {
	url: string;
	at: number;
	path: string;
	container: string | null;
}

/**
 * Pictures and files of a private workspace, as `blob:` URLs read over the direct session (`fileUrl` of a private
 * workspace). Reading `url()` in a template or a `$derived` re-runs it once the bytes are here, so an `<img>` shows
 * the picture without any request to the API. Each URL is kept a minute, then read again on next use.
 */
export class PrivateFiles {
	#urls = new SvelteMap<string, Entry>();
	#loading = new Set<string>();
	#byUrl = new Map<string, Entry>();

	constructor(private readonly client: DirectClient) {}

	get workspaceId(): string {
		return this.client.workspaceId;
	}

	url(path: string, container: string | null = null): string {
		const key = `${container ?? ""}\u0000${path}`;
		const entry = this.#urls.get(key);
		if (!entry || Date.now() - entry.at > FRESH_MS) this.#load(key, () => privateFileBlob(this.client, path, container), { path, container });
		return entry?.url ?? LOADING_PIXEL;
	}

	/** A `blob:` URL of the file once its bytes are here (for code that reads it once, rather than showing it). */
	async load(path: string, container: string | null = null): Promise<string> {
		const entry = { url: URL.createObjectURL(await privateFileBlob(this.client, path, container)), at: Date.now(), path, container };
		this.#byUrl.set(entry.url, entry);
		return entry.url;
	}

	/** One version of a conflicting file. */
	conflictUrl(id: string, side: "base" | "ours" | "theirs", path: string): string {
		const key = `conflict\u0000${id}\u0000${side}`;
		const entry = this.#urls.get(key);
		if (!entry) this.#load(key, () => privateConflictBlob(this.client, id, side, path), { path, container: null });
		return entry?.url ?? LOADING_PIXEL;
	}

	/** Which file a `blob:` URL from here is (a Markdown file's relative images are found from it). */
	fileOf(url: string): { path: string; container: string | null } | null {
		const entry = this.#byUrl.get(url);
		return entry ? { path: entry.path, container: entry.container } : null;
	}

	#load(key: string, read: () => Promise<Blob>, at: { path: string; container: string | null }): void {
		if (this.#loading.has(key)) return;
		this.#loading.add(key);
		void read()
			.then((blob) => {
				const old = this.#urls.get(key);
				const entry = { url: URL.createObjectURL(blob), at: Date.now(), ...at };
				this.#urls.set(key, entry);
				this.#byUrl.set(entry.url, entry);
				// The old picture may still be on screen for a frame; let it go after that.
				if (old) setTimeout(() => {
					URL.revokeObjectURL(old.url);
					this.#byUrl.delete(old.url);
				}, 5_000);
			})
			.catch(() => {
				// Not there, or the runner can't be reached: tried again on the next read after a while.
				setTimeout(() => this.#loading.delete(key), 10_000);
				return;
			})
			.finally(() => {
				if (this.#urls.has(key)) this.#loading.delete(key);
			});
	}

	dispose(): void {
		for (const entry of this.#urls.values()) URL.revokeObjectURL(entry.url);
		this.#urls.clear();
		this.#byUrl.clear();
	}
}

/** Open private workspaces' file caches, for code that only has a URL (`workspaceUrlFor`) or a workspace id. */
export const privateFileCaches = new Set<PrivateFiles>();

/** The file cache of a private workspace this tab has open; null for every other workspace. */
export function privateFilesOf(workspaceId: string): PrivateFiles | null {
	for (const cache of privateFileCaches) if (cache.workspaceId === workspaceId) return cache;
	return null;
}

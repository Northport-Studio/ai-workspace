/**
 * The folders of a project the Files page has read, shared by everything on the page that shows one: the open folder,
 * the sidebar's tree, the columns, a folder opened in place. Going from folder to folder asks the API once, for the
 * folder opened; a folder read before shows at once and is read again behind it. Listings say what is inside each of
 * their folders (`inside=1`), so nothing asks per row. A change made through `client` reads again the folders it
 * touched. Made by the Files route.
 */
import type { FolderListing } from "@yard/shared/contract";
import { SvelteMap } from "svelte/reactivity";
import { recall, remember } from "#lib/state/recall.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { parentOf } from "./rename.ts";

const keyOf = (project: string, path: string) => `files:folder:${project}:${path}`;

export class FolderListings {
	readonly #api: FilesClient;
	#held = new SvelteMap<string, FolderListing>();
	#reading = new Map<string, Promise<FolderListing>>();

	constructor(api: FilesClient = filesApi) {
		this.#api = api;
	}

	/** What a folder held when it was last read; null before. Read reactively. */
	of(project: string | null, path: string): FolderListing | null {
		if (!project) return null;
		const key = keyOf(project, path);
		return this.#held.get(key) ?? recall<FolderListing>(key) ?? null;
	}

	/** Reads a folder. Two asking at once share the answer; `fresh` (after a change) never takes one asked before it. */
	read(project: string, path: string, fresh = false): Promise<FolderListing> {
		const key = keyOf(project, path);
		const going = this.#reading.get(key);
		if (going && !fresh) return going;
		const run: Promise<FolderListing> = this.#api
			.folder(project, path)
			.then((listing) => {
				if (this.#reading.get(key) === run) this.#held.set(key, remember(key, listing));
				return listing;
			})
			.finally(() => {
				if (this.#reading.get(key) === run) this.#reading.delete(key);
			});
		this.#reading.set(key, run);
		return run;
	}

	/** A folder as it was read before, or read now. */
	async once(project: string, path: string): Promise<FolderListing> {
		return this.of(project, path) ?? (await this.read(project, path));
	}

	/** Reads again the folders holding `paths`, those read before. */
	async #touched(project: string, paths: readonly string[]): Promise<void> {
		const folders = [...new Set(paths.map(parentOf))].filter((folder) => this.of(project, folder));
		await Promise.all(folders.map((folder) => this.read(project, folder, true).catch(() => null)));
	}

	/** The Files routes over these listings: reads are shared, and a change reads again what it touched. */
	readonly client: FilesClient = new Proxy({} as FilesClient, {
		get: (_target, name: keyof FilesClient) => {
			const api = this.#api;
			if (name === "folder") return (project: string, path: string) => this.read(project, path);
			if (name === "move")
				return async (...args: Parameters<FilesClient["move"]>) => {
					const done = await api.move(...args);
					void this.#touched(args[0], done.moved.flatMap((m) => [m.from, m.to]));
					return done;
				};
			if (name === "putInTrash")
				return async (...args: Parameters<FilesClient["putInTrash"]>) => {
					const done = await api.putInTrash(...args);
					void this.#touched(args[0], done.trashed.map((t) => t.from));
					return done;
				};
			if (name === "restore")
				return async (...args: Parameters<FilesClient["restore"]>) => {
					const done = await api.restore(...args);
					void this.#touched(args[0], done.restored.map((r) => r.path));
					return done;
				};
			if (name === "mkdir")
				return async (...args: Parameters<FilesClient["mkdir"]>) => {
					const done = await api.mkdir(...args);
					void this.#touched(args[0], [args[1]]);
					return done;
				};
			return api[name].bind(api);
		},
	});
}

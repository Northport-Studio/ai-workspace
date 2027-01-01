/**
 * The Grid's and the Canvas view's thumbnails (A7): an image's small JPEG, made once by the runner and kept in the
 * project's `.yard/.runtime/thumbs` (`photos.thumb`), read here when its tile comes on screen. Four at a time, kept
 * for the session; a runner without photos@1, or a file that is not an image, keeps its icon.
 */
import { SvelteMap } from "svelte/reactivity";
import { filesApi, type FilesClient } from "./client.ts";
import { previewKind } from "./preview-kind.ts";

/** What can be made into a thumbnail: the runner's image decoder reads these. */
export const thumbable = (name: string): boolean => previewKind(name) === "image";

const AT_ONCE = 4;
const KEEP = 400;

export class ThumbsState {
	readonly #urls = new SvelteMap<string, string | null>();
	readonly #queue: { project: string; path: string }[] = [];
	#running = 0;
	readonly #client: Pick<FilesClient, "thumb">;

	constructor(deps: { client?: Pick<FilesClient, "thumb"> } = {}) {
		this.#client = deps.client ?? filesApi;
	}

	#key = (project: string, path: string) => `${project}|${path}`;

	/** The thumbnail's data URL; null while there is none (yet, or ever). Read reactively. */
	of(project: string | null, path: string): string | null {
		return project ? (this.#urls.get(this.#key(project, path)) ?? null) : null;
	}

	/** Asks for a thumbnail once; the tile calls it when it is on screen. */
	want(project: string | null, path: string, name: string): void {
		if (!project || !thumbable(name)) return;
		const key = this.#key(project, path);
		if (this.#urls.has(key)) return;
		this.#urls.set(key, null);
		this.#queue.push({ project, path });
		this.#pump();
	}

	#pump(): void {
		while (this.#running < AT_ONCE && this.#queue.length) {
			const next = this.#queue.shift()!;
			this.#running++;
			void this.#client
				.thumb(next.project, next.path, 256)
				.then((made) => this.#urls.set(this.#key(next.project, next.path), `data:${made.mime};base64,${made.content}`))
				.catch(() => {
					// No thumbnail: the tile keeps its icon.
				})
				.finally(() => {
					this.#running--;
					this.#trim();
					this.#pump();
				});
		}
	}

	#trim(): void {
		while (this.#urls.size > KEEP) {
			const first = this.#urls.keys().next().value;
			if (first === undefined) break;
			this.#urls.delete(first);
		}
	}
}

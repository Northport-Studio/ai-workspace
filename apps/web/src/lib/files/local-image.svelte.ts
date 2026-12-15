/**
 * Images of workspace files in Yard for desktop: read from this computer's
 * runner on its loopback listener (local direct) into a blob URL, so an
 * `<img>` does not cross the API. Anywhere else, and for any address that is
 * not the API's `/file` route, the address is used as it is.
 *
 * `localImageSrc(url)` is reactive: while the listener is asked it is
 * `undefined` (nothing loads twice), then the blob URL, or the API address
 * when the listener did not answer with the image.
 */
import { SvelteMap } from "svelte/reactivity";
import { inDesktop } from "#lib/desktop.ts";
import { fetchLocal, fileRouteOf } from "./download.ts";

/** Larger images take the API's address: a blob holds the whole picture in the page's memory. */
export const LOCAL_IMAGE_MAX_BYTES = 30 * 1024 * 1024;
/** Blob URLs kept; the oldest is let go past this. */
const KEEP = 200;
/** Tickets asked for at once, so a canvas full of pictures does not flood the API. */
const PARALLEL = 4;

type Entry = { src: string; blob: boolean };

export class LocalImages {
	/** Answered addresses: read where `src` runs (a `$derived`), so it runs again once its image is in. */
	readonly entries = new SvelteMap<string, Entry>();
	/** Asked, not answered yet: plain, because `src` may not write state while a `$derived` reads it. */
	readonly #pending = new Set<string>();
	#running = 0;
	#queue: (() => void)[] = [];

	constructor(
		private readonly load: (url: string) => Promise<Blob | null>,
		private readonly enabled: () => boolean,
		private readonly blobUrl: (blob: Blob) => string = (blob) => URL.createObjectURL(blob),
		private readonly revoke: (src: string) => void = (src) => URL.revokeObjectURL(src),
	) {}

	/** The address to show `url` with now (see the module comment). */
	src(url: string | null | undefined): string | undefined {
		if (!url) return undefined;
		if (!this.enabled() || !fileRouteOf(url)) return url;
		const entry = this.entries.get(url);
		if (entry) return entry.src;
		if (!this.#pending.has(url)) {
			this.#pending.add(url);
			queueMicrotask(() => this.#start(url));
		}
		return undefined;
	}

	#start(url: string): void {
		const run = async () => {
			this.#running++;
			let blob: Blob | null = null;
			try {
				blob = await this.load(url);
			} catch {
				blob = null;
			} finally {
				this.#running--;
				this.#queue.shift()?.();
			}
			this.#pending.delete(url);
			this.entries.set(url, blob ? { src: this.blobUrl(blob), blob: true } : { src: url, blob: false });
			this.#trim();
		};
		if (this.#running < PARALLEL) void run();
		else this.#queue.push(() => void run());
	}

	#trim(): void {
		while (this.entries.size > KEEP) {
			const [oldest, entry] = this.entries.entries().next().value as [string, Entry];
			if (entry.blob) this.revoke(entry.src);
			this.entries.delete(oldest);
		}
	}
}

async function loadLocal(url: string): Promise<Blob | null> {
	const res = await fetchLocal(url, LOCAL_IMAGE_MAX_BYTES);
	if (!res) return null;
	// Only a picture becomes a blob URL; anything else is shown from the API as before.
	if (!(res.headers.get("content-type") ?? "").startsWith("image/")) {
		void res.body?.cancel();
		return null;
	}
	return res.blob();
}

const images = new LocalImages(loadLocal, inDesktop);

/** The `src` for an `<img>` of `url`: from this computer's runner in Yard for desktop, else `url` itself. */
export const localImageSrc = (url: string | null | undefined): string | undefined => images.src(url);

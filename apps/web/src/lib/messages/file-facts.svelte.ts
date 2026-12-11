/**
 * The facts of files already sent (their size, a PDF's pages, a table's rows), read once from their bytes and kept
 * while the page is open, so a message's file card can say `PDF · 12 pages · 6.4 MB`.
 */
import { SvelteMap } from "svelte/reactivity";
import { factsOf, fileNote, type FileFacts } from "./file-facts.ts";

export class MessageFileFacts {
	readonly #facts = new SvelteMap<string, FileFacts | null>();
	readonly #asked = new Set<string>();

	/** `url` loads the file's bytes. */
	constructor(readonly url: (path: string) => string) {}

	/** The card's line: the kind alone until the file is read. */
	note(path: string, name: string): string {
		const facts = this.#facts.get(path);
		if (facts === undefined) this.#read(path, name);
		return fileNote(name, facts ?? {});
	}

	#read(path: string, name: string): void {
		if (this.#asked.has(path)) return;
		this.#asked.add(path);
		void (async () => {
			try {
				const res = await fetch(this.url(path), { credentials: "include" });
				if (!res.ok) throw new Error(String(res.status));
				this.#facts.set(path, await factsOf(name, await res.blob()));
			} catch {
				this.#facts.set(path, null);
			}
		})();
	}
}

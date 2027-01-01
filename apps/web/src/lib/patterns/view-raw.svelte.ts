/**
 * View / Raw on an object (F52): the object as its app draws it, or the files of its bundle as they are on disk, read
 * only (A's object file read: `GET /v1/objects/{id}/tree`, `GET /v1/objects/{id}/file?path=`). Mod+Shift+R
 * (`view.raw`) switches while a page has given its object. `ViewRaw.svelte` draws the Raw side in Monaco.
 */
import { untrack } from "svelte";

export interface RawFile {
	path: string;
	size: number;
	/** The bundle's identity file has a schema; it is the one shown first. */
	schema: string | null;
}

/** What it reads: the API in the app, fakes in tests. */
export interface RawReader {
	tree(objectId: string): Promise<{ files: { path: string; dir: boolean; size: number; schema: string | null }[] }>;
	file(objectId: string, path: string): Promise<{ content: string; encoding: "utf8" | "base64"; truncated: boolean }>;
}

/** The files of a bundle worth showing, the one with a schema (the identity file) first, then by path. */
export function rawFiles(files: readonly { path: string; dir: boolean; size: number; schema: string | null }[]): RawFile[] {
	return files
		.filter((f) => !f.dir)
		.map(({ path, size, schema }) => ({ path, size, schema }))
		.sort((a, b) => Number(!!b.schema) - Number(!!a.schema) || a.path.localeCompare(b.path));
}

export class ViewRawState {
	/** Raw is shown instead of the view. */
	raw = $state(false);
	objectId = $state<string | null>(null);
	files = $state.raw<RawFile[]>([]);
	path = $state<string | null>(null);
	text = $state("");
	/** The file is binary (base64) or cut short: the editor says so. */
	note = $state<string | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(readonly reader: RawReader) {}

	/**
	 * The page's object, until the returned function is called. Raw closes on another object. Called from a page's
	 * `$effect`, so what it reads of its own state is untracked: else the effect would rerun on the id it just wrote,
	 * its cleanup clear it, and so on (effect_update_depth_exceeded on a bundled doc).
	 */
	setObject(objectId: string | null): () => void {
		untrack(() => {
			if (objectId === this.objectId) return;
			this.objectId = objectId;
			this.raw = false;
			this.files = [];
			this.path = null;
			this.text = "";
		});
		return () => {
			if (untrack(() => this.objectId) === objectId) this.setObject(null);
		};
	}

	/** Mod+Shift+R: View ↔ Raw. */
	async toggle(on = !this.raw): Promise<void> {
		this.raw = on && !!this.objectId;
		if (this.raw && !this.files.length) await this.load();
	}

	async load(): Promise<void> {
		const id = this.objectId;
		if (!id) return;
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const tree = await this.reader.tree(id);
			if (seq !== this.#seq) return;
			this.files = rawFiles(tree.files);
			const first = this.files[0]?.path ?? null;
			if (first) await this.open(first);
		} catch (err) {
			if (seq === this.#seq) this.error = err instanceof Error ? err.message : String(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** Shows one file of the bundle. */
	async open(path: string): Promise<void> {
		const id = this.objectId;
		if (!id) return;
		this.path = path;
		try {
			const file = await this.reader.file(id, path);
			if (this.path !== path || this.objectId !== id) return;
			this.text = file.encoding === "base64" ? "" : file.content;
			this.note = file.encoding === "base64" ? "A binary file: nothing to show as text." : file.truncated ? "Only the start of this file is shown." : null;
			this.error = null;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	/** Provides `view.raw` while there is an object. Returns what takes it away. */
	provide(host: { provide(id: string, run: () => void): () => void }): () => void {
		return host.provide("view.raw", () => void this.toggle());
	}
}

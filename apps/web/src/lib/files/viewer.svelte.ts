/**
 * The file open full width on the Files page (`files/<path>?view`): what it is shown as, its text read in full up to
 * `VIEWER_BYTES`, and the files before and after it in the folder as it is listed. The browser loads pictures, video
 * and sound from the API's raw route, which answers them sandboxed with a policy that allows nothing; a PDF comes as a
 * blob typed as one; everything else is read as text and drawn by us. Nothing a file holds runs on the app's address.
 * Made by the Files route; `FileViewer.svelte` draws it.
 */
import { rawFileUrl } from "#lib/code/roots.ts";
import { MAX_HIGHLIGHT_BYTES } from "#lib/code/highlight.ts";
import { modelFormat, type ModelFormat } from "#lib/model/model-file.ts";
import type { FolderRow } from "./listing.ts";
import { isTextual, mayBeText, previewKind } from "./preview-kind.ts";
import { previews, readText, type TextPreview, versioned } from "./preview.svelte.ts";

/** How much of a text file the viewer reads: as much as is highlighted. */
export const VIEWER_BYTES = MAX_HIGHLIGHT_BYTES;

export type ViewerKind = "markdown" | "text" | "code" | "image" | "video" | "audio" | "pdf" | "table" | "notebook" | "model" | "other";

/** What a file is drawn as. A name that says nothing is read: it is text, or there is nothing to show. */
export function viewerKind(name: string): ViewerKind {
	if (modelFormat(name)) return "model";
	if (/\.(csv|tsv)$/i.test(name)) return "table";
	if (/\.ipynb$/i.test(name)) return "notebook";
	const kind = previewKind(name);
	return kind === "other" && mayBeText(name) ? "text" : kind;
}

/** The files beside `path` in the order listed; folders and Yard's objects open as something else, so they are passed over. */
export function beside(rows: readonly FolderRow[], path: string): { at: number; total: number; prev: FolderRow | null; next: FolderRow | null } {
	const files = rows.filter((row) => !row.dir);
	const at = files.findIndex((row) => row.path === path);
	return { at, total: files.length, prev: at > 0 ? files[at - 1]! : null, next: at >= 0 ? (files[at + 1] ?? null) : null };
}

export class FileViewerState {
	#text = $state.raw<{ url: string; version: number; text: TextPreview } | null>(null);
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		/** The open file's path; null while none is. */
		private readonly path: () => string | null,
		private readonly rows: () => readonly FolderRow[],
	) {}

	get name(): string {
		return this.path()?.split("/").pop() ?? "";
	}

	readonly kind: ViewerKind = $derived.by(() => viewerKind(this.name));
	get model(): ModelFormat | null {
		return modelFormat(this.name);
	}

	readonly url: string | null = $derived.by(() => {
		const project = this.project();
		const path = this.path();
		return project && path ? rawFileUrl(project, { scope: "workspace" }, path) : null;
	});

	/** How often the runner said the file changed while the page is open. */
	readonly version: number = $derived.by(() => {
		const project = this.project();
		const path = this.path();
		return project && path ? previews.version(project, null, path) : 0;
	});

	/** What the browser loads by itself. */
	readonly src: string | undefined = $derived.by(() => {
		if (!this.url) return undefined;
		if (this.kind === "pdf") return previews.pdf(this.url, this.version)?.url ?? undefined;
		return this.kind === "image" || this.kind === "video" || this.kind === "audio" || this.kind === "model" ? versioned(this.url, this.version) : undefined;
	});

	/** The file's text; for a PDF, why it could not be read. */
	readonly text: TextPreview | undefined = $derived.by(() => {
		if (!this.url) return undefined;
		if (this.kind === "pdf") {
			const error = previews.pdf(this.url, this.version)?.error;
			return error ? { status: "error", text: "", truncated: false, error } : undefined;
		}
		return this.#text?.url === this.url ? this.#text.text : undefined;
	});

	/** Nothing to draw: say so, and offer the download. */
	readonly blank: boolean = $derived(this.kind === "other" || this.text?.status === "binary" || this.text?.error === "too_large" || this.text?.error === "not_pdf");
	readonly missing: boolean = $derived(this.text?.status === "error" && this.text.error === "not_found");

	readonly beside = $derived.by(() => beside(this.rows(), this.path() ?? ""));
	/** Its row in the folder, for its size and date. */
	readonly row: FolderRow | null = $derived.by(() => this.rows().find((row) => row.path === this.path()) ?? null);

	/** Reads what the open file needs, again when it changed on the runner. */
	async load(again = false): Promise<void> {
		const url = this.url;
		const version = this.version;
		const seq = ++this.#seq;
		if (!url) return;
		if (this.kind === "pdf") {
			if (again) previews.forgetPdf(url, version);
			return previews.loadPdf(url, version);
		}
		const textual = this.kind === "table" || this.kind === "notebook" || this.kind === "text" || (this.kind !== "other" && this.kind !== "model" && isTextual(this.kind));
		if (!textual || (!again && this.#text?.url === url && this.#text.version === version)) return;
		const read = this.kind === "markdown" || this.kind === "code" ? this.kind : "text";
		const text = await readText(url, this.name, read, { limit: VIEWER_BYTES, fresh: again || version > 0 });
		if (seq === this.#seq) this.#text = { url, version, text };
	}
}

/**
 * The Files inspector's system (A9): the file the selection names, its preview (an image or a PDF from its raw URL,
 * the head of a text file through `previews`), its properties, which machines have a copy, and its last versions.
 * Made by the Files route; `FileInspector.svelte` draws its fields. In the shell's right panel the same file goes to
 * the Inspector tab as the panel's object (`panelObject`).
 */
import type { FileCopy } from "@yard/shared/contract";
import type { KeyValueRow } from "@yard/shared/ui";
import { formatBytes } from "@yard/shared";
import { rawFileUrl } from "#lib/code/roots.ts";
import { errorText } from "#lib/format/nav.ts";
import { DocHistoryState, type HistoryNotice } from "#lib/library/doc-history.svelte.ts";
import { filesApi, type FilesClient } from "./client.ts";
import type { FolderRow } from "./listing.ts";
import { isTextual, previewKind, type PreviewKind } from "./preview-kind.ts";
import { previews, type TextPreview } from "./preview.svelte.ts";

/** How many versions the inspector lists; History shows the rest. */
export const INSPECTOR_VERSIONS = 5;

export interface InspectorDeps {
	client?: Pick<FilesClient, "copies" | "versions" | "version" | "restoreVersion">;
	notify?: HistoryNotice;
	/** A file's bytes, for the preview and Download (the API's raw file route by default). */
	rawUrl?: (project: string, path: string) => string;
	/** Reads a text file's head for its preview (the canvas's `previews` by default). */
	text?: { load(url: string, name: string, kind: PreviewKind, version: number): void; text(url: string): TextPreview | undefined };
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The rows of Properties: where it is, what it is, how big, when it changed. */
export function fileProps(row: FolderRow): KeyValueRow[] {
	return [
		{ key: "Path", value: row.path, mono: true },
		{ key: "Kind", value: row.kind },
		...(row.dir && !row.bundle ? [] : [{ key: "Size", value: row.dir ? "—" : formatBytes(row.size, "0 B") }]),
		{ key: "Modified", value: row.mtimeMs > 0 ? dateFormat.format(row.mtimeMs) : "—" },
	];
}

export class FileInspectorState {
	copies = $state.raw<FileCopy[]>([]);
	copiesLoading = $state(false);
	copiesError = $state<string | null>(null);
	readonly history: DocHistoryState;

	readonly #client: NonNullable<InspectorDeps["client"]>;
	readonly #raw: NonNullable<InspectorDeps["rawUrl"]>;
	readonly #text: NonNullable<InspectorDeps["text"]>;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		private readonly target: () => FolderRow | null,
		deps: InspectorDeps = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#raw = deps.rawUrl ?? ((project, path) => rawFileUrl(project, { scope: "workspace" }, path));
		this.#text = deps.text ?? previews;
		this.history = new DocHistoryState(project, () => this.target()?.path ?? null, { client: this.#client, notify: deps.notify, limit: INSPECTOR_VERSIONS });
	}

	get row(): FolderRow | null {
		return this.target();
	}

	/** A folder has no preview; a bundle shows its kind's tile; a file by its name. */
	get kind(): PreviewKind | null {
		const row = this.row;
		if (!row || row.dir) return null;
		return previewKind(row.name);
	}

	get url(): string | null {
		const project = this.project();
		const row = this.row;
		return project && row && !row.dir ? this.#raw(project, row.path) : null;
	}

	/** A text file's head, once read. */
	get text(): TextPreview | null {
		const url = this.url;
		return url ? (this.#text.text(url) ?? null) : null;
	}

	get props(): KeyValueRow[] {
		return this.row ? fileProps(this.row) : [];
	}

	/** Reads what the selected file needs: its preview's text, its copies, its versions. */
	async load(): Promise<void> {
		const project = this.project();
		const row = this.row;
		const seq = ++this.#seq;
		if (!project || !row) {
			this.copies = [];
			await this.history.load();
			return;
		}
		const kind = this.kind;
		const url = this.url;
		if (url && kind && isTextual(kind)) this.#text.load(url, row.name, kind, 0);
		this.copiesLoading = true;
		const copies = this.#client
			.copies(project, row.path)
			.then((got) => {
				if (seq !== this.#seq) return;
				this.copies = got.copies;
				this.copiesError = null;
			})
			.catch((err) => {
				if (seq === this.#seq) this.copiesError = errorText(err);
			})
			.finally(() => {
				if (seq === this.#seq) this.copiesLoading = false;
			});
		await Promise.all([copies, this.history.load()]);
	}
}

/**
 * "Add from Files" (A10): a dialog over a project's folders to pick files that are already there, for a comment, an
 * item or a message. Opened with what to do with the picked files (`onpick`); folders open in place, a filter narrows
 * the folder, and the picked set survives moving between folders. Replaces the old FileDialogHost and BlockFileDialog
 * pickers for these places; `FilePicker.svelte` draws it.
 */
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { visibleEntries } from "./hidden.ts";
import { type FolderRow, sortRows, toRow } from "./listing.ts";
import { parentOf } from "./rename.ts";

/** A picked file: its path in the project and its name. */
export interface PickedFile {
	path: string;
	name: string;
	size: number;
}

export interface FilePickerOptions {
	/** Pick several (the default) or one. */
	multiple?: boolean;
	/** The folder it opens in. */
	at?: string;
	/** Words for the confirm button ("Attach", "Add"). */
	verb?: string;
	/** The dialog's title. */
	title?: string;
	onpick: (files: PickedFile[]) => void;
}

export class FilePickerState {
	/** Open on this project; `null` is closed. */
	project = $state<string | null>(null);
	path = $state("");
	rows = $state.raw<FolderRow[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	filter = $state("");
	/** The picked files by path, across folders. */
	picked = $state.raw<Map<string, PickedFile>>(new Map());
	multiple = $state(true);
	verb = $state("Attach");
	title = $state("Add from Files");

	readonly #client: FilesClient;
	#onpick: ((files: PickedFile[]) => void) | null = null;
	#seq = 0;

	constructor(client: FilesClient = filesApi) {
		this.#client = client;
	}

	get open(): boolean {
		return this.project !== null;
	}

	/** What the folder shows: folders first, no dotfiles, narrowed by the filter (words of the name). */
	get shown(): FolderRow[] {
		const typed = this.filter.trim().toLowerCase();
		return typed ? this.rows.filter((r) => r.name.toLowerCase().includes(typed)) : this.rows;
	}

	get count(): number {
		return this.picked.size;
	}

	/** The way back up: each folder from the top to here. */
	get crumbs(): { label: string; path: string }[] {
		const parts = this.path ? this.path.split("/") : [];
		return [{ label: "Files", path: "" }, ...parts.map((label, i) => ({ label, path: parts.slice(0, i + 1).join("/") }))];
	}

	show(project: string, options: FilePickerOptions): Promise<void> {
		this.project = project;
		this.multiple = options.multiple ?? true;
		this.verb = options.verb ?? "Attach";
		this.title = options.title ?? "Add from Files";
		this.#onpick = options.onpick;
		this.picked = new Map();
		this.filter = "";
		return this.go(options.at ?? "");
	}

	close(): void {
		this.project = null;
		this.#onpick = null;
		this.rows = [];
		this.picked = new Map();
		this.error = null;
	}

	/** Opens `path` (a folder of the project). */
	async go(path: string): Promise<void> {
		const project = this.project;
		if (!project) return;
		const seq = ++this.#seq;
		this.path = path;
		this.filter = "";
		this.loading = true;
		this.error = null;
		try {
			const listing = await this.#client.folder(project, path);
			if (seq !== this.#seq) return;
			const rows = visibleEntries(listing.entries.map(toRow), false);
			this.rows = sortRows(rows, { key: "name", dir: "asc" });
		} catch (err) {
			if (seq === this.#seq) {
				this.rows = [];
				this.error = errorText(err);
			}
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	up(): Promise<void> {
		return this.go(parentOf(this.path));
	}

	/** A folder opens; a file (or a bundle: a Yard object) is picked or let go. */
	press(row: FolderRow): void {
		if (row.dir && !row.bundle) {
			void this.go(row.path);
			return;
		}
		this.toggle(row);
	}

	toggle(row: FolderRow): void {
		const next = new Map(this.multiple ? this.picked : []);
		if (this.picked.has(row.path)) next.delete(row.path);
		else next.set(row.path, { path: row.path, name: row.name, size: row.size });
		this.picked = next;
	}

	isPicked(path: string): boolean {
		return this.picked.has(path);
	}

	/** Hands the picked files over and closes; nothing picked does nothing. */
	confirm(): boolean {
		if (!this.picked.size || !this.#onpick) return false;
		const files = [...this.picked.values()];
		const onpick = this.#onpick;
		this.close();
		onpick(files);
		return true;
	}
}

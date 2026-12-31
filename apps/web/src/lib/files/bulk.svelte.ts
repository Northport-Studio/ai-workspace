/**
 * What the bulk bar does with the selected rows (A11): Download as a zip (made in the browser, `download.ts`; the API
 * has no runtime to zip on), Copy their paths, Attach them to an item of the project with Undo, and Move to Trash
 * (the folder's own, with its Undo). "Attach to item" opens a finder over the project's items first.
 */
import type { BulkAction } from "@yard/shared/ui";
import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { FOLDER_MAX_FILES, saveFolder } from "./download.ts";
import type { Notice } from "./folder.svelte.ts";
import type { FolderRow } from "./listing.ts";

export interface FilesBulkDeps {
	client?: FilesClient;
	notify?: Notice;
	/** Where the browser reads a file of the project. */
	urlOf: (project: string, path: string) => string;
	copy?: (text: string) => Promise<void>;
	save?: typeof saveFolder;
}

export interface ItemChoice {
	id: string;
	key: string;
	title: string;
}

export const BULK_ACTIONS = (busy: boolean): BulkAction[] => [
	{ id: "ask", label: "Ask about these", icon: "bot" },
	{ id: "download", label: "Download zip", icon: "download", disabled: busy },
	{ id: "copy", label: "Copy paths", icon: "copy" },
	{ id: "attach", label: "Attach to item", icon: "paperclip", disabled: busy },
	{ id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, disabled: busy },
];

export class FilesBulk {
	busy = $state<"zip" | "attach" | null>(null);
	/** "Attach to item": the finder is open, with what is typed and what it found. */
	choosing = $state(false);
	query = $state("");
	choices = $state.raw<ItemChoice[]>([]);
	choicesLoading = $state(false);

	readonly #client: FilesClient;
	readonly #notify: Notice;
	readonly #deps: FilesBulkDeps;
	#paths: string[] = [];
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		deps: FilesBulkDeps,
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
		this.#deps = deps;
	}

	/** The files under `rows`: a folder's, read down to `FOLDER_MAX_FILES`. */
	async filesOf(rows: readonly FolderRow[]): Promise<string[]> {
		const project = this.project();
		if (!project) return [];
		const out: string[] = [];
		const walk = async (path: string): Promise<void> => {
			const listing = await this.#client.folder(project, path);
			for (const entry of listing.entries) {
				if (out.length > FOLDER_MAX_FILES) return;
				if (entry.dir) await walk(entry.path);
				else out.push(entry.path);
			}
		};
		for (const row of rows) {
			if (out.length > FOLDER_MAX_FILES) break;
			if (row.dir) await walk(row.path);
			else out.push(row.path);
		}
		return out;
	}

	/** Saves the rows as `<name>.zip`, their paths kept under `folder` (the open one). */
	async download(rows: readonly FolderRow[], folder: string, name: string): Promise<void> {
		const project = this.project();
		if (!project || this.busy || !rows.length) return;
		this.busy = "zip";
		try {
			const single = rows.length === 1 ? rows[0]! : null;
			const files = await this.filesOf(rows);
			const zipName = single ? single.name.replace(/\.[^.]+$/, "") || single.name : name;
			const n = await (this.#deps.save ?? saveFolder)(files, (p) => this.#deps.urlOf(project, p), zipName, folder);
			this.#notify(n === 1 ? "Zipped 1 file" : `Zipped ${n} files`);
		} catch (err) {
			this.#notify(`The zip could not be made: ${errorText(err)}`, "error");
		} finally {
			this.busy = null;
		}
	}

	async copyPaths(paths: readonly string[]): Promise<void> {
		try {
			await (this.#deps.copy ?? writeText)(paths.join("\n"));
			this.#notify(paths.length === 1 ? "Copied the path" : `Copied ${paths.length} paths`);
		} catch {
			this.#notify("The paths could not be copied", "error");
		}
	}

	/** "Attach to item": remembers what to attach and opens the finder. */
	chooseItem(paths: readonly string[]): void {
		if (!paths.length) return;
		this.#paths = [...paths];
		this.choosing = true;
		this.query = "";
		void this.search("");
	}

	cancelChoose(): void {
		this.choosing = false;
		this.choices = [];
		this.#paths = [];
	}

	async search(query: string): Promise<void> {
		const project = this.project();
		this.query = query;
		if (!project) return;
		const seq = ++this.#seq;
		this.choicesLoading = true;
		try {
			const items = await this.#client.items(project, query.trim());
			if (seq === this.#seq) this.choices = items.map((i) => ({ id: i.id, key: i.key, title: i.title }));
		} catch {
			if (seq === this.#seq) this.choices = [];
		} finally {
			if (seq === this.#seq) this.choicesLoading = false;
		}
	}

	/** Files dropped on an item (the column's item rows): attached to it straight away, no finder. */
	attachPaths(item: ItemChoice, paths: readonly string[]): Promise<boolean> {
		if (!paths.length) return Promise.resolve(false);
		this.#paths = [...paths];
		return this.attach(item);
	}

	/** Attaches the remembered files to `item`; the notice's Undo takes back the links made now. */
	async attach(item: ItemChoice): Promise<boolean> {
		const project = this.project();
		const paths = this.#paths;
		if (!project || !paths.length || this.busy) return false;
		this.busy = "attach";
		this.choosing = false;
		try {
			const { links } = await this.#client.attach(project, item.id, paths);
			const ids = links.map((l) => l.id);
			const what = paths.length === 1 ? (paths[0]!.split("/").pop() ?? paths[0]!) : `${paths.length} files`;
			if (!ids.length) this.#notify(`${what} ${paths.length === 1 ? "was" : "were"} already attached to ${item.key}`);
			else
				this.#notify(`Attached ${what} to ${item.key}`, "default", () => {
					void this.#client.detach(project, ids).then(
						() => this.#notify(`Took ${what} off ${item.key}`),
						(err) => this.#notify(`Undo failed: ${errorText(err)}`, "error"),
					);
				});
			return true;
		} catch (err) {
			this.#notify(`Could not attach: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
			this.#paths = [];
			this.choices = [];
		}
	}
}

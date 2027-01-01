/**
 * The Columns view (A7): the folders above the one open, each as a column with the next one's name picked, as in
 * the Finder. The open folder's own column is `FolderState`'s rows; these are the ones to its left, read once per
 * folder and kept while the project is open. Made by the Files route.
 */
import type { FolderListing } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { visibleEntries } from "./hidden.ts";
import { type FolderRow, sortRows, toRow } from "./listing.ts";

export interface FilesColumn {
	/** The folder this column lists (`""` for the project's top). */
	path: string;
	name: string;
	rows: FolderRow[];
	/** The row picked in it: the next column's folder, or the selected file in the last. */
	picked: string | null;
	loading: boolean;
	error: string | null;
}

/** `a/b/c` → `["", "a", "a/b"]`: the folders whose columns stand left of `a/b/c`'s. */
export function ancestorsOf(path: string): string[] {
	const parts = path.split("/").filter(Boolean);
	return parts.map((_, i) => parts.slice(0, i).join("/"));
}

export class ColumnsState {
	#listings = $state.raw<Record<string, FolderListing | { error: string } | undefined>>({});
	#project: string | null = null;
	readonly #client: Pick<FilesClient, "folder">;

	constructor(
		private readonly project: () => string | null,
		private readonly path: () => string,
		private readonly showHidden: () => boolean,
		deps: { client?: Pick<FilesClient, "folder"> } = {},
	) {
		this.#client = deps.client ?? filesApi;
	}

	/** The columns left of the open folder's, top first. */
	get columns(): FilesColumn[] {
		const path = this.path();
		const parts = path.split("/").filter(Boolean);
		return ancestorsOf(path).map((folder, i) => {
			const got = this.#listings[folder];
			const listing = got && "entries" in got ? got : null;
			const picked = parts.slice(0, i + 1).join("/");
			return {
				path: folder,
				name: folder.split("/").pop() || "Files",
				rows: listing ? sortRows(visibleEntries(listing.entries.map(toRow), this.showHidden() || picked.split("/").some((p) => p.startsWith("."))), { key: "name", dir: "asc" }) : [],
				picked,
				loading: !got,
				error: got && "error" in got ? got.error : null,
			};
		});
	}

	/** Reads the columns not read yet; a new project starts over. */
	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		if (project !== this.#project) {
			this.#project = project;
			this.#listings = {};
		}
		const missing = ancestorsOf(this.path()).filter((folder) => !this.#listings[folder]);
		await Promise.all(
			missing.map(async (folder) => {
				try {
					const listing = await this.#client.folder(project, folder);
					if (this.#project === project) this.#listings = { ...this.#listings, [folder]: listing };
				} catch (err) {
					if (this.#project === project) this.#listings = { ...this.#listings, [folder]: { error: errorText(err) } };
				}
			}),
		);
	}

	/** After a rename, move or new folder: the columns are read again. */
	refresh(): Promise<void> {
		this.#listings = {};
		return this.load();
	}
}

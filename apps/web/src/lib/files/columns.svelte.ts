/**
 * The Columns view (A7): the folders above the one open, each as a column with the next one's name picked, as in
 * the Finder. The open folder's own column is `FolderState`'s rows; these are the ones to its left, from the folders
 * the page has read (`FolderListings`), the missing ones read once. Made by the Files route.
 */
import { errorText } from "#lib/format/nav.ts";
import { visibleEntries } from "./hidden.ts";
import type { FolderListings } from "./listings.svelte.ts";
import { type FolderRow, sortRows, toRow } from "./listing.ts";
import type { Place, Placeable } from "./organize.ts";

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
	#errors = $state.raw<Record<string, string>>({});

	constructor(
		private readonly project: () => string | null,
		private readonly path: () => string,
		private readonly showHidden: () => boolean,
		private readonly listings: FolderListings,
		private readonly placeOf: (entry: Placeable) => Place,
	) {}

	/** The columns left of the open folder's, top first. The way to the open folder always shows, hidden or an item's. */
	get columns(): FilesColumn[] {
		const project = this.project();
		const path = this.path();
		const parts = path.split("/").filter(Boolean);
		return ancestorsOf(path).map((folder, i) => {
			const listing = this.listings.of(project, folder);
			const picked = parts.slice(0, i + 1).join("/");
			const all = (listing?.entries ?? []).map((entry): FolderRow => ({ ...toRow(entry), place: this.placeOf(entry) }));
			const shown = visibleEntries(all, this.showHidden());
			const way = all.find((row) => row.path === picked);
			const error = listing ? null : (this.#errors[`${project}:${folder}`] ?? null);
			return {
				path: folder,
				name: folder.split("/").pop() || "Files",
				rows: sortRows(way && !shown.includes(way) ? [...shown, way] : shown, { key: "name", dir: "asc" }),
				picked,
				loading: !listing && !error,
				error,
			};
		});
	}

	/** Reads the columns not read yet. */
	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		await Promise.all(
			ancestorsOf(this.path()).map((folder) =>
				this.listings.once(project, folder).then(
					() => {},
					(err) => void (this.#errors = { ...this.#errors, [`${project}:${folder}`]: errorText(err) }),
				),
			),
		);
	}
}

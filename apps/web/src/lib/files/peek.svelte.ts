/**
 * The folders opened in place, in the list and in the sidebar's tree (A6): which are open, and their entries. A folder
 * is read when it is opened; what the page read already (`FolderListings`) is used as it is, and read again behind it.
 */
import { untrack } from "svelte";
import type { FolderListings } from "./listings.svelte.ts";
import { type FolderRow, toRow } from "./listing.ts";
import type { Place, Placeable } from "./organize.ts";
import { parentOf } from "./rename.ts";

export class FolderPeek {
	#open = $state.raw<{ project: string | null; paths: ReadonlySet<string> }>({ project: null, paths: new Set() });

	constructor(
		private readonly project: () => string | null,
		private readonly listings: FolderListings,
		private readonly placeOf: (entry: Placeable) => Place,
	) {}

	/** The folders expanded in place. */
	get expanded(): ReadonlySet<string> {
		return this.#open.project === this.project() ? this.#open.paths : new Set();
	}

	/** A folder's entries, once read. */
	rows(path: string): FolderRow[] | null {
		const listing = this.listings.of(this.project(), path);
		return listing && listing.entries.map((entry) => ({ ...toRow(entry), place: this.placeOf(entry) }));
	}

	/** The entries of each expanded folder (`treeRows`). */
	readonly children: Record<string, FolderRow[]> = $derived.by(() => Object.fromEntries([...this.expanded].flatMap((path) => {
		const rows = this.rows(path);
		return rows ? [[path, rows] as const] : [];
	})));

	/** Opens folders in place, reading them; with `once`, only those not read before. */
	open(paths: readonly string[], once = false): void {
		const project = this.project();
		if (!project) return;
		untrack(() => {
			if (paths.some((path) => !this.expanded.has(path))) this.#open = { project, paths: new Set([...this.expanded, ...paths]) };
			for (const path of paths) void (once ? this.listings.once(project, path) : this.listings.read(project, path)).catch(() => null);
		});
	}

	/** Expands a folder in place, or folds it with everything open under it. */
	toggle(path: string): void {
		if (!this.expanded.has(path)) return this.open([path]);
		this.#open = { project: this.project(), paths: new Set([...this.expanded].filter((p) => p !== path && !p.startsWith(`${path}/`))) };
	}

	/** An entry read inside a folder, by its path: a row selected under an expanded folder. */
	rowOf(path: string): FolderRow | null {
		return this.rows(parentOf(path))?.find((row) => row.path === path) ?? null;
	}
}

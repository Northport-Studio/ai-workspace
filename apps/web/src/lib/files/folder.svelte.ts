/**
 * One folder of a project on the Files page (A6): its listing, Show hidden, the sort, the filter, the selection, and
 * Move to Trash with Undo. The listing is read with its hidden entries (`client.ts`), so the toggle only filters.
 * Made by `routes/(app)/[org]/[scope]/files/[...path]/+page.svelte`; the components get its fields as props.
 */
import type { FolderListing } from "@yard/shared/contract";
import type { Selection } from "@yard/shared/ui/collections/list-context.ts";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { hiddenCount, visibleEntries } from "./hidden.ts";
import { type FilesSort, type FilesSortKey, type FolderRow, filterRows, nextSort, sortRows, toRow } from "./listing.ts";

/** Where Show hidden is kept between visits: one switch for every project, as in a desktop file manager. */
const HIDDEN_KEY = "yard.files.showHidden";

export interface Notice {
	(text: string, tone?: "default" | "error", undo?: () => void): void;
}

export interface FolderDeps {
	client?: FilesClient;
	notify?: Notice;
	/** Show hidden between visits; the browser's storage by default. */
	remember?: { get(): boolean; set(value: boolean): void };
}

export const NO_SELECTION: Selection = { ids: [], anchor: null, cursor: null };

const storage = {
	get: (): boolean => {
		try {
			return globalThis.localStorage?.getItem(HIDDEN_KEY) === "1";
		} catch {
			return false;
		}
	},
	set: (value: boolean): void => {
		try {
			globalThis.localStorage?.setItem(HIDDEN_KEY, value ? "1" : "0");
		} catch {
			// Private mode: the switch lasts for the page.
		}
	},
};

export class FolderState {
	listing = $state.raw<FolderListing | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	showHidden = $state(false);
	sort = $state<FilesSort>({ key: "name", dir: "asc" });
	filter = $state("");
	selection = $state.raw<Selection>(NO_SELECTION);
	busy = $state(false);

	readonly #client: FilesClient;
	readonly #notify: Notice;
	readonly #remember: NonNullable<FolderDeps["remember"]>;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		private readonly path: () => string,
		deps: FolderDeps = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
		this.#remember = deps.remember ?? storage;
		this.showHidden = this.#remember.get();
	}

	/** Every entry of the folder, hidden ones too, as table rows. */
	get all(): FolderRow[] {
		return (this.listing?.entries ?? []).map(toRow);
	}

	/** What the table shows: hidden entries only with the switch on, then the filter, then the sort. */
	get rows(): FolderRow[] {
		return sortRows(filterRows(visibleEntries(this.all, this.showHidden), this.filter), this.sort);
	}

	/** How many entries the switch hides here. */
	get hidden(): number {
		return hiddenCount(this.all);
	}

	/** The selected rows' paths. */
	get selected(): string[] {
		return this.selection.ids;
	}

	get empty(): boolean {
		return !!this.listing && this.listing.entries.length === 0;
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const listing = await this.#client.folder(project, this.path());
			if (seq !== this.#seq) return;
			this.listing = listing;
			this.error = null;
			this.#keepVisibleSelection();
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	toggleHidden(): void {
		this.setHidden(!this.showHidden);
	}

	setHidden(show: boolean): void {
		this.showHidden = show;
		this.#remember.set(show);
		this.#keepVisibleSelection();
	}

	setSort(key: string): void {
		this.sort = nextSort(this.sort, key as FilesSortKey);
	}

	setFilter(value: string): void {
		this.filter = value;
	}

	select(selection: Selection): void {
		this.selection = selection;
	}

	clearSelection(): void {
		this.selection = NO_SELECTION;
	}

	#keep(ids: string[]): void {
		const cursor = this.selection.cursor && ids.includes(this.selection.cursor) ? this.selection.cursor : null;
		const anchor = this.selection.anchor && ids.includes(this.selection.anchor) ? this.selection.anchor : null;
		this.selection = { ids, anchor, cursor };
	}

	/** Moves the selection (or the given paths) to the project's trash; Undo puts it back. */
	async trash(paths: string[] = this.selected): Promise<void> {
		const project = this.project();
		if (!project || !paths.length || this.busy) return;
		this.busy = true;
		try {
			const { trashed, failed } = await this.#client.putInTrash(project, paths);
			this.#keep(this.selected.filter((id) => !trashed.some((t) => t.from === id)));
			if (trashed.length) {
				const ids = trashed.map((t) => t.id);
				const what = trashed.length === 1 ? trashed[0]!.name : `${trashed.length} items`;
				this.#notify(`Moved ${what} to Trash`, "default", () => void this.#undo(project, ids));
			}
			if (failed.length) this.#notify(`${failed.length === 1 ? failed[0]!.id : `${failed.length} items`}: ${failed[0]!.message}`, "error");
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
		await this.load();
	}

	async #undo(project: string, ids: string[]): Promise<void> {
		try {
			const { failed } = await this.#client.restore(project, ids);
			if (failed.length) this.#notify(failed[0]!.message, "error");
		} catch (err) {
			this.#notify(errorText(err), "error");
		}
		await this.load();
	}

	/** A row the switch hides is not selected: a bulk action never takes what the person can not see. */
	#keepVisibleSelection(): void {
		if (!this.selected.length) return;
		const shown = new Set(visibleEntries(this.all, this.showHidden).map((row) => row.id));
		const kept = this.selected.filter((id) => shown.has(id));
		if (kept.length !== this.selected.length) this.#keep(kept);
	}
}

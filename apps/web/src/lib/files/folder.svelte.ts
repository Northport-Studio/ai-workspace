/**
 * One folder of a project on the Files page (A6): its listing, Show hidden, the sort, the filter, the selection, and
 * Move to Trash with Undo; New folder, rename in place and move, each with Undo (A8). The listing is read with its hidden entries (`client.ts`), so the toggle only filters.
 * Made by `routes/(app)/[org]/[scope]/files/[...path]/+page.svelte`; the components get its fields as props.
 */
import type { FolderListing } from "@yard/shared/contract";
import type { Selection } from "@yard/shared/ui/collections/list-context.ts";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import type { SyncFilter } from "./filters.ts";
import { hiddenCount, visibleEntries } from "./hidden.ts";
import { type FilesSort, type FilesSortKey, type FolderRow, filterRows, nextSort, rowName, sortRows, toRow } from "./listing.ts";
import type { Place, Placeable } from "./organize.ts";
import { join, nameParts, parentOf, planMove, renamed, renameRefusal, untitledName } from "./rename.ts";

/** A row being renamed in place (A8): which, and why the typed name can not be used yet. */
export interface Renaming {
	path: string;
	error: string | null;
}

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
	/** The starred paths, for `is:starred` in the filter bar (A14). */
	starred?: () => ReadonlySet<string>;
	/** A row's state in the Sync column, for `sync:` in the filter bar (`sync.ts` rowSync). */
	syncOf?: (path: string) => SyncFilter | null;
	/** Whose folder an entry is (`organize.ts` classify); without it every entry is the person's. */
	placeOf?: (entry: Placeable) => Place;
	/** A folder as it was last read, shown at once while it is read again (`listings.svelte.ts`). */
	cached?: (project: string, path: string) => FolderListing | null;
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
	renaming = $state.raw<Renaming | null>(null);

	readonly #client: FilesClient;
	readonly #notify: Notice;
	readonly #remember: NonNullable<FolderDeps["remember"]>;
	readonly #starred: NonNullable<FolderDeps["starred"]>;
	readonly #syncOf: NonNullable<FolderDeps["syncOf"]>;
	readonly #placeOf: FolderDeps["placeOf"];
	readonly #cached: NonNullable<FolderDeps["cached"]>;
	/** What was selected in each folder left, put back when it is opened again. */
	readonly #picked = new Map<string, Selection>();
	/** The project the listing is of. */
	#of: string | null = null;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		private readonly path: () => string,
		deps: FolderDeps = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
		this.#remember = deps.remember ?? storage;
		this.#starred = deps.starred ?? (() => new Set());
		this.#syncOf = deps.syncOf ?? (() => null);
		this.#placeOf = deps.placeOf;
		this.#cached = deps.cached ?? (() => null);
		this.showHidden = this.#remember.get();
	}

	/** Every entry of the folder, hidden ones too, as table rows. */
	get all(): FolderRow[] {
		const placeOf = this.#placeOf;
		return (this.listing?.entries ?? []).map((entry) => (placeOf ? { ...toRow(entry), place: placeOf(entry) } : toRow(entry)));
	}

	/** Another folder is open and what is shown is still the one before it: its rows stay until the new ones are there. */
	get turning(): boolean {
		return !!this.listing && this.listing.path !== this.path();
	}

	/** What the table shows: hidden entries only with the switch on, then the filter, then the sort. */
	get rows(): FolderRow[] {
		return sortRows(filterRows(visibleEntries(this.all, this.showHidden), this.filter, this.#starred(), Date.now(), this.#syncOf), this.sort);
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

	/** Another folder's rows take the place of the ones shown: its own selection comes back, the filter starts over. */
	#show(project: string, listing: FolderListing): void {
		const before = this.listing;
		this.listing = listing;
		this.error = null;
		if (before && this.#of === project && before.path === listing.path) return this.#keepVisibleSelection();
		if (before) {
			this.#picked.set(`${this.#of}:${before.path}`, this.selection);
			this.filter = "";
			this.renaming = null;
			this.selection = this.#picked.get(`${project}:${listing.path}`) ?? NO_SELECTION;
		}
		this.#of = project;
		this.#keepVisibleSelection();
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		const path = this.path();
		const known = this.#cached(project, path);
		if (known && (this.#of !== project || this.listing?.path !== path)) this.#show(project, known);
		// Another project's rows are never shown under this one's name.
		else if (this.#of !== project) this.listing = null;
		this.loading = true;
		try {
			const listing = await this.#client.folder(project, path);
			if (seq !== this.#seq) return;
			this.#show(project, listing);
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

	/** The paths without the folders Yard finds by their path: those are not renamed, moved or trashed from here. */
	#movable(paths: readonly string[]): string[] {
		const kept = this.all.filter((row) => row.place?.kept && paths.includes(row.path));
		if (kept.length) this.#notify(`${kept.length === 1 ? rowName(kept[0]!) : `${kept.length} folders`} ${kept.length === 1 ? "is" : "are"} kept by Yard and can not be renamed, moved or deleted here.`, "error");
		return paths.filter((path) => !kept.some((row) => row.path === path));
	}

	/** Moves the selection (or the given paths) to the project's trash; Undo puts it back. */
	async trash(asked: string[] = this.selected): Promise<void> {
		const project = this.project();
		if (!project || !asked.length || this.busy) return;
		const paths = this.#movable(asked);
		if (!paths.length) return;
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

	/** F2 or Rename: the row (the one selection by default) takes an input on its name. */
	startRename(path: string | undefined = this.selection.cursor ?? this.selected[0]): void {
		if (!path || !this.all.some((row) => row.path === path) || !this.#movable([path]).length) return;
		this.renaming = { path, error: null };
	}

	cancelRename(): void {
		this.renaming = null;
	}

	/** Enter in the rename input. A name refused here keeps the input open with the reason; the same name just closes it. */
	async commitRename(typed: string): Promise<boolean> {
		const project = this.project();
		const at = this.renaming;
		const row = at && this.all.find((r) => r.path === at.path);
		if (!project || !at || !row) return false;
		const parts = nameParts(row.name, row.dir);
		const name = renamed(parts, typed);
		if (name === row.name) {
			this.renaming = null;
			return true;
		}
		const refused = renameRefusal(parts, name, this.all.map((r) => r.name), row.name);
		if (refused) {
			this.renaming = { path: at.path, error: refused };
			return false;
		}
		const to = join(parentOf(row.path), name);
		const ok = await this.#move(project, [{ from: row.path, to }], `Renamed to ${name}`);
		if (ok) {
			this.renaming = null;
			this.selection = { ids: [to], anchor: to, cursor: to };
		} else this.renaming = { path: at.path, error: this.#lastError };
		return ok;
	}

	/** ⇧⌘N: a folder named `untitled folder` (or the next free number), selected and renaming. */
	async newFolder(): Promise<string | null> {
		const project = this.project();
		if (!project || this.busy) return null;
		const path = join(this.path(), untitledName(this.all.map((r) => r.name)));
		this.busy = true;
		try {
			await this.#client.mkdir(project, path);
		} catch (err) {
			this.#notify(errorText(err), "error");
			return null;
		} finally {
			this.busy = false;
		}
		await this.load();
		this.selection = { ids: [path], anchor: path, cursor: path };
		this.renaming = { path, error: null };
		return path;
	}

	/** Drag onto a folder, or Move to…: each path under its own name in `folder`; a name taken there is refused, never replaced. */
	async moveTo(folder: string, asked: string[] = this.selected): Promise<boolean> {
		const project = this.project();
		const paths = this.#movable(asked);
		if (!project || !paths.length) return false;
		const plan = planMove(paths, folder, folder === this.path() ? this.all.map((r) => r.name) : []);
		for (const r of plan.refused) this.#notify(r.reason, "error");
		if (!plan.moves.length) return false;
		const where = folder.split("/").pop() || "the project";
		const ok = await this.#move(project, plan.moves, `Moved ${plan.moves.length === 1 ? plan.moves[0]!.from.split("/").pop() : `${plan.moves.length} items`} to ${where}`);
		this.#keep(this.selected.filter((id) => !plan.moves.some((m) => m.from === id)));
		return ok;
	}

	#lastError: string | null = null;

	/** Sends the moves; Undo moves back the ones that went. False when any was refused (the first reason is told). */
	async #move(project: string, moves: { from: string; to: string }[], done: string, undo = true): Promise<boolean> {
		this.busy = true;
		this.#lastError = null;
		try {
			const { moved, failed } = await this.#client.move(project, moves);
			if (moved.length) this.#notify(done, "default", undo ? () => void this.#move(project, moved.map((m) => ({ from: m.to, to: m.from })), "Moved back", false).then(() => this.load()) : undefined);
			if (failed.length) {
				this.#lastError = failed[0]!.message;
				this.#notify(failed.length === 1 ? failed[0]!.message : `${failed.length} could not be moved: ${failed[0]!.message}`, "error");
			}
			return failed.length === 0;
		} catch (err) {
			this.#lastError = errorText(err);
			this.#notify(this.#lastError, "error");
			return false;
		} finally {
			this.busy = false;
			await this.load();
		}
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
